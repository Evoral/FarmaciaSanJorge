/**
 * Validated environment access; only runtime module allowed to read `process.env`
 * directly (docs/architecture.md). Validation is lazy on first `getEnv()` call
 * because `next build` evaluates modules without DB credentials.
 */
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required (Supabase pooler connection, role fsj_app)"),
  // DIRECT_URL (owner, bypasses RLS) is never in the runtime schema so the owner credential is not required in runtime env; only scripts/ and prisma.config.ts read it.
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  // Shared secret for POST /api/jobs/plazos-archivo; empty/whitespace maps to undefined so an empty env var does not fail getEnv() validation.
  CRON_SECRET: z.preprocess((value) => (typeof value === "string" && value.trim().length === 0 ? undefined : value), z.string().min(1).optional()),
  // Optional Google Gemini API key; when unset, help chat is hidden.
  GEMINI_API_KEY: z.preprocess((value) => (typeof value === "string" && value.trim().length === 0 ? undefined : value), z.string().min(1).optional()),
  GEMINI_MODEL: z.preprocess(
    (value) => (typeof value === "string" ? (value.trim().length === 0 ? undefined : value.trim()) : undefined),
    z.string().default("gemini-3.5-flash-lite"),
  ),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/** Names only -- values are never included in error messages or logs. */
function formatZodError(error: z.ZodError): string {
  const missing = error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`);
  return [
    "Invalid or missing environment variables:",
    ...missing,
    "",
    "Copy .env.example to .env and fill in the Supabase connection strings.",
  ].join("\n");
}

export function getEnv(): Env {
  if (cached) return cached;

  const parsed = envSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    LOG_LEVEL: process.env.LOG_LEVEL,
    CRON_SECRET: process.env.CRON_SECRET,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
  });

  if (!parsed.success) {
    throw new Error(formatZodError(parsed.error));
  }

  cached = parsed.data;
  return cached;
}

export function resetEnvCacheForTests(): void {
  cached = undefined;
}
