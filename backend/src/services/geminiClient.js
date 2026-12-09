import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import {
  analyzeDisasterRequestSchema,
  geminiDisasterAnalysisOutputSchema,
} from '../validators/serviceValidators.js';

const PLACEHOLDER_KEYS = new Set(['', 'your_gemini_api_key_here', 'changeme']);

export function isGeminiConfigured(apiKey = env.GEMINI_API_KEY) {
  const trimmed = (apiKey || '').trim();
  return trimmed.length > 0 && !PLACEHOLDER_KEYS.has(trimmed);
}

function createGenAIClient(apiKey = env.GEMINI_API_KEY) {
  return new GoogleGenAI({ apiKey: apiKey.trim() });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAuthOrInvalidKeyError(error) {
  const msg = String(error?.message || '').toLowerCase();
  const status = error?.status || error?.statusCode;
  return (
    status === 401 ||
    status === 403 ||
    (status === 400 && msg.includes('api key')) ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('permission_denied') ||
    msg.includes('unauthenticated')
  );
}

function isTransientError(error) {
  if (isAuthOrInvalidKeyError(error)) return false;
  const status = error?.status || error?.statusCode;
  const msg = String(error?.message || '').toLowerCase();
  return (
    error?.name === 'AbortError' ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('timeout') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout')
  );
}

function normalizeGeminiError(error, timeoutMs) {
  if (error?.statusCode && error?.controlled) {
    return error;
  }

  if (error?.name === 'AbortError' || String(error?.message).includes('timed out')) {
    const err = new Error(`Gemini API request timed out after ${timeoutMs}ms`);
    err.statusCode = 504;
    err.code = 'GEMINI_TIMEOUT';
    err.controlled = true;
    return err;
  }

  if (isAuthOrInvalidKeyError(error)) {
    const err = new Error('Gemini API key is invalid or unauthorized');
    err.statusCode = 401;
    err.code = 'GEMINI_INVALID_API_KEY';
    err.controlled = true;
    return err;
  }

  if (error?.status === 429) {
    const err = new Error('Gemini API rate limit exceeded; retry shortly');
    err.statusCode = 429;
    err.code = 'GEMINI_RATE_LIMIT';
    err.controlled = true;
    return err;
  }

  const msg = String(error?.message || 'Gemini service request failed');
  const isNetwork =
    msg.toLowerCase().includes('fetch failed') ||
    msg.toLowerCase().includes('network') ||
    msg.toLowerCase().includes('enotfound') ||
    msg.toLowerCase().includes('econnrefused');

  const err = new Error(
    isNetwork ? `Gemini network failure: ${msg}` : `Gemini API error: ${msg}`
  );
  err.statusCode = isNetwork ? 503 : 502;
  err.code = isNetwork ? 'GEMINI_NETWORK_ERROR' : 'GEMINI_UPSTREAM_ERROR';
  err.controlled = true;
  return err;
}

async function generateWithTimeoutAndRetry({
  apiKey,
  model,
  contents,
  config,
  timeoutMs = env.GEMINI_TIMEOUT_MS,
  maxRetries = env.GEMINI_MAX_RETRIES,
  clientFactory = createGenAIClient,
}) {
  if (!isGeminiConfigured(apiKey)) {
    const err = new Error(
      'GEMINI_API_KEY is not configured in backend/.env. Add a valid key to enable Gemini.'
    );
    err.statusCode = 503;
    err.code = 'GEMINI_UNCONFIGURED';
    err.controlled = true;
    throw err;
  }

  const ai = clientFactory(apiKey);
  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const startedAt = Date.now();
    const controller = new AbortController();
    let timerId;

    try {
      const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
          controller.abort();
          const timeoutErr = new Error(`Gemini request timed out after ${timeoutMs}ms`);
          timeoutErr.name = 'AbortError';
          reject(timeoutErr);
        }, timeoutMs);
      });

      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents,
          config: {
            ...config,
            abortSignal: controller.signal,
          },
        }),
        timeoutPromise,
      ]);

      clearTimeout(timerId);

      const executionTimeMs = Date.now() - startedAt;
      const usage = response?.usageMetadata
        ? {
            prompt_tokens: response.usageMetadata.promptTokenCount ?? null,
            output_tokens: response.usageMetadata.candidatesTokenCount ?? null,
            total_tokens: response.usageMetadata.totalTokenCount ?? null,
          }
        : null;

      console.info(
        `[GEMINI] model=${model} attempt=${attempt + 1} duration=${executionTimeMs}ms tokens=${
          usage?.total_tokens ?? 'n/a'
        }`
      );

      return {
        response,
        executionTimeMs,
        usage,
        attempts: attempt + 1,
      };
    } catch (error) {
      clearTimeout(timerId);
      lastError = error;

      if (attempt < maxRetries && isTransientError(error)) {
        const backoffMs = 400 * 2 ** attempt;
        console.warn(
          `[GEMINI] Transient failure on attempt ${attempt + 1}/${maxRetries + 1} (${
            error.message
          }). Retrying in ${backoffMs}ms...`
        );
        await sleep(backoffMs);
        continue;
      }

      throw normalizeGeminiError(error, timeoutMs);
    }
  }

  throw normalizeGeminiError(lastError, timeoutMs);
}

