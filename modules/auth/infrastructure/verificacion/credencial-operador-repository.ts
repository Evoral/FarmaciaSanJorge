import type { Prisma } from "@/generated/prisma/client";

export async function upsertCredencialOperador(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
  metodo: string,
  hash: string,
  now: Date,
): Promise<void> {
  await tx.credencialOperador.upsert({
    where: { tenantId_usuarioId_metodo: { tenantId, usuarioId, metodo } },
    create: { tenantId, usuarioId, metodo, hash, creadoEn: now, actualizadoEn: now },
    update: { hash, actualizadoEn: now },
  });
}

export async function deleteCredencialOperador(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
  metodo: string,
): Promise<number> {
  const result = await tx.credencialOperador.deleteMany({
    where: { tenantId, usuarioId, metodo },
  });
  return result.count;
}

export async function listMetodosCredencialUsuario(
  tx: Prisma.TransactionClient,
  tenantId: string,
  usuarioId: string,
): Promise<string[]> {
  const rows = await tx.credencialOperador.findMany({
    where: { tenantId, usuarioId },
    select: { metodo: true },
  });
  return rows.map((row) => row.metodo);
}
