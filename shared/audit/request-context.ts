/**
 * Extracts client IP, user-agent, and request id for audit rows. Never throws
 * outside a request scope (`next/headers` is imported lazily). On Vercel
 * `x-forwarded-for` and `x-request-id` (overwritten by proxy.ts) are edge-set;
 * IP is validated before hitting `inet`.
 */
import { isIP } from "node:net";

export interface RequestContext {
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

const EMPTY: RequestContext = { ip: null, userAgent: null, requestId: null };
const MAX_USER_AGENT_LENGTH = 400;

export function extractClientIp(forwardedFor: string | null, realIp: string | null): string | null {
  const candidates = [...(forwardedFor ?? "").split(","), realIp ?? ""].map((value) => value.trim());
  return candidates.find((value) => isIP(value) !== 0) ?? null;
}

export async function getRequestContext(): Promise<RequestContext> {
  try {
    const { headers } = await import("next/headers");
    const list = await headers();
    const userAgent = list.get("user-agent");
    return {
      ip: extractClientIp(list.get("x-forwarded-for"), list.get("x-real-ip")),
      userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
      // proxy.ts sets x-request-id for pages/Server Actions; /api routes fall back to Vercel's per-request id.
      requestId: list.get("x-request-id") ?? list.get("x-vercel-id"),
    };
  } catch {
    return EMPTY;
  }
}
