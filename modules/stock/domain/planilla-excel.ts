import type { CeldaCruda } from "@/shared/xlsx/libro-hojas";
import { normalizarTexto } from "@/modules/drogas/domain/normalizar";

export interface ColumnasPlanillaExcel {
  colDroga: number;
  colLote: number;
  colVencimiento: number;
  colCantidad: number;
  colUnidad: number;
  colPotencia: number;
  colActividad: number;
  colCosto: number;
  colProveedor: number;
}

export function detectarColumnas(encabezados: readonly CeldaCruda[]): ColumnasPlanillaExcel {
  let colDroga = -1;
  let colLote = -1;
  let colVencimiento = -1;
  let colCantidad = -1;
  let colUnidad = -1;
  let colPotencia = -1;
  let colActividad = -1;
  let colCosto = -1;
  let colProveedor = -1;

  for (let c = 0; c < encabezados.length; c++) {
    const valor = encabezados[c];
    if (!valor || typeof valor !== "string") continue;
    const norm = normalizarTexto(valor);
    if (norm === "droga" || norm === "droga / insumo" || norm === "insumo") {
      colDroga = c;
    } else if (norm === "lote") {
      colLote = c;
    } else if (
      norm === "vencimiento" ||
      norm === "fecha vencimiento" ||
      norm === "fecha de vencimiento"
    ) {
      colVencimiento = c;
    } else if (norm === "cantidad") {
      colCantidad = c;
    } else if (norm === "unidad" || norm === "unidad de medida") {
      colUnidad = c;
    } else if (
      norm === "potencia" ||
      norm === "potencia declarada" ||
      norm === "pureza" ||
      norm === "pureza (%)"
    ) {
      colPotencia = c;
    } else if (
      norm === "u.i./g" ||
      norm === "ui/g" ||
      norm === "actividad" ||
      norm === "actividad (u.i./g)" ||
      norm === "actividad declarada"
    ) {
      colActividad = c;
    } else if (norm === "costo" || norm === "costo unitario" || norm === "precio") {
      colCosto = c;
    } else if (norm === "proveedor" || norm === "razon social") {
      colProveedor = c;
    }
  }

  return {
    colDroga,
    colLote,
    colVencimiento,
    colCantidad,
    colUnidad,
    colPotencia,
    colActividad,
    colCosto,
    colProveedor,
  };
}

export function parsearFechaExcel(celda: unknown): { ok: true; fechaIso: string; date: Date } | { ok: false } {
  if (celda instanceof Date) {
    if (isNaN(celda.getTime())) return { ok: false };
    const y = celda.getUTCFullYear();
    const m = celda.getUTCMonth() + 1;
    const d = celda.getUTCDate();
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return { ok: true, fechaIso: iso, date: new Date(iso) };
  }
  if (typeof celda === "string" || typeof celda === "number") {
    const texto = String(celda).trim();
    if (!texto) return { ok: false };

    // mm/aaaa (lots expire by month): the day is filled in by the caller (end of month).
    const matchMy = /^(\d{1,2})[/.-](\d{4})$/.exec(texto);
    if (matchMy) {
      const m = parseInt(matchMy[1]!, 10);
      const y = parseInt(matchMy[2]!, 10);
      if (m < 1 || m > 12 || y < 1900 || y > 2100) return { ok: false };
      const iso = `${y}-${String(m).padStart(2, "0")}-01`;
      return { ok: true, fechaIso: iso, date: new Date(iso) };
    }

    const matchDmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(texto);
    if (matchDmy) {
      const d = parseInt(matchDmy[1]!, 10);
      const m = parseInt(matchDmy[2]!, 10);
      const y = parseInt(matchDmy[3]!, 10);
      if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return { ok: false };
      const testDate = new Date(Date.UTC(y, m - 1, d));
      if (testDate.getUTCDate() !== d || testDate.getUTCMonth() !== m - 1 || testDate.getUTCFullYear() !== y) {
        return { ok: false };
      }
      const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      return { ok: true, fechaIso: iso, date: new Date(iso) };
    }

    const matchIso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    if (matchIso) {
      const y = parseInt(matchIso[1]!, 10);
      const m = parseInt(matchIso[2]!, 10);
      const d = parseInt(matchIso[3]!, 10);
      if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return { ok: false };
      const testDate = new Date(Date.UTC(y, m - 1, d));
      if (testDate.getUTCDate() !== d || testDate.getUTCMonth() !== m - 1 || testDate.getUTCFullYear() !== y) {
        return { ok: false };
      }
      const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      return { ok: true, fechaIso: iso, date: new Date(iso) };
    }
  }
  return { ok: false };
}

export function esFilaVacia(fila: readonly CeldaCruda[]): boolean {
  return fila.every((celda) => {
    if (celda === null || celda === undefined) return true;
    if (typeof celda === "string" && celda.trim() === "") return true;
    return false;
  });
}
