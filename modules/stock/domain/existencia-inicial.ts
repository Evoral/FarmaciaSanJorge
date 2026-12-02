/**
 * Existencia inicial (openspec/specs/existencia-inicial/spec.md).
 * Window is computed in SQL (`fsj.relevamiento_inicial_abierto`) so app and DB cannot disagree.
 */
import { dec, Decimal } from "@/shared/decimal";
import { formatFechaIso } from "@/shared/format/fecha";
import { concentracionNoAdmitida, MENSAJE_CONCENTRACION_NO_ADMITIDA } from "./partida";

/** Same fallback as `fsj.relevamiento_inicial_fecha_limite`. */
export const DIAS_RELEVAMIENTO_INICIAL_DEFAULT = "30";

/** Onboarding door ceiling; same cap in `fsj.relevamiento_inicial_fecha_limite`. */
export const DIAS_RELEVAMIENTO_INICIAL_MAX = 90;

export const MENSAJE_RELEVAMIENTO_CERRADO =
  "El relevamiento inicial está cerrado: ya no se puede cargar existencia inicial. Una diferencia de stock se corrige con un ajuste por diferencia de arqueo.";

export const MENSAJE_RELEVAMIENTO_UI_REQUERIDO =
  "Para una droga que se dosifica en U.I. indicá Potencia (%) (ej. 100 para gramos) o U.I./g.";

export interface EstadoRelevamientoInicial {
  abierto: boolean;
  cerradoEn: Date | null;
  cerradoPor: string | null;
  fechaLimite: string | null;
}

export interface SaldoControlada {
  drogaId: string;
  drogaNombre: string;
  unidadSimbolo: string;
  saldoContralor: string | null;
  stockFisico: string;
}

export function diferenciasControladas(saldos: readonly SaldoControlada[]): SaldoControlada[] {
  return saldos.filter((s) => !dec(s.saldoContralor ?? "0").equals(dec(s.stockFisico)));
}

export interface FilaPlanillaInput {
  id: string;
  drogaId?: string | null;
  lote?: string | null;
  fechaVencimiento?: string | null;
  cantidad?: string | null;
  unidadMedidaId?: string | null;
  potenciaDeclarada?: string | null;
  actividadDeclarada?: string | null;
  costoUnitario?: string | null;
  proveedorId?: string | null;
  textoDroga?: string | null;
}

export interface DrogaContexto {
  id: string;
  nombre: string;
  clase: "DROGA" | "EXCIPIENTE" | "MATERIAL";
  unidadBaseId: string;
  seDosificaEnUi?: boolean;
  admiteConcentracion?: boolean;
}

export interface PartidaExistenteContexto {
  id: string;
  drogaId: string;
  lote: string;
  proveedorId: string | null;
  origen: "COMPRA" | "EXISTENCIA_INICIAL" | "ELABORACION_PROPIA";
  fechaVencimiento: string | null;
  potenciaDeclarada: string | null;
  actividadDeclarada?: string | null;
  costoUnitario: string | null;
}

export type TipoEstadoFila = "lista" | "incompleta" | "se_suma" | "en_conflicto";

export interface EstadoFilaResultado {
  tipo: TipoEstadoFila;
  campoFaltante?: string;
  diferencia?: string;
  motivo?: string;
}

