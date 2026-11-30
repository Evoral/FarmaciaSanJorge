/**
 * Saves or removes a droga's fórmula (openspec/changes/lotes-elaborados EL3, INV-EL5) inside the caller's tx, locking
 * the droga row first to serialize concurrent saves. A fórmula already used by an elaboración can be edited (future
 * elaborations use the new one) but never deleted (protected by FK).
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { DomainError, NotFoundError } from "@/shared/errors";
import { positiveDecimalString, uuid } from "@/shared/validation";
import { validarFormula } from "../domain/formula";
import {
  drogasConFormula,
  eliminarFormula as eliminarFormulaRepo,
  formulasQueUsan,
  formulaUsadaEnElaboracion,
  getDrogasParaFormula,
  getFormulasDeDrogas,
  guardarFormula as guardarFormulaRepo,
  lockDrogaParaFormula,
  type FormulaLeida,
} from "../infrastructure/formula-repository";

export const formulaInput = z
  .object({
    cantidadReferencia: positiveDecimalString,
    componentes: z.array(z.object({ drogaId: uuid, cantidad: positiveDecimalString })).max(50, "Una fórmula admite hasta 50 componentes."),
  })
  .nullable();

export type FormulaInput = z.output<typeof formulaInput>;

export interface FormulaInputCrudo {
  cantidadReferencia: string;
  componentes: { drogaId: string; cantidad: string }[];
}

function resumen(formula: FormulaLeida) {
  return { cantidadReferencia: formula.cantidadReferencia, componentes: formula.componentes.map((c) => ({ droga: c.drogaNombre, cantidad: c.cantidad })) };
}

/** Saves or removes (`null`) the fórmula inside the caller's tx and audits it as `formula_elaboracion`; removing a non-existent one is a no-op. */
export async function aplicarFormulaEnTx(tx: Prisma.TransactionClient, session: AuthenticatedSession, drogaId: string, formula: FormulaInput): Promise<void> {
  const tenantId = session.tenantId;
  if (!(await lockDrogaParaFormula(tx, tenantId, drogaId))) throw new NotFoundError("Droga no encontrada.");
  const anterior = (await getFormulasDeDrogas(tx, tenantId, [drogaId])).get(drogaId) ?? null;

  if (formula === null) {
    if (!anterior) return;
    if (await formulaUsadaEnElaboracion(tx, tenantId, drogaId)) {
      throw new DomainError("Ya se elaboraron lotes con esta fórmula: se puede editar, pero no eliminar.", { fields: ["tieneFormula"] });
    }
    await eliminarFormulaRepo(tx, tenantId, drogaId);
    await auditRecord(tx, {
      tenantId,
      usuarioId: session.usuario.id,
      entidad: "formula_elaboracion",
      entidadId: anterior.id,
      accion: TipoAccion.BAJA,
      valorAnterior: { drogaId, ...resumen(anterior) },
    });
    return;
  }

  const drogas = await getDrogasParaFormula(tx, tenantId, [drogaId, ...formula.componentes.map((c) => c.drogaId)]);
  if (drogas.get(drogaId)?.deBaja) throw new DomainError("La droga está dada de baja: no se puede editar su fórmula.");
  const componentes = formula.componentes.map((c) => {
    const droga = drogas.get(c.drogaId);
    if (!droga) throw new NotFoundError("Uno de los componentes no existe.");
    if (droga.deBaja) throw new DomainError(`${droga.nombre} está dada de baja: no puede ser componente.`, { fields: [`componente_${c.drogaId}`] });
    return { drogaId: c.drogaId, drogaNombre: droga.nombre, cantidad: c.cantidad };
  });

  validarFormula({
    drogaId,
    cantidadReferencia: formula.cantidadReferencia,
    componentes,
    drogasConFormula: await drogasConFormula(tx, tenantId, componentes.map((c) => c.drogaId)),
    esComponenteDe: await formulasQueUsan(tx, tenantId, drogaId),
  });

  const id = await guardarFormulaRepo(tx, {
    tenantId,
    drogaId,
    cantidadReferencia: formula.cantidadReferencia.toString(),
    componentes: componentes.map((c) => ({ drogaId: c.drogaId, cantidad: c.cantidad.toString() })),
    usuarioId: session.usuario.id,
  });
  await auditRecord(tx, {
    tenantId,
    usuarioId: session.usuario.id,
    entidad: "formula_elaboracion",
    entidadId: id,
    accion: anterior ? TipoAccion.MODIFICAR : TipoAccion.CREAR,
    ...(anterior ? { valorAnterior: resumen(anterior) } : {}),
    valorNuevo: {
      drogaId,
      cantidadReferencia: formula.cantidadReferencia.toString(),
      componentes: componentes.map((c) => ({ droga: c.drogaNombre, cantidad: c.cantidad.toString() })),
    },
  });
}

const guardarFormulaInput = z.object({ drogaId: uuid, formula: formulaInput });

export const guardarFormulaCommand = defineCommand({
  name: "drogas.formula.guardar",
  permiso: "drogas.editar",
  input: guardarFormulaInput,
  audit: { entidad: "droga", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    await aplicarFormulaEnTx(tx, session, input.drogaId, input.formula);
    return { output: { drogaId: input.drogaId }, audit: { entidadId: input.drogaId, valorNuevo: { formula: input.formula === null ? "eliminada" : "guardada" } } };
  },
});

export async function guardarFormula(input: { drogaId: string; formula: FormulaInputCrudo | null }): Promise<{ drogaId: string }> {
  return guardarFormulaCommand.execute(input);
}
