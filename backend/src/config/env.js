import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

const DEV_FALLBACK_AUTH_SECRET = 'resqflow-dev-signing-secret-change-in-prod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DB_PATH: z.string().default('./data/resqflow.db'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  GEMINI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  OSRM_BASE_URL: z.string().url().default('https://router.project-osrm.org'),
  OSRM_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  ROUTING_PROVIDER: z.string().trim().min(1).default('osrm'),
  AUTH_SECRET: z.string().min(16).default(DEV_FALLBACK_AUTH_SECRET),
  AUTH_TOKEN_TTL_HOURS: z.coerce.number().int().positive().default(12),
  ADMIN_BOOTSTRAP_USERNAME: z.string().trim().optional().default(''),
  ADMIN_BOOTSTRAP_PASSWORD: z.string().optional().default(''),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

if (parsed.data.NODE_ENV === 'production') {
  if (
    parsed.data.AUTH_SECRET === DEV_FALLBACK_AUTH_SECRET ||
    parsed.data.AUTH_SECRET.length < 32
  ) {
    console.error(
      'SECURITY ERROR: In production, AUTH_SECRET must be explicitly set to a random string of at least 32 characters.'
    );
    process.exit(1);
  }
}

const corsOrigins = parsed.data.CORS_ORIGIN.split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const resolvedDbPath = path.isAbsolute(parsed.data.DB_PATH)
  ? parsed.data.DB_PATH
  : path.resolve(backendRoot, parsed.data.DB_PATH);

export const env = {
  ...parsed.data,
  CORS_ORIGINS: corsOrigins,
  RESOLVED_DB_PATH: resolvedDbPath,
  BACKEND_ROOT: backendRoot,
};
