/**
 * Platform pipeline (openspec/specs/plataforma/spec.md P6): `requireSuperAdmin() -> zod -> withPlatformTransaction -> mapDbError`.
 * Superadmin has NO tenant or permisos, so `defineCommand` does not apply; every `fsj.plataforma_*` SQL function
 * re-derives the actor from `actor.tokenHash` (`fsj.plataforma_actor`) and audits in the same tx (guard is first gate, not only gate).
 */
import type { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { requireSuperAdmin, type SuperAdminSession } from "@/shared/auth/plataforma";
import { withPlatformTransaction } from "@/shared/db/transaction";
import { getRequestContext } from "@/shared/audit/request-context";
import { parseInput } from "@/shared/usecase";

export interface PlataformaHandlerArgs<TInput> {
  tx: Prisma.TransactionClient;
  actor: SuperAdminSession;
  input: TInput;
  meta: { ip: string | null; requestId: string | null };
}

export interface DefinePlataformaConfig<TInput, TOutput> {
  name: string;
  input: z.ZodType<TInput>;
  /** Slow work outside the transaction (argon2 hashing), after the guard and the parse. */
  prepare?: (input: TInput) => Promise<TInput>;
  handler: (args: PlataformaHandlerArgs<TInput>) => Promise<TOutput>;
}

export interface PlataformaUseCase<TOutput> {
  name: string;
  execute: (rawInput: unknown) => Promise<TOutput>;
}

export function definePlataforma<TInput, TOutput>(config: DefinePlataformaConfig<TInput, TOutput>): PlataformaUseCase<TOutput> {
  return {
    name: config.name,
    async execute(rawInput: unknown): Promise<TOutput> {
      const actor = await requireSuperAdmin();
      const parsed = parseInput(config.input, rawInput);
      const input = config.prepare ? await config.prepare(parsed) : parsed;
      const { ip, requestId } = await getRequestContext();
      return withPlatformTransaction((tx) => config.handler({ tx, actor, input, meta: { ip, requestId } }));
    },
  };
}
