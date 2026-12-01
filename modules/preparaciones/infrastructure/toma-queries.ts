import { Prisma } from "@/generated/prisma/client";
import type { EstadoReceta, TipoInsumo } from "@/generated/prisma/enums";
import type { UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import { ordenarComponentes } from "@/modules/elaboracion/domain/orden-componentes";
import { simboloParaMostrar } from "@/modules/elaboracion/domain/concentracion";
import { textoExcipienteUsado } from "./borrador-repository";
import { asientoSistemaDe } from "../domain/asiento-receta";
import { zonaHorariaTenant } from "./filtro-receta-sql";
import type { ComponenteDePendiente } from "./pendientes-queries";

export interface LineaDeFichaToma {
  drogaId: string;
  drogaNombre: string;
  cantidadTeorica: string | null;
  excesoAplicado: string;
  cantidadAPesar: string | null;
  unidadSimbolo: string;
  esEnraseManual: boolean;
  orden: number;
  prescripcion: string | null;
}

export interface LineaDeFichaTomaConUnidades extends LineaDeFichaToma {
  unidad: UnidadDeConversion;
  unidadStock: UnidadDeConversion & { simbolo: string };
}

export interface FichaDeItemToma {
  id: string;
  version: number;
  generadaEn: Date;
  generadaPorNombre: string;
  lineas: LineaDeFichaTomaConUnidades[];
}

export interface ItemDeToma {
  id: string;
  descripcion: string | null;
  formaFarmaceutica: string;
  cantidadUnidades: number;
  cantidadTotal: string | null;
  unidadTotalSimbolo: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: ComponenteDePendiente[];
  /** Live preparación's ficha (R20), else the latest version; `null` when none. */
  ficha: FichaDeItemToma | null;
  preparacion: PreparacionDeItemToma | null;
}

export interface ReservaDeItemToma {
  partidaId: string;
  drogaNombre: string;
  lote: string;
  cantidad: string;
  unidadSimbolo: string;
  fechaVencimiento: string | null;
  equivalenciaManual?: boolean;
}

export interface PreparacionDeItemToma {
  id: string;
  estado: "INICIADA" | "CONFIRMADA";
  fichaTecnicaId: string;
  reservas: ReservaDeItemToma[];
  /** True when all reserved quantities still fit their partidas and none expired; `false` prompts "Modificar reserva". */
  reservaAlcanza: boolean;
  etiquetaGenerada: boolean;
  etiquetaImpresa: boolean;
  asientoSinEfecto: boolean;
  excipiente: string | null;
  insumos: { tipo: TipoInsumo; texto: string }[];
}

export interface RecetaDeToma {
  id: string;
  numeroInterno: string;
  estado: EstadoReceta;
  origen: string;
  fechaPrescripcion: Date;
  fechaIngreso: Date;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoNombre: string;
  medicoApellido: string;
  medicoMatricula: string;
  tomadaPorId: string | null;
  tomadaPorNombre: string | null;
  tomadaEn: Date | null;
  zonaHoraria: string;
  /** Same unordered read as receta detail page so "Ítem N" matches. */
  items: ItemDeToma[];
}

const SELECT_ASIENTO_SIN_EFECTO = { estado: true, _count: { select: { rectificativos: true } } } satisfies Prisma.AsientoRecetarioSelect;

export async function getRecetaDeToma(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<RecetaDeToma | null> {
  const receta = await tx.receta.findUnique({
    where: { id: recetaId, tenantId },
    select: {
      id: true,
      numeroInterno: true,
      estado: true,
      origen: true,
      fechaPrescripcion: true,
      fechaIngreso: true,
      diagnosticoCodigo: true,
      diagnosticoDescripcion: true,
      domicilioPaciente: true,
      tomadaPorId: true,
      tomadaEn: true,
      tomadaPor: { select: { nombre: true, apellido: true } },
      paciente: { select: { nombre: true, apellido: true } },
      medico: { select: { nombre: true, apellido: true, matricula: true } },
      items: {
        select: {
          id: true,
          descripcion: true,
          formaFarmaceutica: true,
          cantidadUnidades: true,
          fraccionDosisPorUnidad: true,
          cantidadTotal: true,
          unidadTotal: { select: { simbolo: true } },
          posologia: true,
          duracionTratamientoDias: true,
          componentes: {
            select: {
              id: true,
              cantidad: true,
              modoExpresion: true,
              esPrincipioActivo: true,
              posicion: true,
              droga: { select: { nombre: true } },
              drogaAlias: { select: { texto: true } },
              unidadMedida: { select: { simbolo: true } },
              unidadReferencia: { select: { simbolo: true } },
            },
          },
          fichas: { orderBy: { version: "desc" }, take: 1, select: SELECT_FICHA_TOMA },
        },
      },
    },
  });
  if (!receta) return null;

  const preparaciones = await tx.preparacion.findMany({
    where: { tenantId, itemRecetaId: { in: receta.items.map((i) => i.id) }, estado: { in: ["INICIADA", "CONFIRMADA"] } },
    select: {
      id: true,
      estado: true,
      itemRecetaId: true,
      fichaTecnicaId: true,
      excipienteTexto: true,
      excipienteDrogaId: true,
      excipienteCantidad: true,
      excipienteCantidadPorUnidad: true,
      etiqueta: { select: { id: true, impresa: true } },
      asientosRecetario: { where: { origen: "SISTEMA" }, take: 1, select: SELECT_ASIENTO_SIN_EFECTO },
      asientoPreparacion: { select: { asiento: { select: SELECT_ASIENTO_SIN_EFECTO } } },
    },
  });
  const excipienteIds = [...new Set(preparaciones.flatMap((p) => (p.excipienteDrogaId ? [p.excipienteDrogaId] : [])))];
  const drogasExcipiente = new Map(
    (excipienteIds.length === 0
      ? []
      : await tx.droga.findMany({ where: { tenantId, id: { in: excipienteIds } }, select: { id: true, nombre: true, unidadBase: { select: { simbolo: true } } } })
    ).map((d) => [d.id, { nombre: d.nombre, simbolo: d.unidadBase.simbolo }]),
  );
  // Live preparación on an older ficha version keeps its own ficha (R20).
  const ultimaFichaIds = new Set(receta.items.flatMap((i) => (i.fichas[0] ? [i.fichas[0].id] : [])));
  const fichaIdsDePreparaciones = [...new Set(preparaciones.map((p) => p.fichaTecnicaId).filter((id) => !ultimaFichaIds.has(id)))];
  const fichasDePreparaciones =
    fichaIdsDePreparaciones.length === 0 ? [] : await tx.fichaTecnica.findMany({ where: { tenantId, id: { in: fichaIdsDePreparaciones } }, select: SELECT_FICHA_TOMA });
  const iniciadaIds = preparaciones.filter((p) => p.estado === "INICIADA").map((p) => p.id);
  const insumos =
    iniciadaIds.length === 0
      ? []
      : await tx.insumoPreparacion.findMany({
          where: { tenantId, preparacionId: { in: iniciadaIds } },
          orderBy: [{ preparacionId: "asc" }, { orden: "asc" }],
          select: { preparacionId: true, tipo: true, texto: true },
        });
  // Excludes chosen-but-unneeded rows with cantidad = 0.
  const reservas =
    iniciadaIds.length === 0
      ? []
      : await tx.$queryRaw<
          {
            preparacion_id: string;
            partida_id: string;
            droga_nombre: string;
            lote: string;
            cantidad: string;
            simbolo: string;
            fecha_vencimiento: string | null;
            equivalencia_manual: boolean;
            alcanza: boolean;
          }[]
        >`
          SELECT rs.preparacion_id, rs.partida_id, coalesce(l.droga_nombre, d.nombre::text) AS droga_nombre, p.lote, rs.cantidad::text AS cantidad, u.simbolo,
            p.fecha_vencimiento_vigente::text AS fecha_vencimiento,
            rs.equivalencia_manual,
            (rs.cantidad <= p.cantidad_disponible - (
               SELECT coalesce(sum(o.cantidad), 0)
               FROM fsj.reserva_stock o
               JOIN fsj.preparacion op ON op.tenant_id = o.tenant_id AND op.id = o.preparacion_id AND op.estado = 'INICIADA'
               WHERE o.tenant_id = rs.tenant_id AND o.partida_id = rs.partida_id AND o.preparacion_id <> rs.preparacion_id
             )
             AND (p.fecha_vencimiento_vigente IS NULL OR p.fecha_vencimiento_vigente >= fsj.jornada_actual(rs.tenant_id))) AS alcanza
          FROM fsj.reserva_stock rs
          -- LEFT: the excipiente's reserva has no línea (migration 0092); it is listed last.
          LEFT JOIN fsj.linea_pesaje l ON l.tenant_id = rs.tenant_id AND l.id = rs.linea_pesaje_id
          JOIN fsj.partida p ON p.tenant_id = rs.tenant_id AND p.id = rs.partida_id
          JOIN fsj.droga d ON d.tenant_id = rs.tenant_id AND d.id = p.droga_id
          JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
          WHERE rs.tenant_id = ${tenantId}::uuid AND rs.preparacion_id = ANY(${iniciadaIds}::uuid[]) AND rs.cantidad > 0
          ORDER BY l.orden ASC NULLS LAST, p.lote ASC
        `;
  const preparacionDe = (itemId: string): ItemDeToma["preparacion"] => {
    const delItem = preparaciones.filter((p) => p.itemRecetaId === itemId);
    const elegida = delItem.find((p) => p.estado === "CONFIRMADA") ?? delItem.find((p) => p.estado === "INICIADA");
    if (!elegida) return null;
    const confirmada = elegida.estado === "CONFIRMADA";
    const propias = confirmada ? [] : reservas.filter((r) => r.preparacion_id === elegida.id);
    const asiento = asientoSistemaDe(elegida);
    return {
      id: elegida.id,
      estado: confirmada ? "CONFIRMADA" : "INICIADA",
      fichaTecnicaId: elegida.fichaTecnicaId,
      reservas: propias.map((r) => ({
        partidaId: r.partida_id,
        drogaNombre: r.droga_nombre,
        lote: r.lote,
        cantidad: r.cantidad,
        unidadSimbolo: r.simbolo,
        fechaVencimiento: r.fecha_vencimiento,
        equivalenciaManual: r.equivalencia_manual,
      })),
      reservaAlcanza: propias.every((r) => r.alcanza),
      excipiente: textoExcipienteUsado(elegida, receta.items.find((i) => i.id === itemId) ?? null, drogasExcipiente),
      insumos: confirmada ? [] : insumos.filter((i) => i.preparacionId === elegida.id).map((i) => ({ tipo: i.tipo, texto: i.texto })),
      etiquetaGenerada: confirmada && elegida.etiqueta !== null,
      etiquetaImpresa: confirmada && (elegida.etiqueta?.impresa ?? false),
      asientoSinEfecto: confirmada && asiento !== undefined && (asiento.estado === "ANULADO" || asiento._count.rectificativos > 0),
    };
  };

  return {
    id: receta.id,
    numeroInterno: receta.numeroInterno.toString(),
    estado: receta.estado,
    origen: receta.origen,
    fechaPrescripcion: receta.fechaPrescripcion,
    fechaIngreso: receta.fechaIngreso,
    diagnosticoCodigo: receta.diagnosticoCodigo,
    diagnosticoDescripcion: receta.diagnosticoDescripcion,
    domicilioPaciente: receta.domicilioPaciente,
    pacienteNombre: receta.paciente.nombre,
    pacienteApellido: receta.paciente.apellido,
    medicoNombre: receta.medico.nombre,
    medicoApellido: receta.medico.apellido,
    medicoMatricula: receta.medico.matricula,
    tomadaPorId: receta.tomadaPorId,
    tomadaPorNombre: receta.tomadaPor ? `${receta.tomadaPor.apellido}, ${receta.tomadaPor.nombre}` : null,
    tomadaEn: receta.tomadaEn,
    zonaHoraria: await zonaHorariaTenant(tx, tenantId),
    items: receta.items.map((item) => {
      const preparacion = preparacionDe(item.id);
      const ficha = (preparacion && fichasDePreparaciones.find((f) => f.id === preparacion.fichaTecnicaId)) || item.fichas[0];
      return {
        id: item.id,
        descripcion: item.descripcion,
        formaFarmaceutica: item.formaFarmaceutica,
        cantidadUnidades: item.cantidadUnidades,
        cantidadTotal: item.cantidadTotal ? item.cantidadTotal.toString() : null,
        unidadTotalSimbolo: item.unidadTotal?.simbolo ?? null,
        posologia: item.posologia,
        duracionTratamientoDias: item.duracionTratamientoDias,
        componentes: ordenarComponentes(
          item.componentes.map((c) => ({
            id: c.id,
            drogaNombre: c.droga.nombre,
            sinonimo: c.drogaAlias?.texto ?? null,
            cantidad: c.cantidad ? c.cantidad.toString() : null,
            unidadMedidaSimbolo: simboloParaMostrar(c.modoExpresion, c.unidadMedida.simbolo, c.unidadReferencia?.simbolo ?? null),
            modoExpresion: c.modoExpresion,
            esPrincipioActivo: c.esPrincipioActivo,
            posicion: c.posicion,
          })),
        ),
        ficha: ficha ? fichaDeToma(ficha) : null,
        preparacion,
      };
    }),
  };
}

const SELECT_FICHA_TOMA = {
  id: true,
  version: true,
  generadaEn: true,
  generadaPor: { select: { nombre: true, apellido: true } },
  lineas: {
    orderBy: { orden: "asc" },
    select: {
      drogaId: true,
      drogaNombre: true,
      cantidadTeorica: true,
      excesoAplicado: true,
      cantidadAPesar: true,
      esEnraseManual: true,
      orden: true,
      prescripcion: true,
      unidadMedida: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } },
      droga: { select: { unidadBase: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } } } },
    },
  },
} satisfies Prisma.FichaTecnicaSelect;

function fichaDeToma(ficha: Prisma.FichaTecnicaGetPayload<{ select: typeof SELECT_FICHA_TOMA }>): FichaDeItemToma {
  return {
    id: ficha.id,
    version: ficha.version,
    generadaEn: ficha.generadaEn,
    generadaPorNombre: `${ficha.generadaPor.apellido}, ${ficha.generadaPor.nombre}`,
    lineas: ficha.lineas.map((l) => ({
      drogaId: l.drogaId,
      drogaNombre: l.drogaNombre,
      cantidadTeorica: l.cantidadTeorica ? l.cantidadTeorica.toString() : null,
      excesoAplicado: l.excesoAplicado.toString(),
      cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
      unidadSimbolo: l.unidadMedida.simbolo,
      esEnraseManual: l.esEnraseManual,
      orden: l.orden,
      prescripcion: l.prescripcion,
      unidad: { factorABase: l.unidadMedida.factorABase.toString(), tipoMagnitud: l.unidadMedida.tipoMagnitud },
      unidadStock: { simbolo: l.droga.unidadBase.simbolo, factorABase: l.droga.unidadBase.factorABase.toString(), tipoMagnitud: l.droga.unidadBase.tipoMagnitud },
    })),
  };
}
