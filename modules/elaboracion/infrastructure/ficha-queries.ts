import type { Prisma } from "@/generated/prisma/client";
import {
  cantidadExcipienteAPesar,
  pesoDeDrogas,
  textoExcipientePorUnidad,
  unidadesDelItem,
  type ItemDosificable,
  type LineaConPeso,
  type PesoFisico,
} from "@/modules/preparaciones/domain/excipiente-por-unidad";

export interface FichaVersionListItem {
  id: string;
  version: number;
  generadaEn: Date;
  generadaPorNombre: string;
  cantidadLineas: number;
  /** At most one non-DESCARTADA preparación per ficha version (INV-P02). */
  preparacionActual: { id: string; estado: string } | null;
}

export async function listVersionesFicha(tx: Prisma.TransactionClient, tenantId: string, itemRecetaId: string): Promise<FichaVersionListItem[]> {
  const rows = await tx.fichaTecnica.findMany({
    where: { tenantId, itemRecetaId },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      generadaEn: true,
      generadaPor: { select: { nombre: true, apellido: true } },
      _count: { select: { lineas: true } },
      preparaciones: {
        where: { estado: { not: "DESCARTADA" } },
        select: { id: true, estado: true },
        take: 1,
      },
    },
  });

  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    generadaEn: r.generadaEn,
    generadaPorNombre: `${r.generadaPor.apellido}, ${r.generadaPor.nombre}`,
    cantidadLineas: r._count.lineas,
    preparacionActual: r.preparaciones[0] ? { id: r.preparaciones[0].id, estado: r.preparaciones[0].estado } : null,
  }));
}

export interface LineaImprimir {
  drogaNombre: string;
  cantidadTeorica: string | null;
  excesoAplicado: string;
  cantidadAPesar: string | null;
  unidadSimbolo: string;
  esEnraseManual: boolean;
  orden: number;
  /** Concentration prescription breakdown (e.g. "5 % × 30 mL"). */
  prescripcion: string | null;
}

export interface FichaParaImprimir {
  id: string;
  version: number;
  generadaEn: Date;
  generadaPorNombre: string;
  itemDescripcion: string | null;
  formaFarmaceutica: string;
  cantidadUnidades: number;
  cantidadTotal: string | null;
  unidadTotalSimbolo: string | null;
  recetaNumeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoNombre: string;
  medicoApellido: string;
  medicoMatricula: string;
  tenantRazonSocial: string;
  tenantNombreFantasia: string | null;
  tenantCuit: string;
  tenantDomicilio: string | null;
  tenantMatriculaFarmacia: string | null;
  lineas: LineaImprimir[];
  /** Excipiente, material, and adicionales (`openspec/specs/insumos-preparacion/spec.md`). */
  insumos: InsumoImprimir[];
}

/** `cantidad` is in the droga's base unit, or `null` when unknown. */
export interface InsumoImprimir {
  nombre: string;
  cantidad: string | null;
  unidadSimbolo: string;
  /** Per-unit excipiente detail (e.g. "= 0,3975 g por cápsula"); `null` otherwise. */
  detalle: string | null;
}

/** `por_unidad` holds per-unit weight when stored/drafted, NULL otherwise. */
type FilaInsumo = { nombre: string; cantidad: string | null; simbolo: string; por_unidad: string | null; factor_a_base: string; tipo_magnitud: string; es_excipiente: boolean };

/**
 * Uses the live preparación's excipiente/insumos if started; otherwise falls back to drafts,
 * subtracting the ficha's active drug weight from the typed excipiente weight as reservation will.
 */
