/**
 * Creates a droga, its optional synonyms (openspec/specs/sinonimos-droga/spec.md), and its contralor APERTURA asiento
 * when active (openspec/specs/existencia-inicial/spec.md R12; without it, later movements are refused by INV-L15).
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { DomainError, NotFoundError, ValidationError } from "@/shared/errors";
import { nonEmptyString, uuid } from "@/shared/validation";
import {
  CLASES_DROGA,
  MENSAJE_INSUMO_CONTROLADO,
  MENSAJE_UI_REQUIERE_MASA,
  MENSAJE_UI_SOLO_DROGA,
  TIPOS_CONTROL,
  claseValida,
  seDosificaEnUiValida,
  tipoControlValido,
  nonNegativeDecimalString,
} from "../domain/droga";
import { normalizarTexto } from "../domain/normalizar";
import { SINONIMO_MAX_LARGO, limpiarSinonimo, mensajeConflictoNombre } from "../domain/sinonimo";
import { existeNombreVigente, insertDroga } from "../infrastructure/droga-repository";
import { insertSinonimo } from "../infrastructure/sinonimo-repository";
import { registrarAperturaContralorEnTx, requiereAperturaContralorEnTx } from "@/modules/libro/application/registrar-apertura-contralor";
import { aplicarFormulaEnTx, formulaInput, type FormulaInputCrudo } from "./guardar-formula";

const crearDrogaInput = z.object({
  nombre: nonEmptyString,
  unidadBaseId: uuid,
  esControlada: z.boolean().optional(),
  tipoControl: z.enum(TIPOS_CONTROL).default("NINGUNO"),
  clase: z.enum(CLASES_DROGA).default("DROGA"),
  stockMinimo: nonNegativeDecimalString,
  sugerirDilucion: z.boolean().default(false),
  /** Accepts U.I. in recetas and U.I./g partidas (only clase DROGA + MASA unidad base). */
  seDosificaEnUi: z.boolean().default(false),
  /** Its partidas may declare potencia above 100 %. */
  admiteConcentracion: z.boolean().default(false),
  sinonimos: z.array(z.string().max(SINONIMO_MAX_LARGO, `Como máximo ${SINONIMO_MAX_LARGO} caracteres.`)).max(20).default([]),
  /** Required only for a controlled droga with the contralor activo (R12); ignored otherwise. */
  saldoAperturaContralor: nonNegativeDecimalString.optional(),
  /** openspec/changes/lotes-elaborados EL3: the droga is elaborated in the farmacia from this fórmula. */
  formula: formulaInput.default(null),
});

export interface CrearDrogaInput {
  nombre: string;
  unidadBaseId: string;
  esControlada?: boolean;
  tipoControl?: string;
  clase?: string;
  stockMinimo: string;
  sugerirDilucion?: boolean;
  seDosificaEnUi?: boolean;
  admiteConcentracion?: boolean;
  /** Positional (`i` = form field `sinonimo-i`) so rejected entries map back to their input; blanks are skipped. */
  sinonimos?: string[];
  saldoAperturaContralor?: string;
  formula?: FormulaInputCrudo | null;
}

