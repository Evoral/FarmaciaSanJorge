/**
 * Multi-tenant transaction helpers. `withTenantTransaction` sets
 * transaction-local `app.tenant_id` (safe with Supavisor transaction pooling).
 * `withPlatformTransaction` omits it so tenant-scoped tables raise TN001;
 * read global data via SECURITY DEFINER functions.
 */
import { Prisma } from "@/generated/prisma/client";
import { getPrismaClient } from "@/shared/db/client";
import { mapDbError } from "@/shared/errors";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertUuid(tenantId: string): void {
  if (!UUID_PATTERN.test(tenantId)) {
    throw new TypeError(`withTenantTransaction: tenantId must be a UUID, got: ${JSON.stringify(tenantId)}`);
  }
}

/** Longer than Prisma defaults (2s/5s) for batch imports on pooled DB; stays below DB `statement_timeout` (120s). */
const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 60_000 } as const;

export type TenantTransactionCallback<T> = (tx: Prisma.TransactionClient) => Promise<T>;

/** `tenantId` must come from `requireSession()`, never client input; maps DB errors via `mapDbError`. */
export async function withTenantTransaction<T>(
  tenantId: string,
  fn: TenantTransactionCallback<T>,
): Promise<T> {
  assertUuid(tenantId);
  const prisma = getPrismaClient();

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      return fn(tx);
    }, TRANSACTION_OPTIONS);
  } catch (e) {
    throw mapDbError(e);
  }
}

export type PlatformTransactionCallback<T> = (tx: Prisma.TransactionClient) => Promise<T>;

export async function withPlatformTransaction<T>(fn: PlatformTransactionCallback<T>): Promise<T> {
  const prisma = getPrismaClient();
  try {
    return await prisma.$transaction(fn, TRANSACTION_OPTIONS);
  } catch (e) {
    throw mapDbError(e);
  }
}
