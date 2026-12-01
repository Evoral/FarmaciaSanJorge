import type { Prisma, TipoMagnitud } from "@/generated/prisma/client";
import type { EstadoReceta, FormaFarmaceutica, ModoExpresion, OrigenReceta } from "../domain/receta";
import { ordenarComponentes } from "@/modules/elaboracion/domain/orden-componentes";
import { simboloParaMostrar } from "@/modules/elaboracion/domain/concentracion";
import { zonaHorariaTenant } from "./listado-queries";

export interface ComponenteDetalle {
  id: string;
  drogaId: string;
  drogaNombre: string;
  drogaAliasId: string | null;
  sinonimo: string | null;
  cantidad: string | null;
  unidadMedidaId: string;
  unidadMedidaSimbolo: string;
  modoExpresion: ModoExpresion;
  unidadReferenciaId: string | null;
  unidadReferenciaSimbolo: string | null;
  esPrincipioActivo: boolean;
  seDosificaEnUi: boolean;
}

export interface ItemDetalle {
  id: string;
  descripcion: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  unidadTotalSimbolo: string | null;
  observaciones: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: ComponenteDetalle[];
  /** Derived display hint (not a stored column) from `fsj.preparacion` / `fsj.asiento_recetario`. */
  estadoAsiento: "PENDIENTE" | "VIGENTE" | "SIN_EFECTO";
}

async function getEstadoAsientoPorItem(
  tx: Prisma.TransactionClient,
  tenantId: string,
  recetaId: string,
): Promise<Map<string, "PENDIENTE" | "VIGENTE" | "SIN_EFECTO">> {
  const rows = await tx.$queryRaw<{ item_id: string; estado: "PENDIENTE" | "VIGENTE" | "SIN_EFECTO" }[]>`
    SELECT
      ir.id AS item_id,
      CASE
        WHEN a.id IS NULL THEN 'PENDIENTE'
        WHEN a.estado = 'ANULADO' OR EXISTS (
          SELECT 1 FROM fsj.asiento_recetario r WHERE r.tenant_id = a.tenant_id AND r.asiento_original_id = a.id
        ) THEN 'SIN_EFECTO'
        ELSE 'VIGENTE'
      END AS estado
    FROM fsj.item_receta ir
    LEFT JOIN fsj.preparacion p ON p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA'
    -- D8 (migration 0082): the SISTEMA asiento of the preparación, legacy per-ítem or por receta.
    LEFT JOIN fsj.v_asiento_sistema_preparacion v ON v.tenant_id = p.tenant_id AND v.preparacion_id = p.id
    LEFT JOIN fsj.asiento_recetario a ON a.tenant_id = v.tenant_id AND a.id = v.asiento_recetario_id
    WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid
  `;
  return new Map(rows.map((r) => [r.item_id, r.estado]));
}

export interface RecetaDetalle {
  id: string;
  numeroInterno: string;
  pacienteId: string;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoId: string;
  medicoNombre: string;
  medicoApellido: string;
  medicoMatricula: string;
  fechaCreada: Date;
  fechaPrescripcion: Date;
  fechaValidaDesde: Date | null;
  fechaIngreso: Date;
  origen: OrigenReceta;
  estado: EstadoReceta;
  motivoAnulacion: string | null;
  registradaPorNombre: string;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
  pagada: boolean;
  pagadaEn: Date | null;
  pagadaPorNombre: string | null;
  /** In a lote de archivo: entrega can no longer be reverted (openspec/specs/anular-entrega/spec.md). */
  archivada: boolean;
  /** Tenant time zone for formatting `pagadaEn` in local time. */
  zonaHoraria: string;
  emisor: string | null;
  nroRecetaEmisor: string | null;
  urlVerificacion: string | null;
  items: ItemDetalle[];
}