export function campoFaltanteFila(
  fila: FilaPlanillaInput,
  droga?: DrogaContexto | null,
  factorABase?: Map<string, Decimal | null | undefined> | ((unidadMedidaId: string) => Decimal | null | undefined) | null,
): { campo: string; motivo: string } | null {
  if (!fila.drogaId || fila.drogaId.trim() === "") {
    return { campo: "droga", motivo: "Falta la droga" };
  }
  if (!fila.lote || fila.lote.trim() === "") {
    return { campo: "lote", motivo: "Falta el lote" };
  }
  if (!fila.cantidad || fila.cantidad.trim() === "") {
    return { campo: "cantidad", motivo: "Falta la cantidad" };
  }
  try {
    if (dec(fila.cantidad).lte(0)) {
      return { campo: "cantidad", motivo: "La cantidad debe ser mayor a 0" };
    }
  } catch {
    return { campo: "cantidad", motivo: "Cantidad inválida" };
  }
  if (!fila.unidadMedidaId || fila.unidadMedidaId.trim() === "") {
    return { campo: "unidad", motivo: "Falta la unidad de medida" };
  }
  if (factorABase) {
    const rawFactor = typeof factorABase === "function" ? factorABase(fila.unidadMedidaId) : factorABase.get(fila.unidadMedidaId);
    if (!rawFactor || dec(rawFactor).lte(0)) {
      return { campo: "unidad", motivo: "La unidad no tiene factor de conversión o es de otra magnitud" };
    }
  }
  if (droga && droga.clase === "DROGA" && (!fila.fechaVencimiento || fila.fechaVencimiento.trim() === "")) {
    return { campo: "vencimiento", motivo: "Falta la fecha de vencimiento" };
  }
  const tienePotencia = Boolean(fila.potenciaDeclarada && fila.potenciaDeclarada.trim() !== "");
  const tieneActividad = Boolean(fila.actividadDeclarada && fila.actividadDeclarada.trim() !== "");
  if (tienePotencia && tieneActividad) {
    return { campo: "actividadDeclarada", motivo: "No puede tener pureza (%) y actividad (U.I./g) al mismo tiempo" };
  }
  if (droga && !droga.seDosificaEnUi && tieneActividad) {
    return { campo: "actividadDeclarada", motivo: "Esta droga no se dosifica en U.I." };
  }
  if (droga && concentracionNoAdmitida(fila.potenciaDeclarada, droga.admiteConcentracion ?? false)) {
    return { campo: "potenciaDeclarada", motivo: MENSAJE_CONCENTRACION_NO_ADMITIDA };
  }
  if (droga && droga.seDosificaEnUi && !tienePotencia && !tieneActividad) {
    return { campo: "actividadDeclarada", motivo: MENSAJE_RELEVAMIENTO_UI_REQUERIDO };
  }

  return null;
}

export function esFilaCompleta(
  fila: FilaPlanillaInput,
  droga?: DrogaContexto | null,
  factorABase?: Map<string, Decimal | null | undefined> | ((unidadMedidaId: string) => Decimal | null | undefined) | null,
): boolean {
  return campoFaltanteFila(fila, droga, factorABase) === null;
}

export function claveGrupo(drogaId: string, lote: string, proveedorId: string | null | undefined): string {
  return `${drogaId}::${lote.trim()}::${proveedorId ?? ""}`;
}

