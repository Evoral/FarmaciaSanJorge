/** Presentation rules for "Costos de proveedores" (openspec/specs/costos-proveedor/spec.md, "Interface"). */
import { formatearCostoUnitario } from "@/shared/format/monto";

const MS_POR_DIA = 86_400_000;

export function etiquetaPrecio(precioInformado: string, unidadSimbolo: string): string {
  return `$ ${formatearCostoUnitario(precioInformado)} / ${unidadSimbolo}`;
}

function diaEnMs(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day);
}

export function antiguedadDias(fechaPrecio: string, jornadaActual: string): number {
  return Math.max(0, Math.round((diaEnMs(jornadaActual) - diaEnMs(fechaPrecio)) / MS_POR_DIA));
}

/** R39: same calendar day one year before `jornadaActual` (29 Feb falls back to 28 Feb). */
export function fechaLimiteDesactualizado(jornadaActual: string): string {
  const [year, month, day] = jornadaActual.split("-").map(Number) as [number, number, number];
  const ultimoDiaDelMes = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year - 1}-${pad(month)}-${pad(Math.min(day, ultimoDiaDelMes))}`;
}

export function precioDesactualizado(fechaPrecio: string, jornadaActual: string): boolean {
  return fechaPrecio <= fechaLimiteDesactualizado(jornadaActual);
}

export function etiquetaAntiguedad(dias: number): string {
  if (dias <= 0) return "hoy";
  if (dias === 1) return "hace 1 día";
  if (dias < 60) return `hace ${dias} días`;
  if (dias < 730) return `hace ${Math.floor(dias / 30)} meses`;
  return `hace ${Math.floor(dias / 365)} años`;
}

export type EstadoVersionCosto = "VIGENTE" | "REEMPLAZADO" | "BAJA";

export const ESTADO_VERSION_LABELS: Readonly<Record<EstadoVersionCosto, string>> = {
  VIGENTE: "Vigente",
  REEMPLAZADO: "Reemplazado",
  BAJA: "Dado de baja",
};

/** R2, R11: a closed version is `REEMPLAZADO` when another version starts at its exact `vigenteHasta`, else `BAJA`. */
export function clasificarVersiones(versiones: readonly { id: string; vigenteDesde: Date; vigenteHasta: Date | null }[]): Map<string, EstadoVersionCosto> {
  const inicios = new Set(versiones.map((version) => version.vigenteDesde.getTime()));
  return new Map(
    versiones.map((version) => {
      const estado: EstadoVersionCosto = version.vigenteHasta === null ? "VIGENTE" : inicios.has(version.vigenteHasta.getTime()) ? "REEMPLAZADO" : "BAJA";
      return [version.id, estado];
    }),
  );
}
