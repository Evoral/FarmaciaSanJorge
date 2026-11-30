/**
 * `GET /api/farmacia/logo` (openspec/specs/logo-farmacia/spec.md): authorization is enforced by `getLogoTenant`.
 * Returns 404 when the tenant has no logo so the navbar falls back to `public/logo.png`.
 * Versioned via `?v=<logo_actualizado_en>`, so responses are cached as `private` (per-tenant).
 */
import { NextResponse, type NextRequest } from "next/server";
import { getLogoTenant } from "@/modules/farmacia/application/get-marca-tenant";
import { AppError, type AppErrorCode, toSafeError } from "@/shared/errors";

const STATUS_BY_CODE: Record<AppErrorCode, number> = {
  DOMAIN_ERROR: 422,
  AUTHENTICATION_ERROR: 401,
  AUTHORIZATION_ERROR: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  CONFLICT: 409,
  INVARIANT_VIOLATION: 409,
  STEP_UP_REQUIRED: 401,
  PASOS_PENDIENTES: 403,
  INTERNAL_ERROR: 500,
};

export async function GET(request: NextRequest): Promise<Response> {
  const requestId = crypto.randomUUID();

  let logo: Awaited<ReturnType<typeof getLogoTenant>>;
  try {
    logo = await getLogoTenant();
  } catch (e) {
    const appError = e instanceof AppError ? e : undefined;
    const status = appError ? STATUS_BY_CODE[appError.code] : 500;
    const safe = toSafeError(e, requestId);
    return NextResponse.json(safe, { status });
  }

  if (!logo) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });

  const versionada = request.nextUrl.searchParams.has("v");
  return new NextResponse(logo.bytes, {
    status: 200,
    headers: {
      "Content-Type": logo.tipo,
      "Content-Length": String(logo.bytes.byteLength),
      "Cache-Control": versionada ? "private, max-age=31536000, immutable" : "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