export const crearDrogaCommand = defineCommand({
  name: "drogas.crear",
  permiso: "drogas.crear",
  input: crearDrogaInput,
  audit: { entidad: "droga", accion: TipoAccion.CREAR },
  handler: async ({ tx, session, input }) => {
    // When omitted, derived from tipoControl (same rule as the DB CHECK).
    const esControlada = input.esControlada ?? input.tipoControl !== "NINGUNO";
    if (!tipoControlValido(esControlada, input.tipoControl)) {
      throw new ValidationError('El tipo de control debe ser "Ninguno" si y solo si la droga no es controlada.');
    }
    if (!claseValida(input.clase, input.tipoControl)) throw new ValidationError(MENSAJE_INSUMO_CONTROLADO, { fields: ["clase", "tipoControl"] });
    if (!seDosificaEnUiValida(input.seDosificaEnUi, input.clase)) {
      throw new ValidationError(MENSAJE_UI_SOLO_DROGA, { fields: ["seDosificaEnUi", "clase"] });
    }

    const unidad = await tx.unidadMedida.findUnique({
      where: { id: input.unidadBaseId },
      select: { id: true, nombre: true, simbolo: true, tipoMagnitud: true, fechaBaja: true },
    });
    if (!unidad) throw new NotFoundError("Unidad de medida no encontrada.");
    // DB FK allows baja units; reject them here so the UI picker is not the sole defense.
    if (unidad.fechaBaja !== null) throw new DomainError("La unidad de medida elegida está dada de baja.");
    if (input.seDosificaEnUi && unidad.tipoMagnitud !== "MASA") {
      throw new ValidationError(MENSAJE_UI_REQUIERE_MASA, { fields: ["seDosificaEnUi", "unidadBaseId"] });
    }

    // Accent/case-insensitive across vigente drogas and synonyms (openspec/specs/sinonimos-droga/spec.md).
    const conflicto = await existeNombreVigente(tx, session.tenantId, input.nombre);
    if (conflicto) throw new ValidationError(mensajeConflictoNombre(conflicto), { fields: ["nombre"] });

    const requiereApertura = await requiereAperturaContralorEnTx(tx, session.tenantId, null, input.tipoControl);
    if (requiereApertura && input.saldoAperturaContralor === undefined) {
      throw new ValidationError(
        "El contralor está activo: cargá el saldo de apertura de la droga (el del libro manual, 0 si la farmacia nunca la tuvo).",
        { fields: ["saldoAperturaContralor"] },
      );
    }

    const nombreNormalizado = normalizarTexto(input.nombre);
    const sinonimos: { texto: string; aliasNormalizado: string }[] = [];
    for (const [i, crudo] of input.sinonimos.entries()) {
      const texto = limpiarSinonimo(crudo);
      const aliasNormalizado = normalizarTexto(texto);
      if (aliasNormalizado.length === 0) continue;
      const campo = [`sinonimo-${i}`];
      if (aliasNormalizado === nombreNormalizado) throw new ValidationError(`«${texto}» es el mismo nombre principal de la droga.`, { fields: campo });
      if (sinonimos.some((s) => s.aliasNormalizado === aliasNormalizado)) throw new ValidationError(`«${texto}» está repetido.`, { fields: campo });
      const ocupado = await existeNombreVigente(tx, session.tenantId, texto);
      if (ocupado) throw new ValidationError(mensajeConflictoNombre(ocupado), { fields: campo });
      sinonimos.push({ texto, aliasNormalizado });
    }

    const nueva = await insertDroga(tx, {
      tenantId: session.tenantId,
      nombre: input.nombre,
      unidadBaseId: input.unidadBaseId,
      esControlada,
      tipoControl: input.tipoControl,
      clase: input.clase,
      stockMinimo: input.stockMinimo.toString(),
      sugerirDilucion: input.sugerirDilucion,
      seDosificaEnUi: input.seDosificaEnUi,
      admiteConcentracion: input.admiteConcentracion,
    });

    if (requiereApertura && input.saldoAperturaContralor !== undefined && input.tipoControl !== "NINGUNO") {
      await registrarAperturaContralorEnTx(tx, session, {
        drogaId: nueva.id,
        drogaNombre: input.nombre,
        tipoControl: input.tipoControl,
        saldo: input.saldoAperturaContralor.toString(),
        unidadMedidaId: input.unidadBaseId,
      });
    }

    for (const sinonimo of sinonimos) {
      const alias = await insertSinonimo(tx, { tenantId: session.tenantId, drogaId: nueva.id, ...sinonimo, creadoPorId: session.usuario.id });
      await auditRecord(tx, {
        tenantId: session.tenantId,
        usuarioId: session.usuario.id,
        entidad: "droga_alias",
        entidadId: alias.id,
        accion: TipoAccion.CREAR,
        valorNuevo: { sinonimo: sinonimo.texto, aliasNormalizado: sinonimo.aliasNormalizado, drogaId: nueva.id, droga: input.nombre },
      });
    }

    if (input.formula) await aplicarFormulaEnTx(tx, session, nueva.id, input.formula);

    return {
      output: { id: nueva.id, nombre: input.nombre, unidadBaseId: input.unidadBaseId, clase: input.clase, sinonimos: sinonimos.map((s) => s.texto) },
      audit: {
        entidadId: nueva.id,
        valorNuevo: {
          nombre: input.nombre,
          unidadBaseId: input.unidadBaseId,
          unidadBase: `${unidad.nombre} (${unidad.simbolo})`,
          esControlada,
          tipoControl: input.tipoControl,
          clase: input.clase,
          stockMinimo: input.stockMinimo.toString(),
          sugerirDilucion: input.sugerirDilucion,
          seDosificaEnUi: input.seDosificaEnUi,
          admiteConcentracion: input.admiteConcentracion,
          ...(sinonimos.length > 0 ? { sinonimos: sinonimos.map((s) => s.texto) } : {}),
          ...(requiereApertura && input.saldoAperturaContralor !== undefined ? { saldoAperturaContralor: input.saldoAperturaContralor.toString() } : {}),
        },
      },
    };
  },
});

export async function crearDroga(input: CrearDrogaInput): Promise<{ id: string; nombre: string; unidadBaseId: string; clase: string; sinonimos: string[] }> {
  return crearDrogaCommand.execute(input);
}