export function conflictosGrupo(
  filas: readonly FilaPlanillaInput[],
  partidaExistente?: PartidaExistenteContexto | null,
): string[] {
  const conflictos: string[] = [];

  if (partidaExistente) {
    if (partidaExistente.origen !== "EXISTENCIA_INICIAL") {
      if (partidaExistente.origen === "COMPRA") {
        conflictos.push("Ese lote ya ingresó como compra");
      } else if (partidaExistente.origen === "ELABORACION_PROPIA") {
        conflictos.push("Ese lote ya existe como lote elaborado en la farmacia");
      } else {
        conflictos.push("Ese lote ya existe con otro origen en el stock");
      }
      return conflictos;
    }

    const vp = partidaExistente.fechaVencimiento?.trim() || null;

    for (const f of filas) {
      const vf = f.fechaVencimiento?.trim() || null;
      if (vf !== vp) {
        const descF = vf ? formatFechaIso(vf) : "no vence";
        const descP = vp ? formatFechaIso(vp) : "no vence";
        const msg = `La fecha de vencimiento (${descF}) difiere de la partida en stock (${descP})`;
        if (!conflictos.includes(msg)) conflictos.push(msg);
      }

      if (
        f.potenciaDeclarada &&
        f.potenciaDeclarada.trim() !== "" &&
        partidaExistente.potenciaDeclarada &&
        partidaExistente.potenciaDeclarada.trim() !== ""
      ) {
        if (!dec(f.potenciaDeclarada).equals(dec(partidaExistente.potenciaDeclarada))) {
          const msg = `La potencia declarada (${f.potenciaDeclarada}%) difiere de la partida en stock (${partidaExistente.potenciaDeclarada}%)`;
          if (!conflictos.includes(msg)) conflictos.push(msg);
        }
      }

      const fEsUi = Boolean(f.actividadDeclarada && f.actividadDeclarada.trim() !== "");
      const pEsUi = Boolean(partidaExistente.actividadDeclarada && partidaExistente.actividadDeclarada.trim() !== "");
      if (fEsUi !== pEsUi) {
        const msg = pEsUi
          ? "La partida en stock es en U.I. y la fila está cargada en gramos"
          : "La partida en stock es en gramos y la fila está cargada en U.I.";
        if (!conflictos.includes(msg)) conflictos.push(msg);
      } else if (fEsUi && pEsUi && !dec(f.actividadDeclarada!).equals(dec(partidaExistente.actividadDeclarada!))) {
        const msg = `La actividad (${f.actividadDeclarada} U.I./g) difiere de la partida en stock (${partidaExistente.actividadDeclarada} U.I./g)`;
        if (!conflictos.includes(msg)) conflictos.push(msg);
      }

      if (
        f.costoUnitario &&
        f.costoUnitario.trim() !== "" &&
        partidaExistente.costoUnitario &&
        partidaExistente.costoUnitario.trim() !== ""
      ) {
        if (!dec(f.costoUnitario).equals(dec(partidaExistente.costoUnitario))) {
          const msg = `El costo unitario ($${f.costoUnitario}) difiere de la partida en stock ($${partidaExistente.costoUnitario})`;
          if (!conflictos.includes(msg)) conflictos.push(msg);
        }
      }
    }
  }

  for (let i = 0; i < filas.length; i++) {
    for (let j = i + 1; j < filas.length; j++) {
      const f1 = filas[i]!;
      const f2 = filas[j]!;

      const v1 = f1.fechaVencimiento?.trim() || null;
      const v2 = f2.fechaVencimiento?.trim() || null;
      if (v1 !== v2) {
        const desc1 = v1 ? formatFechaIso(v1) : "no vence";
        const desc2 = v2 ? formatFechaIso(v2) : "no vence";
        const msg = `Diferente vencimiento en el mismo lote (${desc1} vs ${desc2})`;
        if (!conflictos.includes(msg)) conflictos.push(msg);
      }

      if (
        f1.potenciaDeclarada &&
        f1.potenciaDeclarada.trim() !== "" &&
        f2.potenciaDeclarada &&
        f2.potenciaDeclarada.trim() !== ""
      ) {
        if (!dec(f1.potenciaDeclarada).equals(dec(f2.potenciaDeclarada))) {
          const msg = `Diferente potencia declarada en el mismo lote (${f1.potenciaDeclarada}% vs ${f2.potenciaDeclarada}%)`;
          if (!conflictos.includes(msg)) conflictos.push(msg);
        }
      }

      const f1EsUi = Boolean(f1.actividadDeclarada && f1.actividadDeclarada.trim() !== "");
      const f2EsUi = Boolean(f2.actividadDeclarada && f2.actividadDeclarada.trim() !== "");
      if (f1EsUi !== f2EsUi) {
        const msg = "No se pueden mezclar filas en U.I. y en gramos para el mismo lote";
        if (!conflictos.includes(msg)) conflictos.push(msg);
      } else if (f1EsUi && f2EsUi && !dec(f1.actividadDeclarada!).equals(dec(f2.actividadDeclarada!))) {
        const msg = `Diferente actividad en el mismo lote (${f1.actividadDeclarada} vs ${f2.actividadDeclarada} U.I./g)`;
        if (!conflictos.includes(msg)) conflictos.push(msg);
      }

      if (
        f1.costoUnitario &&
        f1.costoUnitario.trim() !== "" &&
        f2.costoUnitario &&
        f2.costoUnitario.trim() !== ""
      ) {
        if (!dec(f1.costoUnitario).equals(dec(f2.costoUnitario))) {
          const msg = `Diferente costo unitario en el mismo lote ($${f1.costoUnitario} vs $${f2.costoUnitario})`;
          if (!conflictos.includes(msg)) conflictos.push(msg);
        }
      }
    }
  }

  return conflictos;
}

export function estadoFila(
  fila: FilaPlanillaInput,
  contexto: {
    droga?: DrogaContexto | null;
    filasDelGrupo?: readonly FilaPlanillaInput[];
    partidaExistente?: PartidaExistenteContexto | null;
    factorABase?: Map<string, Decimal | null | undefined> | ((unidadMedidaId: string) => Decimal | null | undefined) | null;
  },
): EstadoFilaResultado {
  const faltante = campoFaltanteFila(fila, contexto.droga, contexto.factorABase);
  if (faltante) {
    return {
      tipo: "incompleta",
      campoFaltante: faltante.campo,
      motivo: faltante.motivo,
    };
  }

  const filasGrupo = (contexto.filasDelGrupo && contexto.filasDelGrupo.length > 0)
    ? contexto.filasDelGrupo
    : [fila];

  const conflictos = conflictosGrupo(filasGrupo, contexto.partidaExistente);
  if (conflictos.length > 0) {
    return {
      tipo: "en_conflicto",
      diferencia: conflictos[0],
      motivo: conflictos.join("; "),
    };
  }

  const completeRowsInGroup = filasGrupo.filter((f) => esFilaCompleta(f, contexto.droga, contexto.factorABase));
  if (completeRowsInGroup.length > 1 || Boolean(contexto.partidaExistente)) {
    return {
      tipo: "se_suma",
      motivo: contexto.partidaExistente ? "Se suma a partida en stock" : "Se suma a otra fila",
    };
  }

  return {
    tipo: "lista",
    motivo: "Lista para pasar a stock",
  };
}

