/**
 * `GET /api/health`: unauthenticated liveness/readiness probe (excluded from `proxy.ts`).
 * Returns only status/db/time so an unauthenticated endpoint never leaks version, tenant, or env details.
 * Runs `SELECT 1` through the shared Prisma client with a short timeout so a hung DB degrades quickly.
 */
import { NextResponse } from "next/server";
import { getPrismaClient } from "@/shared/db/client";
import { loggerForRequest } from "@/shared/logging/logger";

const DB_CHECK_TIMEOUT_MS = 2000;

async function checkDatabase(): Promise<void> {
  const prisma = getPrismaClient();
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Database health check timed out")), DB_CHECK_TIMEOUT_MS);
  });
  try {
    // Plain SELECT 1: touches no RLS-protected table, so it works without `app.tenant_id`.
    await Promise.race([prisma.$queryRaw`SELECT 1`, timeout]);
  } finally {
    clearTimeout(timer!);
  }
}

export async function GET(): Promise<Response> {
  const requestId = crypto.randomUUID();
  const time = new Date().toISOString();

  let dbOk = true;
  try {
    await checkDatabase();
  } catch (error) {
    dbOk = false;
    loggerForRequest(requestId).error({ error }, "health check: database query failed");
  }

  return NextResponse.json(
    {
      status: dbOk ? "ok" : "error",
      db: dbOk ? "ok" : "error",
      time,
    },
    {
      status: dbOk ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
