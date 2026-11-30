/**
 * Prisma client singleton via `pg` driver adapter (connects as `fsj_app`,
 * never the migration owner). Held on `globalThis` so dev hot-reload reuses
 * the single `pg` pool.
 */
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { getEnv } from "@/shared/env";

declare global {
  var __fsjPrisma: PrismaClient | undefined;
}

function createClient(): PrismaClient {
  const env = getEnv();
  const adapter = new PrismaPg({
    connectionString: env.DATABASE_URL,
    // Small pool in prod/test because each serverless instance multiplies against Supavisor's shared backend budget; dev runs one process.
    max: env.NODE_ENV === "development" ? 10 : 3,
    // pg's 10s default closes idle connections, forcing fresh TLS handshakes in dev.
    idleTimeoutMillis: 60_000,
  });
  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

/** Lazily created so importing never triggers env validation or DB connection during `next build`. */
export function getPrismaClient(): PrismaClient {
  if (!globalThis.__fsjPrisma) {
    globalThis.__fsjPrisma = createClient();
  }
  return globalThis.__fsjPrisma;
}