export type TipoDeltaCorreccion = "SUMA" | "RESTA" | null;

export interface DeltaCorreccionResultado {
  tipo: TipoDeltaCorreccion;
  cantidad: Decimal;
}

export function deltaCorreccion(
  cantidadInicialActual: string | Decimal,
  cantidadCorrecta: string | Decimal,
): DeltaCorreccionResultado {
  const actual = dec(cantidadInicialActual);
  const correcta = dec(cantidadCorrecta);

  if (correcta.greaterThan(actual)) {
    return {
      tipo: "SUMA",
      cantidad: correcta.minus(actual),
    };
  }

  if (correcta.lessThan(actual)) {
    return {
      tipo: "RESTA",
      cantidad: actual.minus(correcta),
    };
  }

  return {
    tipo: null,
    cantidad: new Decimal(0),
  };
}

export interface PartidaUsoContexto {
  fechaApertura: Date | string | null;
  tieneMovimientosNoIniciales: boolean;
  tieneReservasActivas: boolean;
  tieneReanalisis: boolean;
}

export function esPartidaNoUsada(contexto: PartidaUsoContexto): boolean {
  if (contexto.fechaApertura !== null && contexto.fechaApertura !== undefined) return false;
  if (contexto.tieneMovimientosNoIniciales) return false;
  if (contexto.tieneReservasActivas) return false;
  if (contexto.tieneReanalisis) return false;
  return true;
}

export interface FilaParaAgruparStock {
  drogaId: string | null;
  lote: string | null;
  proveedorId: string | null;
  fechaVencimiento: string | null;
  drogaNombre: string | null;
  proveedorRazonSocial: string | null;
  unidadBaseSimbolo: string | null;
  unidadSimbolo: string | null;
  costoUnitario: string | null;
  cantidadBase: string | null;
  cantidad: string | null;
}

export interface GrupoPreviewStock<T extends FilaParaAgruparStock> {
  clave: string;
  drogaNombre: string;
  lote: string;
  proveedorRazonSocial: string | null;
  fechaVencimiento: string | null;
  unidadBaseSimbolo: string;
  cantidadTotalBase: string;
  sinCosto: boolean;
  esVencida: boolean;
  filas: T[];
}

export function agruparFilasParaStock<T extends FilaParaAgruparStock>(
  filas: readonly T[],
  jornadaActual: string,
): GrupoPreviewStock<T>[] {
  const map = new Map<string, GrupoPreviewStock<T>>();

  for (const f of filas) {
    if (!f.drogaId || !f.lote) continue;
    const clave = claveGrupo(f.drogaId, f.lote, f.proveedorId);
    let g = map.get(clave);
    if (!g) {
      const esVencida = Boolean(
        f.fechaVencimiento && f.fechaVencimiento.trim() < jornadaActual,
      );
      g = {
        clave,
        drogaNombre: f.drogaNombre ?? "Droga",
        lote: f.lote.trim(),
        proveedorRazonSocial: f.proveedorRazonSocial,
        fechaVencimiento: f.fechaVencimiento,
        unidadBaseSimbolo: f.unidadBaseSimbolo ?? f.unidadSimbolo ?? "",
        cantidadTotalBase: "0",
        sinCosto: !f.costoUnitario || f.costoUnitario.trim() === "",
        esVencida,
        filas: [],
      };
      map.set(clave, g);
    }
    g.filas.push(f);
    try {
      const cantToAdd = f.cantidadBase ?? f.cantidad;
      if (cantToAdd) {
        g.cantidadTotalBase = dec(g.cantidadTotalBase).plus(dec(cantToAdd)).toString();
      }
    } catch {}
    if (f.costoUnitario && f.costoUnitario.trim() !== "") {
      g.sinCosto = false;
    }
  }
  return Array.from(map.values());
}

