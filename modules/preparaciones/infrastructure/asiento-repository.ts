import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { TipoMovimientoContralor } from "@/generated/prisma/enums";
import type { ItemPrescripto } from "../domain/formula-prescripcion";
import { simboloParaMostrar } from "@/modules/elaboracion/domain/concentracion";
import { PLACEHOLDER_DATE, PLACEHOLDER_UUID } from "./preparacion-repository";
import { listInsumosDePreparacion } from "./insumos-repository";

export interface RecetaContextoAsiento {
  recetaId: string;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoNombre: string;
  medicoApellido: string;
  medicoMatricula: string;
}

export async function getRecetaContextoAsiento(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<RecetaContextoAsiento | null> {
  const item = await tx.itemReceta.findUnique({
    where: { id: itemRecetaId, tenantId },
    select: {
      receta: {
        select: {
          id: true,
          paciente: { select: { nombre: true, apellido: true } },
          medico: { select: { nombre: true, apellido: true, matricula: true } },
        },
      },
    },
  });
  if (!item) return null;
  return {
    recetaId: item.receta.id,
    pacienteNombre: item.receta.paciente.nombre,
    pacienteApellido: item.receta.paciente.apellido,
    medicoNombre: item.receta.medico.nombre,
    medicoApellido: item.receta.medico.apellido,
    medicoMatricula: item.receta.medico.matricula,
  };
}

export async function getFechaActivacionContralor(tx: Prisma.TransactionClient, tenantId: string): Promise<Date | null> {
  const row = await tx.tenant.findUnique({ where: { id: tenantId }, select: { fechaActivacionContralor: true } });
  return row?.fechaActivacionContralor ?? null;
}

export interface DetalleAsientoInput {
  lineaPesajeId: string;
  descripcion: string;
  cantidad: string;
  unidadTexto: string;
  orden: number;
}

export interface NuevoAsientoRecetarioInput {
  tenantId: string;
  recetaId: string;
  preparaciones: { preparacionId: string; orden: number }[];
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  registradoPorId: string;
  detalles: DetalleAsientoInput[];
}

/** Prescribed ítem plus excipiente and EXCIPIENTE-class adicionales for the libro's fórmula. */
export async function getItemPrescriptoDePreparacion(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<ItemPrescripto | null> {
  const prep = await tx.preparacion.findUnique({ where: { id: preparacionId, tenantId }, select: { itemRecetaId: true, excipienteTexto: true } });
  if (!prep) return null;
  const item = await tx.itemReceta.findUnique({
    where: { id: prep.itemRecetaId, tenantId },
    select: {
      formaFarmaceutica: true,
      cantidadUnidades: true,
      fraccionDosisPorUnidad: true,
      cantidadTotal: true,
      unidadTotal: { select: { simbolo: true } },
      componentes: {
        select: {
          cantidad: true,
          modoExpresion: true,
          esPrincipioActivo: true,
          posicion: true,
          droga: { select: { nombre: true } },
          unidadMedida: { select: { simbolo: true } },
          unidadReferencia: { select: { simbolo: true } },
        },
      },
    },
  });
  if (!item) return null;
  // EXCIPIENTE-class adicionales go into the fórmula; MATERIAL never does.
  const adicionales = (await listInsumosDePreparacion(tx, tenantId, preparacionId)).filter((i) => i.tipo === "ADICIONAL" && i.clase === "EXCIPIENTE").map((i) => i.texto);
  return {
    formaFarmaceutica: item.formaFarmaceutica,
    cantidadUnidades: item.cantidadUnidades,
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
    cantidadTotal: item.cantidadTotal === null ? null : item.cantidadTotal.toString(),
    unidadTotalSimbolo: item.unidadTotal?.simbolo ?? null,
    componentes: item.componentes.map((c) => ({
      drogaNombre: c.droga.nombre,
      cantidad: c.cantidad === null ? null : c.cantidad.toString(),
      unidadSimbolo: simboloParaMostrar(c.modoExpresion, c.unidadMedida.simbolo, c.unidadReferencia?.simbolo ?? null),
      modoExpresion: c.modoExpresion,
      esPrincipioActivo: c.esPrincipioActivo,
      posicion: c.posicion,
    })),
    excipiente: prep.excipienteTexto,
    adicionales,
  };
}

/**
 * Inserts child rows (`asiento_preparacion`, `detalle_asiento`) before `asiento_recetario` using an app-generated UUID:
 * the BEFORE INSERT hash trigger requires them to exist, and both child FKs are DEFERRABLE INITIALLY DEFERRED.
 */
export async function insertAsientoRecetario(tx: Prisma.TransactionClient, input: NuevoAsientoRecetarioInput): Promise<{ id: string; numeroCorrelativo: string }> {
  const asientoId = randomUUID();

  for (const vinculo of input.preparaciones) {
    await tx.asientoPreparacion.create({
      data: { tenantId: input.tenantId, asientoRecetarioId: asientoId, preparacionId: vinculo.preparacionId, orden: vinculo.orden },
    });
  }

  for (const detalle of input.detalles) {
    await tx.detalleAsiento.create({
      data: {
        tenantId: input.tenantId,
        asientoRecetarioId: asientoId,
        lineaPesajeId: detalle.lineaPesajeId,
        descripcion: detalle.descripcion,
        cantidad: detalle.cantidad,
        unidadTexto: detalle.unidadTexto,
        orden: detalle.orden,
      },
    });
  }

  const asiento = await tx.asientoRecetario.create({
    data: {
      id: asientoId,
      tenantId: input.tenantId,
      libroId: PLACEHOLDER_UUID,
      numeroCorrelativo: BigInt(0),
      fechaAsiento: PLACEHOLDER_DATE,
      origen: "SISTEMA",
      recetaId: input.recetaId,
      pacienteTexto: input.pacienteTexto,
      medicoTexto: input.medicoTexto,
      formulaTexto: input.formulaTexto,
      hashIntegridad: "",
      hashAnterior: "",
      registradoPorId: input.registradoPorId,
    },
    select: { id: true, numeroCorrelativo: true },
  });

  return { id: asiento.id, numeroCorrelativo: asiento.numeroCorrelativo.toString() };
}

export async function getAsientoSistemaDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<{ numeroCorrelativo: string } | null> {
  const row = await tx.asientoRecetario.findFirst({ where: { tenantId, recetaId, origen: "SISTEMA" }, select: { numeroCorrelativo: true } });
  return row ? { numeroCorrelativo: row.numeroCorrelativo.toString() } : null;
}

export interface NuevoAsientoContralorInput {
  tenantId: string;
  drogaId: string;
  drogaDescripcion: string;
  cantidad: string;
  unidadMedidaId: string;
  movimientoStockId: string;
  asientoRecetarioId: string;
  registradoPorId: string;
}

/** Trigger-assigned columns use placeholders (overwritten by BEFORE INSERT trigger). */
export async function insertAsientoContralorEgreso(tx: Prisma.TransactionClient, input: NuevoAsientoContralorInput): Promise<{ id: string }> {
  return tx.asientoContralor.create({
    data: {
      tenantId: input.tenantId,
      libroId: PLACEHOLDER_UUID,
      numeroCorrelativo: BigInt(0),
      fechaAsiento: PLACEHOLDER_DATE,
      tipoMovimiento: "EGRESO" as TipoMovimientoContralor,
      drogaId: input.drogaId,
      drogaDescripcion: input.drogaDescripcion,
      cantidad: input.cantidad,
      unidadMedidaId: input.unidadMedidaId,
      saldoAnterior: "0",
      saldoPosterior: "0",
      movimientoStockId: input.movimientoStockId,
      asientoRecetarioId: input.asientoRecetarioId,
      hashIntegridad: "",
      hashAnterior: "",
      registradoPorId: input.registradoPorId,
    },
    select: { id: true },
  });
}
