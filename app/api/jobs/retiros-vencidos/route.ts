/**
 * `GET|POST /api/jobs/retiros-vencidos` (openspec/specs/retiro-vencido/spec.md RV2): daily job authenticated with
 * `CRON_SECRET` in constant time over SHA-256 digests (`503` if unset, `404` if missing/wrong).
 * Accepts `GET` (`Authorization: Bearer`, Vercel Cron) or `POST` (`x-cron-secret`, host cron / manual).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getEnv } from "@/shared/env";
import { getLogger } from "@/shared/logging/logger";
import { runVencerRetirosJob } from "@/modules/entregas/application/vencer-retiros";

const SECRET_HEADER = "x-cron-secret";
const BEARER_PREFIX = "Bearer ";

function constantTimeEquals(a: string, b: string): boolean {
  // Hash both sides to a fixed 32-byte digest first: timingSafeEqual requires equal-length buffers and would otherwise
  // leak the length of the shorter string.
  const digestA = createHash("sha256").update(a).digest();
  const digestB = createHash("sha256").update(b).digest();
  return timingSafeEqual(digestA, digestB);
}

function extractCredential(request: Request): string | null {
  const bearer = request.headers.get("authorization");
  if (bearer?.startsWith(BEARER_PREFIX)) {
    return bearer.slice(BEARER_PREFIX.length);
  }
  return request.headers.get(SECRET_HEADER);
}

async function runJob(request: Request): Promise<Response> {
  const secret = getEnv().CRON_SECRET;
  if (!secret) {
    getLogger().error("retiros-vencidos: CRON_SECRET is not configured");
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }

  const provided = extractCredential(request);
  if (!provided || !constantTimeEquals(provided, secret)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const resultado = await runVencerRetirosJob();
  return NextResponse.json({
    tenantsProcesados: resultado.tenantsProcesados,
    recetasVencidas: resultado.recetasVencidas,
    tenantsConError: resultado.tenantsConError,
  });
}

export async function GET(request: Request): Promise<Response> {
  return runJob(request);
}

export async function POST(request: Request): Promise<Response> {
  return runJob(request);
}