function extractJsonText(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    const err = new Error('Gemini returned an empty response');
    err.statusCode = 502;
    err.code = 'GEMINI_EMPTY_RESPONSE';
    err.controlled = true;
    throw err;
  }

  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const jsonCandidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    return JSON.parse(jsonCandidate);
  } catch {
    const err = new Error('Gemini returned malformed JSON output');
    err.statusCode = 502;
    err.code = 'GEMINI_MALFORMED_JSON';
    err.controlled = true;
    throw err;
  }
}

/**
 * Checks Gemini API key configuration and live SDK connectivity.
 */
export async function checkGeminiHealth(options = {}) {
  const apiKey = options.apiKey ?? env.GEMINI_API_KEY;
  const model = options.model ?? env.GEMINI_MODEL;

  if (!isGeminiConfigured(apiKey)) {
    return {
      configured: false,
      connected: false,
      status: 'unconfigured',
      model,
      latencyMs: 0,
      message: 'GEMINI_API_KEY is not configured in backend/.env',
    };
  }

  const startedAt = Date.now();
  try {
    const result = await generateWithTimeoutAndRetry({
      apiKey,
      model,
      contents: 'Respond with exactly the JSON object {"status":"ok"}',
      config: {
        temperature: 0,
        maxOutputTokens: 32,
        responseMimeType: 'application/json',
      },
      timeoutMs: options.timeoutMs ?? 8000,
      maxRetries: options.maxRetries ?? 0,
      clientFactory: options.clientFactory,
    });

    return {
      configured: true,
      connected: true,
      status: 'healthy',
      model,
      latencyMs: result.executionTimeMs,
      usage: result.usage,
      message: 'Gemini API connected and responding',
    };
  } catch (error) {
    const controlled = normalizeGeminiError(error, options.timeoutMs ?? 8000);
    return {
      configured: true,
      connected: false,
      status: controlled.code === 'GEMINI_INVALID_API_KEY' ? 'invalid_key' : 'error',
      code: controlled.code,
      model,
      latencyMs: Date.now() - startedAt,
      message: controlled.message,
    };
  }
}

/**
 * Analyzes an emergency disaster report and returns Zod-validated structured recommendations.
 * Never mutates inventory, creates dispatches, or triggers automated actions.
 */
export async function analyzeDisaster(rawInput, options = {}) {
  const parsedInput = analyzeDisasterRequestSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    const err = new Error('Invalid disaster analysis request');
    err.statusCode = 400;
    err.details = parsedInput.error.flatten();
    err.controlled = true;
    throw err;
  }

  const input = parsedInput.data;
  const apiKey = options.apiKey ?? env.GEMINI_API_KEY;
  const model = options.model ?? env.GEMINI_MODEL;

  const locationSummary =
    typeof input.location === 'string'
      ? input.location
      : `${input.location.region_name} (${input.location.latitude ?? 'n/a'}, ${
          input.location.longitude ?? 'n/a'
        })`;

  const prompt = `You are an emergency operations triage analyst for ResQFlow AI.
Analyze the disaster report below and return ONLY valid JSON matching the exact schema.
Do NOT invent guaranteed road safety claims or issue dispatch commands.

Incident Input:
- Title: ${input.title}
- Reported Disaster Type: ${input.disaster_type}
- Description: ${input.description}
- Affected Population: ${input.affected_population}
- Location: ${locationSummary}
- Additional Incident Info: ${input.incident_info || 'None provided'}

Required JSON Schema:
{
  "identified_disaster_type": "string",
  "suggested_severity": "Critical" | "High" | "Moderate" | "Low",
  "estimated_urgency": integer between 0 and 100,
  "required_supplies": [
    {
      "resource_type": "Drinking water" | "Food" | "Medicine" | "Emergency kits" | string,
      "estimated_quantity": positive integer,
      "unit": "liters" | "kg" | "kits" | string,
      "rationale": "short explanation"
    }
  ],
  "priority_level": "P1 - Immediate" | "P2 - Urgent" | "P3 - Elevated" | "P4 - Standard",
  "explanation": "clear concise triage explanation",
  "confidence_indicator": {
    "score": number between 0 and 1,
    "label": "High" | "Medium" | "Low",
    "is_ai_estimate": true,
    "disclaimer": "AI-generated estimate for decision support only. Verify with ground telemetry before dispatch."
  }
}`;

  const result = await generateWithTimeoutAndRetry({
    apiKey,
    model,
    contents: prompt,
    config: {
      temperature: 0.2,
      responseMimeType: 'application/json',
    },
    timeoutMs: options.timeoutMs ?? env.GEMINI_TIMEOUT_MS,
    maxRetries: options.maxRetries ?? env.GEMINI_MAX_RETRIES,
    clientFactory: options.clientFactory,
  });

  const rawJson = extractJsonText(result.response?.text);
  // Enforce is_ai_estimate flag before Zod validation if model omitted literal
  if (rawJson && typeof rawJson === 'object' && rawJson.confidence_indicator) {
    rawJson.confidence_indicator.is_ai_estimate = true;
  }

  const validated = geminiDisasterAnalysisOutputSchema.safeParse(rawJson);
  if (!validated.success) {
    const err = new Error('Gemini output failed Zod schema validation');
    err.statusCode = 502;
    err.code = 'GEMINI_SCHEMA_VALIDATION_FAILED';
    err.details = validated.error.flatten();
    err.controlled = true;
    throw err;
  }

  return {
    analysis: validated.data,
    meta: {
      model,
      execution_time_ms: result.executionTimeMs,
      attempts: result.attempts,
      usage: result.usage,
      is_ai_estimate: true,
    },
  };
}
