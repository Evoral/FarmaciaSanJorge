/**
 * Display-only automatic plan for the confirmation/reserva form (openspec/specs/reserva-stock-preparacion/spec.md R1);
 * the server always recomputes splits under its locks. Stock reserved by other preparaciones INICIADA is excluded.
 */
import type { Prisma } from "@/generated/prisma/client";
import { dec } from "@/shared/decimal";
import { convertirCantidad, mismaMagnitud } from "@/shared/decimal/convertir-unidad";
import { estaVencida } from "@/modules/stock/domain/reparto";
import { requiereMotivoAperturaAdicional } from "../domain/apertura-adicional";
import { partidasCompatiblesConLinea, repartirLinea } from "../domain/reparto-linea";
import { bajoLaBalanza, precisionDeLinea, unidadDePesada } from "../domain/pesada-real";
import type { UnidadFormato } from "@/shared/format/cantidad";
import { diasAlertaVencimientoEnTx } from "@/modules/stock/application/dias-alerta-vencimiento";
import { listDtParaCoFirmaEnTx } from "@/modules/stock/application/list-dt-para-co-firma";
import { jornadaActualTenant, getMesesVencimientoPreparado } from "../infrastructure/preparacion-repository";
import {
  getLineasParaPreparacion,
  getParametrosPesadaReal,
  listPartidasElegiblesDroga,
  listUnidadesFormato,
  existeCierreParaJornada,
} from "../infrastructure/confirmacion-repository";
import type { InsumoBorradorFila } from "../infrastructure/borrador-repository";
import type { LineaParaPantalla, PartidaElegible } from "../infrastructure/confirmacion-repository";
import type { ExcipienteParaToma, InsumoParaToma } from "../infrastructure/insumos-repository";

export interface LineaPantalla extends LineaParaPantalla {
  partidasElegibles: PartidaElegible[];
  propuesta: { partidaId: string; cantidad: string }[] | null;
  stockInsuficiente: boolean;
  /** In active terms, in the línea's unit. */
  faltante: string | null;
  requiereMotivo: boolean;
  /** True when the dose is below one balance division (openspec/changes/lotes-elaborados P13). */
  bajoLaBalanza: boolean;
  /** True for a `se_dosifica_en_ui` droga with no compatible lot for the línea's magnitude (requires manual physical quantity). */
  sinEquivalencia?: boolean;
  reserva?: EntradaReservada | null;
}

export interface EntradaReservada {
  cantidadManual: string | null;
  equivalenciaManual?: boolean;
  motivoAperturaAdicional: string | null;
  partidaIds: string[];
  cantidadReal: string | null;
}

export interface DatosConfirmacion {
  fichaTecnicaId: string;
  jornadaActual: string;
  jornadaCerrada: boolean;
  diasAlertaVencimiento: number;
  mesesVencimientoPreparado: number;
  lineas: LineaPantalla[];
  unidades: UnidadFormato[];
  pesada: { precisionBalanza: string; toleranciaPorcentaje: string };
  dts: { id: string; label: string }[];
  excipiente?: {
    opciones: ExcipienteParaToma[];
    borrador: { drogaId: string | null; cantidad: string | null; porUnidad: boolean } | null;
    unidades: { cantidad: string; dosis: string; singular: string; plural: string } | null;
  };
  insumos?: {
    opciones: InsumoParaToma[];
    borrador: InsumoBorradorFila[];
    capsulas: string | null;
  };
  puedeElaborarLote?: boolean;
}

export async function construirDatosConfirmacion(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fichaTecnicaId: string,
  preparacionPropiaId: string | null = null,
): Promise<DatosConfirmacion> {
  const jornada = await jornadaActualTenant(tx, tenantId);
  const lineasDb = await getLineasParaPreparacion(tx, tenantId, fichaTecnicaId);
  const pesada = await getParametrosPesadaReal(tx, tenantId);

  const lineas: LineaPantalla[] = [];
  for (const linea of lineasDb) {
    const partidasElegibles = (await listPartidasElegiblesDroga(tx, tenantId, linea.drogaId, preparacionPropiaId)).filter(
      (p) => !estaVencida(p.fechaVencimiento, jornada),
    );
    const esActividad = linea.unidad.tipoMagnitud === "ACTIVIDAD";
    const dosisBajoLaBalanza =
      !linea.esEnraseManual &&
      !esActividad &&
      linea.cantidadAPesar !== null &&
      bajoLaBalanza(linea.cantidadAPesar, precisionDeLinea(unidadDePesada(linea.unidad, linea.unidadStock), pesada.precisionBalanza));
    const sinPlan = {
      ...linea,
      partidasElegibles,
      propuesta: null,
      stockInsuficiente: false,
      faltante: null,
      requiereMotivo: false,
      bajoLaBalanza: dosisBajoLaBalanza,
      sinEquivalencia: false,
    };

    // Units that cannot be converted into the droga's unidad base (excluding ACTIVIDAD, which splits via U.I./g) get no plan.
    if (linea.esEnraseManual || !linea.cantidadAPesar || (!esActividad && !mismaMagnitud(linea.unidad, linea.unidadStock))) {
      lineas.push(sinPlan);
      continue;
    }

    const partidasCompatibles = partidasCompatiblesConLinea(partidasElegibles, linea.unidad.tipoMagnitud);
    if (linea.seDosificaEnUi && partidasCompatibles.length === 0) {
      lineas.push({ ...sinPlan, sinEquivalencia: true });
      continue;
    }

    const requerida = esActividad ? dec(linea.cantidadAPesar) : convertirCantidad(dec(linea.cantidadAPesar), linea.unidad, linea.unidadStock);
    const resultado = repartirLinea(partidasCompatibles, requerida, jornada, false, linea.unidadStock);

    if (resultado.ok) {
      const usadas = new Set(resultado.partes.map((p) => p.partidaId));
      lineas.push({
        ...sinPlan,
        propuesta: resultado.partes.map((p) => ({ partidaId: p.partidaId, cantidad: p.cantidad.toString() })),
        requiereMotivo: requiereMotivoAperturaAdicional(
          partidasCompatibles.map((p) => ({ ...p, elegida: usadas.has(p.id) })),
          requerida,
          jornada,
          linea.unidadStock,
        ),
      });
    } else {
      const faltante = esActividad ? resultado.faltante : convertirCantidad(resultado.faltante, linea.unidadStock, linea.unidad);
      lineas.push({ ...sinPlan, stockInsuficiente: true, faltante: faltante.toFixed() });
    }
  }

  return {
    fichaTecnicaId,
    jornadaActual: jornada,
    jornadaCerrada: await existeCierreParaJornada(tx, tenantId, jornada),
    diasAlertaVencimiento: await diasAlertaVencimientoEnTx(tx, tenantId),
    mesesVencimientoPreparado: await getMesesVencimientoPreparado(tx, tenantId),
    lineas,
    unidades: await listUnidadesFormato(tx),
    pesada,
    dts: (await listDtParaCoFirmaEnTx(tx, tenantId)).map((dt) => ({ id: dt.usuarioId, label: `${dt.nombre} ${dt.apellido}` })),
  };
}