export async function getRecetaConItems(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<RecetaDetalle | null> {
  const receta = await tx.receta.findUnique({
    where: { id, tenantId },
    include: {
      paciente: { select: { nombre: true, apellido: true } },
      medico: { select: { nombre: true, apellido: true, matricula: true } },
      registradaPor: { select: { nombre: true, apellido: true } },
      pagadaPor: { select: { nombre: true, apellido: true } },
      items: {
        include: {
          unidadTotal: { select: { simbolo: true } },
          componentes: {
            include: {
              droga: { select: { nombre: true, seDosificaEnUi: true } },
              drogaAlias: { select: { texto: true } },
              unidadMedida: { select: { simbolo: true } },
              unidadReferencia: { select: { simbolo: true } },
            },
          },
        },
      },
    },
  });
  if (!receta) return null;

  const estadoAsientoPorItem = await getEstadoAsientoPorItem(tx, tenantId, receta.id);

  return {
    id: receta.id,
    numeroInterno: receta.numeroInterno.toString(),
    pacienteId: receta.pacienteId,
    pacienteNombre: receta.paciente.nombre,
    pacienteApellido: receta.paciente.apellido,
    medicoId: receta.medicoId,
    medicoNombre: receta.medico.nombre,
    medicoApellido: receta.medico.apellido,
    medicoMatricula: receta.medico.matricula,
    fechaCreada: receta.fechaCreada,
    fechaPrescripcion: receta.fechaPrescripcion,
    fechaValidaDesde: receta.fechaValidaDesde,
    fechaIngreso: receta.fechaIngreso,
    origen: receta.origen,
    estado: receta.estado,
    motivoAnulacion: receta.motivoAnulacion,
    registradaPorNombre: `${receta.registradaPor.apellido}, ${receta.registradaPor.nombre}`,
    diagnosticoCodigo: receta.diagnosticoCodigo,
    diagnosticoDescripcion: receta.diagnosticoDescripcion,
    domicilioPaciente: receta.domicilioPaciente,
    domicilioEntrega: receta.domicilioEntrega,
    pagada: receta.pagada,
    pagadaEn: receta.pagadaEn,
    pagadaPorNombre: receta.pagadaPor ? `${receta.pagadaPor.apellido}, ${receta.pagadaPor.nombre}` : null,
    archivada: receta.loteArchivoId !== null,
    zonaHoraria: await zonaHorariaTenant(tx, tenantId),
    emisor: receta.emisor,
    nroRecetaEmisor: receta.nroRecetaEmisor,
    urlVerificacion: receta.urlVerificacion,
    items: receta.items.map((item) => ({
      id: item.id,
      descripcion: item.descripcion,
      formaFarmaceutica: item.formaFarmaceutica,
      cantidadUnidades: item.cantidadUnidades,
      fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
      cantidadTotal: item.cantidadTotal ? item.cantidadTotal.toString() : null,
      unidadTotalId: item.unidadTotalId,
      unidadTotalSimbolo: item.unidadTotal?.simbolo ?? null,
      observaciones: item.observaciones,
      posologia: item.posologia,
      duracionTratamientoDias: item.duracionTratamientoDias,
      estadoAsiento: estadoAsientoPorItem.get(item.id) ?? "PENDIENTE",
      componentes: ordenarComponentes(
        item.componentes.map((c) => ({
          id: c.id,
          drogaId: c.drogaId,
          drogaNombre: c.droga.nombre,
          drogaAliasId: c.drogaAliasId,
          sinonimo: c.drogaAlias?.texto ?? null,
          cantidad: c.cantidad ? c.cantidad.toString() : null,
          unidadMedidaId: c.unidadMedidaId,
          unidadMedidaSimbolo: simboloParaMostrar(c.modoExpresion, c.unidadMedida.simbolo, c.unidadReferencia?.simbolo ?? null),
          modoExpresion: c.modoExpresion,
          unidadReferenciaId: c.unidadReferenciaId,
          unidadReferenciaSimbolo: c.unidadReferencia?.simbolo ?? null,
          esPrincipioActivo: c.esPrincipioActivo,
          seDosificaEnUi: c.droga.seDosificaEnUi,
          posicion: c.posicion,
        })),
      ),
    })),
  };
}

export interface ItemParaResumenPago {
  id: string;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  componentes: {
    drogaId: string;
    cantidad: string | null;
    unidadMedidaId: string;
    modoExpresion: ModoExpresion;
    unidadReferenciaId: string | null;
    drogaAliasId: string | null;
  }[];
  ultimaCotizacion: {
    /** With IVA; falls back to `costoInsumos` for legacy cotizaciones stored without IVA. */
    costoConIva: string;
    precioFinal: string;
  } | null;
  ultimaFichaLineas:
    | {
        drogaId: string;
        drogaNombre: string;
        unidadSimbolo: string;
        unidad: { factorABase: string; tipoMagnitud: TipoMagnitud };
        cantidadAPesar: string | null;
        esEnraseManual: boolean;
        orden: number;
      }[]
    | null;
}

export async function getItemsParaResumenPago(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<ItemParaResumenPago[] | null> {
  const receta = await tx.receta.findUnique({
    where: { id: recetaId, tenantId },
    select: {
      // Same item order as `getReceta` (no orderBy) so "Ítem N" matches the detail page.
      items: {
        select: {
          id: true,
          formaFarmaceutica: true,
          cantidadUnidades: true,
          fraccionDosisPorUnidad: true,
          cantidadTotal: true,
          unidadTotalId: true,
          componentes: {
            orderBy: [{ posicion: "asc" }, { id: "asc" }],
            select: {
              drogaId: true,
              cantidad: true,
              unidadMedidaId: true,
              modoExpresion: true,
              unidadReferenciaId: true,
              drogaAliasId: true,
            },
          },
          cotizaciones: {
            orderBy: { calculadaEn: "desc" },
            take: 1,
            select: { costoInsumos: true, costoInsumosConIva: true, precioFinal: true },
          },
          fichas: {
            orderBy: { version: "desc" },
            take: 1,
            select: {
              lineas: {
                orderBy: { orden: "asc" },
                select: {
                  drogaId: true,
                  drogaNombre: true,
                  cantidadAPesar: true,
                  esEnraseManual: true,
                  orden: true,
                  unidadMedida: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!receta) return null;

  return receta.items.map((item) => {
    const cot = item.cotizaciones[0];
    const ficha = item.fichas[0];
    return {
      id: item.id,
      formaFarmaceutica: item.formaFarmaceutica,
      cantidadUnidades: item.cantidadUnidades,
      fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
      cantidadTotal: item.cantidadTotal ? item.cantidadTotal.toString() : null,
      unidadTotalId: item.unidadTotalId,
      componentes: item.componentes.map((c) => ({
        drogaId: c.drogaId,
        cantidad: c.cantidad ? c.cantidad.toString() : null,
        unidadMedidaId: c.unidadMedidaId,
        modoExpresion: c.modoExpresion,
        unidadReferenciaId: c.unidadReferenciaId,
        drogaAliasId: c.drogaAliasId,
      })),
      ultimaCotizacion: cot ? { costoConIva: (cot.costoInsumosConIva ?? cot.costoInsumos).toString(), precioFinal: cot.precioFinal.toString() } : null,
      ultimaFichaLineas: ficha
        ? ficha.lineas.map((l) => ({
            drogaId: l.drogaId,
            drogaNombre: l.drogaNombre,
            unidadSimbolo: l.unidadMedida.simbolo,
            unidad: { factorABase: l.unidadMedida.factorABase.toString(), tipoMagnitud: l.unidadMedida.tipoMagnitud },
            cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
            esEnraseManual: l.esEnraseManual,
            orden: l.orden,
          }))
        : null,
    };
  });
}
