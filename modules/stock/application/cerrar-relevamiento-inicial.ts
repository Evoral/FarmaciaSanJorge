/**
 * openspec/specs/existencia-inicial/spec.md (R6-R8).
 * Password check runs in its own tx so failed-attempt audit commits even when
 * close is refused; closing is irreversible.
 */
import { z } from "zod";
import { defineCommand, defineQuery, TipoAccion } from "@/shared/usecase";
import type { ExecuteOptions } from "@/shared/usecase";
import { DomainError } from "@/shared/errors";
import { formatCantidadExacta } from "@/shared/format/cantidad";
import { diferenciasControladas, type EstadoRelevamientoInicial, type SaldoControlada } from "../domain/existencia-inicial";
import {
  cerrarRelevamientoInicial as updateCerrarRelevamiento,
  contarExistenciaInicialPorDroga,
  getEstadoRelevamientoInicial,
  listSaldosControladas,
  lockTenantRelevamiento,
  relevamientoInicialAbierto,
  tienePartidasExistenciaInicial,
  type ExistenciaInicialPorDroga,
} from "../infrastructure/existencia-inicial-repository";
import {
  countFilasRelevamiento,
  deleteAllFilasRelevamiento,
} from "../infrastructure/relevamiento-fila-repository";
import { getFechaActivacionContralor, getZonaHorariaTenant } from "../infrastructure/referencias-repository";
import { esDtVigenteHoy } from "../infrastructure/co-firma-repository";
import { verificarPasswordDtPartidaCommand } from "./verificar-password-dt-partida";

export interface RelevamientoInicialResult {
  estado: EstadoRelevamientoInicial;
  cargadoPorDroga: ExistenciaInicialPorDroga[];
  contralorActivo: boolean;
  diferenciasControladas: SaldoControlada[];
  puedeCerrar: boolean;
  zonaHoraria: string;
}

async function diferenciasSiContralorActivo(tx: Parameters<typeof listSaldosControladas>[0], tenantId: string) {
  const contralorActivo = (await getFechaActivacionContralor(tx, tenantId)) !== null;
  return { contralorActivo, diferencias: contralorActivo ? diferenciasControladas(await listSaldosControladas(tx, tenantId)) : [] };
}

export const getRelevamientoInicialQuery = defineQuery({
  name: "stock.relevamiento_inicial.ver",
  permiso: "stock.ver",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<RelevamientoInicialResult> => {
    const estado = await getEstadoRelevamientoInicial(tx, session.tenantId);
    const cargadoPorDroga = await contarExistenciaInicialPorDroga(tx, session.tenantId);
    const { contralorActivo, diferencias } = await diferenciasSiContralorActivo(tx, session.tenantId);
    const puedeCerrar = estado.abierto && (await esDtVigenteHoy(tx, session.tenantId, session.usuario.id));
    const zonaHoraria = await getZonaHorariaTenant(tx, session.tenantId);
    return { estado, cargadoPorDroga, contralorActivo, diferenciasControladas: diferencias, puedeCerrar, zonaHoraria };
  },
});

export async function getRelevamientoInicial(): Promise<RelevamientoInicialResult> {
  return getRelevamientoInicialQuery.execute({});
}

export const debeMostrarTabExistenciaInicialQuery = defineQuery({
  name: "stock.relevamiento_inicial.mostrar_tab",
  permiso: "stock.ver",
  input: z.object({}),
  handler: async ({ tx, session }): Promise<boolean> => {
    if (await relevamientoInicialAbierto(tx, session.tenantId)) return true;
    return tienePartidasExistenciaInicial(tx, session.tenantId);
  },
});

export async function debeMostrarTabExistenciaInicial(): Promise<boolean> {
  return debeMostrarTabExistenciaInicialQuery.execute({});
}

function describirDiferencia(d: SaldoControlada): string {
  const saldo = d.saldoContralor === null ? "sin apertura" : formatCantidadExacta(d.saldoContralor, d.unidadSimbolo);
  return `${d.drogaNombre}: contralor ${saldo}, stock ${formatCantidadExacta(d.stockFisico, d.unidadSimbolo)}`;
}

const cerrarRelevamientoInicialInput = z.object({
  descartarFilas: z.boolean().default(false),
});

/** NOT exported -- reachable only through `cerrarRelevamientoInicial`, below. */
const cerrarRelevamientoInicialInternalCommand = defineCommand({
  name: "stock.relevamiento_inicial.cerrar",
  permiso: "stock.ajuste.autorizar",
  input: cerrarRelevamientoInicialInput,
  audit: { entidad: "tenant", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    await lockTenantRelevamiento(tx, session.tenantId);
    if (!(await esDtVigenteHoy(tx, session.tenantId, session.usuario.id))) {
      throw new DomainError("Solo el Director Técnico vigente (titular o suplente) puede cerrar el relevamiento inicial.");
    }

    const estado = await getEstadoRelevamientoInicial(tx, session.tenantId);
    if (!estado.abierto) throw new DomainError("El relevamiento inicial ya está cerrado.");

    const { diferencias } = await diferenciasSiContralorActivo(tx, session.tenantId);
    if (diferencias.length > 0) {
      throw new DomainError(
        `No se puede cerrar: el libro contralor no coincide con el stock de ${diferencias.map(describirDiferencia).join("; ")}.`,
      );
    }

    const cantFilas = await countFilasRelevamiento(tx, session.tenantId);
    if (cantFilas > 0) {
      if (!input.descartarFilas) {
        throw new DomainError(
          `Quedan ${cantFilas} fila${cantFilas === 1 ? "" : "s"} en la planilla. Pasalas a stock o confirmá descartarlas para cerrar.`,
        );
      }
      await deleteAllFilasRelevamiento(tx, session.tenantId);
    }

    const cargado = await contarExistenciaInicialPorDroga(tx, session.tenantId);
    const cerradoEn = await updateCerrarRelevamiento(tx, session.tenantId, session.usuario.id);
    return {
      output: { cerradoEn },
      audit: {
        entidadId: session.tenantId,
        valorAnterior: { relevamientoInicialCerradoEn: null },
        valorNuevo: {
          relevamientoInicialCerradoEn: cerradoEn.toISOString(),
          drogas: cargado.length,
          partidas: cargado.reduce((total, d) => total + d.partidas, 0),
          ...(cantFilas > 0 && input.descartarFilas ? { filasDescartadas: cantFilas } : {}),
        },
      },
    };
  },
});

export async function cerrarRelevamientoInicial(
  input: { password: string; descartarFilas?: boolean },
  options?: ExecuteOptions,
): Promise<{ cerradoEn: Date }> {
  const verificacion = await verificarPasswordDtPartidaCommand.execute({ password: input.password }, options);
  if (!verificacion.ok) throw new DomainError(verificacion.message, { fields: ["password"] });
  return cerrarRelevamientoInicialInternalCommand.execute(
    { descartarFilas: input.descartarFilas ?? false },
    options,
  );
}