async function getInsumosParaImprimir(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaId: string,
  item: ItemDosificable,
  lineas: readonly LineaConPeso[],
): Promise<InsumoImprimir[]> {
  const preparacion = await tx.preparacion.findFirst({
    where: { tenantId, fichaTecnicaId: fichaId, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    select: { id: true, excipienteDrogaId: true, excipienteTexto: true },
  });
  const filas = preparacion
    ? await tx.$queryRaw<FilaInsumo[]>`
        SELECT d.nombre::text AS nombre, x.cantidad::text AS cantidad, u.simbolo, x.por_unidad::text AS por_unidad,
               u.factor_a_base::text AS factor_a_base, u.tipo_magnitud::text AS tipo_magnitud, (x.grupo = 0) AS es_excipiente
        FROM (
          SELECT 0 AS grupo, 0 AS orden, p.excipiente_droga_id AS droga_id, p.excipiente_cantidad AS cantidad, p.excipiente_cantidad_por_unidad AS por_unidad
          FROM fsj.preparacion p
          WHERE p.tenant_id = ${tenantId}::uuid AND p.id = ${preparacion.id}::uuid AND p.excipiente_droga_id IS NOT NULL
          UNION ALL
          SELECT 1, i.orden, i.droga_id, i.cantidad, NULL
          FROM fsj.insumo_preparacion i
          WHERE i.tenant_id = ${tenantId}::uuid AND i.preparacion_id = ${preparacion.id}::uuid
        ) x
        JOIN fsj.droga d ON d.tenant_id = ${tenantId}::uuid AND d.id = x.droga_id
        JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
        ORDER BY x.grupo, x.orden
      `
    : await tx.$queryRaw<FilaInsumo[]>`
        SELECT d.nombre::text AS nombre, x.cantidad::text AS cantidad, u.simbolo, x.por_unidad::text AS por_unidad,
               u.factor_a_base::text AS factor_a_base, u.tipo_magnitud::text AS tipo_magnitud, (x.grupo = 0) AS es_excipiente
        FROM (
          SELECT 0 AS grupo, 0 AS orden, e.droga_id, e.cantidad, CASE WHEN e.por_unidad THEN e.cantidad END AS por_unidad
          FROM fsj.excipiente_borrador e
          WHERE e.tenant_id = ${tenantId}::uuid AND e.ficha_tecnica_id = ${fichaId}::uuid AND e.droga_id IS NOT NULL
          UNION ALL
          SELECT 1, i.orden, i.droga_id, i.cantidad, NULL
          FROM fsj.insumo_borrador i
          WHERE i.tenant_id = ${tenantId}::uuid AND i.ficha_tecnica_id = ${fichaId}::uuid AND i.droga_id IS NOT NULL
        ) x
        JOIN fsj.droga d ON d.tenant_id = ${tenantId}::uuid AND d.id = x.droga_id
        JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
        ORDER BY x.grupo, x.orden
      `;
  const unidades = unidadesDelItem(item);
  const insumos = filas.map((f): InsumoImprimir => {
    const fila = { nombre: f.nombre, cantidad: f.cantidad, unidadSimbolo: f.simbolo, detalle: null };
    if (!f.cantidad) return fila;
    // The preparación stores the excipiente to weigh (total and per unidad); a draft only the weight typed.
    if (preparacion) {
      if (!f.por_unidad || !unidades) return fila;
      return { ...fila, detalle: textoExcipientePorUnidad(f.por_unidad, f.simbolo, unidades.singular) };
    }
    if (!f.es_excipiente) return fila;
    if (f.por_unidad && !unidades) return fila;
    const aPesar = cantidadExcipienteAPesar({
      cantidad: f.cantidad,
      unidades: f.por_unidad ? unidades : null,
      pesoDrogas: pesoDeDrogas(lineas),
      unidad: { factorABase: f.factor_a_base, tipoMagnitud: f.tipo_magnitud },
    });
    // The drogas weigh as much as the weight typed: nothing to print until it is fixed in the toma.
    if (!aPesar.total.greaterThan(0)) return { ...fila, cantidad: null };
    return {
      ...fila,
      cantidad: aPesar.total.toString(),
      detalle: aPesar.porUnidad && unidades ? textoExcipientePorUnidad(aPesar.porUnidad, f.simbolo, unidades.singular) : null,
    };
  });
  // Legacy preparaciones stored excipiente as plain text without a droga reference.
  if (preparacion && !preparacion.excipienteDrogaId && preparacion.excipienteTexto) {
    insumos.unshift({ nombre: preparacion.excipienteTexto, cantidad: null, unidadSimbolo: "", detalle: null });
  }
  return insumos;
}

/** `pesosFisicos` (by línea `orden`): what the toma's lots weigh, subtracted from a draft excipiente instead of the active. */
export async function getFichaParaImprimir(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaId: string,
  pesosFisicos?: ReadonlyMap<number, PesoFisico>,
): Promise<FichaParaImprimir | null> {
  const ficha = await tx.fichaTecnica.findUnique({
    where: { id: fichaId, tenantId },
    select: {
      id: true,
      version: true,
      generadaEn: true,
      generadaPor: { select: { nombre: true, apellido: true } },
      lineas: {
        orderBy: { orden: "asc" },
        select: {
          drogaNombre: true,
          cantidadTeorica: true,
          excesoAplicado: true,
          cantidadAPesar: true,
          orden: true,
          esEnraseManual: true,
          prescripcion: true,
          unidadMedida: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } },
        },
      },
      itemReceta: {
        select: {
          descripcion: true,
          formaFarmaceutica: true,
          cantidadUnidades: true,
          fraccionDosisPorUnidad: true,
          cantidadTotal: true,
          unidadTotal: { select: { simbolo: true } },
          receta: {
            select: {
              numeroInterno: true,
              paciente: { select: { nombre: true, apellido: true } },
              medico: { select: { nombre: true, apellido: true, matricula: true } },
            },
          },
        },
      },
    },
  });
  if (!ficha) return null;

  // `receta` has no Prisma relation to `tenant`; look up tenant metadata by the already-authorized `tenantId`.
  const tenant = await tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { razonSocial: true, nombreFantasia: true, cuit: true, domicilio: true, matriculaFarmacia: true },
  });

  const receta = ficha.itemReceta.receta;

  return {
    id: ficha.id,
    version: ficha.version,
    generadaEn: ficha.generadaEn,
    generadaPorNombre: `${ficha.generadaPor.apellido}, ${ficha.generadaPor.nombre}`,
    itemDescripcion: ficha.itemReceta.descripcion,
    formaFarmaceutica: ficha.itemReceta.formaFarmaceutica,
    cantidadUnidades: ficha.itemReceta.cantidadUnidades,
    cantidadTotal: ficha.itemReceta.cantidadTotal ? ficha.itemReceta.cantidadTotal.toString() : null,
    unidadTotalSimbolo: ficha.itemReceta.unidadTotal?.simbolo ?? null,
    recetaNumeroInterno: receta.numeroInterno.toString(),
    pacienteNombre: receta.paciente.nombre,
    pacienteApellido: receta.paciente.apellido,
    medicoNombre: receta.medico.nombre,
    medicoApellido: receta.medico.apellido,
    medicoMatricula: receta.medico.matricula,
    tenantRazonSocial: tenant.razonSocial,
    tenantNombreFantasia: tenant.nombreFantasia,
    tenantCuit: tenant.cuit,
    tenantDomicilio: tenant.domicilio,
    tenantMatriculaFarmacia: tenant.matriculaFarmacia,
    lineas: ficha.lineas.map((l) => ({
      drogaNombre: l.drogaNombre,
      cantidadTeorica: l.cantidadTeorica ? l.cantidadTeorica.toString() : null,
      excesoAplicado: l.excesoAplicado.toString(),
      cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
      unidadSimbolo: l.unidadMedida.simbolo,
      esEnraseManual: l.esEnraseManual,
      orden: l.orden,
      prescripcion: l.prescripcion,
    })),
    insumos: await getInsumosParaImprimir(tx, tenantId, ficha.id, {
      formaFarmaceutica: ficha.itemReceta.formaFarmaceutica,
      cantidadUnidades: ficha.itemReceta.cantidadUnidades,
      fraccionDosisPorUnidad: ficha.itemReceta.fraccionDosisPorUnidad.toString(),
    }, ficha.lineas.map((l) => ({
      cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
      esEnraseManual: l.esEnraseManual,
      unidad: { factorABase: l.unidadMedida.factorABase.toString(), tipoMagnitud: l.unidadMedida.tipoMagnitud },
      pesoFisico: pesosFisicos?.get(l.orden) ?? null,
    }))),
  };
}
