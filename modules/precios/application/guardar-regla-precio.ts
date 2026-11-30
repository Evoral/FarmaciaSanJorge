/**
 * INV-PR-001 (openspec/specs/reglas-precio/spec.md): versions are immutable; closes any open row and inserts
 * a new one with the same server timestamp (DB re-checks tramos at COMMIT, INV-PR-002).
 * Always audited as `CREAR` because a new row is always inserted.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { decimalString } from "@/shared/validation";
import { describirTramos, validarReglasPrecio } from "../domain/regla-precio";
import { lockReglaAbierta, ahoraServidor, cerrarReglaAbierta, insertReglaPrecio } from "../infrastructure/regla-precio-repository";
import type { TramoGuardado } from "../infrastructure/regla-precio-repository";

const tramoInput = z.object({
  costoHasta: decimalString.nullable(),
  margen: decimalString,
});

const guardarReglaPrecioInput = z
  .object({
    precioMinimo: decimalString,
    tramos: z.array(tramoInput),
  })
  .superRefine((input, ctx) => {
    for (const problema of validarReglasPrecio(input)) {
      const path =
        problema.campo === "precioMinimo" ? ["precioMinimo"] : problema.indiceTramo === undefined ? ["tramos"] : ["tramos", problema.indiceTramo, problema.campo];
      ctx.addIssue({ code: "custom", message: problema.mensaje, path });
    }
  });

export interface GuardarReglaPrecioInput {
  precioMinimo: string;
  tramos: { costoHasta: string | null; margen: string }[];
}

export interface GuardarReglaPrecioOutput {
  id: string;
  precioMinimo: string;
  tramos: TramoGuardado[];
  vigenteDesde: string;
}

export const guardarReglaPrecioCommand = defineCommand({
  name: "precios.reglas.editar",
  permiso: "precios.reglas.editar",
  input: guardarReglaPrecioInput,
  audit: { entidad: "regla_precio", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    const abierta = await lockReglaAbierta(tx, session.tenantId);
    const ahora = await ahoraServidor(tx);

    if (abierta) {
      await cerrarReglaAbierta(tx, session.tenantId, abierta.id, ahora);
    }

    const nueva = await insertReglaPrecio(tx, {
      tenantId: session.tenantId,
      precioMinimo: input.precioMinimo.toString(),
      tramos: input.tramos.map((t) => ({ costoHasta: t.costoHasta === null ? null : t.costoHasta.toString(), margen: t.margen.toString() })),
      vigenteDesde: ahora,
      creadoPorId: session.usuario.id,
    });

    return {
      output: { id: nueva.id, precioMinimo: nueva.precioMinimo, tramos: nueva.tramos, vigenteDesde: nueva.vigenteDesde.toISOString() },
      audit: {
        entidadId: nueva.id,
        valorAnterior: abierta
          ? { precioMinimo: abierta.precioMinimo, tramos: describirTramos(abierta.tramos), vigenteDesde: abierta.vigenteDesde.toISOString(), vigenteHasta: null }
          : null,
        valorNuevo: { precioMinimo: nueva.precioMinimo, tramos: describirTramos(nueva.tramos), vigenteDesde: nueva.vigenteDesde.toISOString() },
      },
    };
  },
});

export async function guardarReglaPrecio(input: GuardarReglaPrecioInput): Promise<GuardarReglaPrecioOutput> {
  return guardarReglaPrecioCommand.execute(input);
}
