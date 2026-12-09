import { getDatabase } from '../db/database.js';

/**
 * Safely serializes payloads for SQLite agent_logs storage.
 */
function safeJsonStringify(value) {
  if (value === undefined || value === null) return null;
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({ serialization_error: true });
  }
}

/**
 * Inserts an execution record into SQLite agent_logs.
 */
export function persistAgentLog({
  runId = null,
  agentName,
  task,
  status,
  inputData = null,
  outputData = null,
  executionTimeMs = 0,
  errorMessage = null,
}) {
  const db = getDatabase();
  const info = db
    .prepare(
      `INSERT INTO agent_logs (
        run_id, agent_name, task, status, input_data, output_data,
        execution_time_ms, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      runId,
      agentName,
      task,
      status,
      safeJsonStringify(inputData),
      safeJsonStringify(outputData),
      Math.max(0, Math.round(executionTimeMs)),
      errorMessage
    );

  return Number(info.lastInsertRowid);
}

/**
 * Common execution wrapper for all six specialized agents.
 * Enforces Zod input/output contracts, captures execution timing,
 * handles failures safely, and persists structured logs to SQLite.
 */
export async function executeAgent({
  agentName,
  runId,
  task,
  input,
  inputSchema,
  outputSchema,
  handler,
}) {
  const startedAt = Date.now();

  try {
    let validatedInput = input;
    if (inputSchema) {
      const parsedIn = inputSchema.safeParse(input);
      if (!parsedIn.success) {
        const err = new Error(
          `${agentName} input validation failed: ${JSON.stringify(parsedIn.error.flatten().fieldErrors)}`
        );
        err.statusCode = 400;
        throw err;
      }
      validatedInput = parsedIn.data;
    }

    const result = await handler(validatedInput);
    const executionTimeMs = Date.now() - startedAt;

    let validatedOutput = result.output;
    if (outputSchema) {
      const parsedOut = outputSchema.safeParse(result.output);
      if (!parsedOut.success) {
        const err = new Error(
          `${agentName} output validation failed: ${JSON.stringify(parsedOut.error.flatten().fieldErrors)}`
        );
        err.statusCode = 502;
        throw err;
      }
      validatedOutput = parsedOut.data;
    }

    const status = result.status || 'Success';
    const logId = persistAgentLog({
      runId,
      agentName,
      task,
      status,
      inputData: result.inputSummary ?? validatedInput,
      outputData: validatedOutput,
      executionTimeMs,
      errorMessage: result.warningMessage ?? null,
    });

    return {
      log_id: logId,
      agent_name: agentName,
      task,
      status,
      execution_time_ms: executionTimeMs,
      input_summary: result.inputSummary ?? validatedInput,
      output: validatedOutput,
      error_message: result.warningMessage ?? null,
    };
  } catch (error) {
    const executionTimeMs = Date.now() - startedAt;
    const message = error?.message || `${agentName} execution failed`;

    const logId = persistAgentLog({
      runId,
      agentName,
      task,
      status: 'Failed',
      inputData: input,
      outputData: null,
      executionTimeMs,
      errorMessage: message,
    });

    return {
      log_id: logId,
      agent_name: agentName,
      task,
      status: 'Failed',
      execution_time_ms: executionTimeMs,
      input_summary: input,
      output: null,
      error_message: message,
      statusCode: error?.statusCode || 500,
    };
  }
}

export function recordSkippedAgent({ agentName, runId, task, reason }) {
  const logId = persistAgentLog({
    runId,
    agentName,
    task,
    status: 'Skipped',
    inputData: null,
    outputData: null,
    executionTimeMs: 0,
    errorMessage: reason,
  });

  return {
    log_id: logId,
    agent_name: agentName,
    task,
    status: 'Skipped',
    execution_time_ms: 0,
    input_summary: null,
    output: null,
    error_message: reason,
  };
}
