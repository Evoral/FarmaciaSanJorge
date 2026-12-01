import { esFormaCapsular } from "../../domain/receta";
import type { FormaFarmaceutica, ModoExpresion } from "../../domain/receta";
import type { VistaPreviaImportacion } from "../../domain/importacion-receta";
import type { UnidadOpcion } from "../../infrastructure/formulario-queries";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";

export interface ComponenteState {
  id?: string;
  drogaId: string;
  drogaNombre: string;
  drogaAliasId?: string | null;
  sinonimo?: string | null;
  cantidad: string;
  unidadMedidaId: string;
  modoExpresion: ModoExpresion;
  /** CONCENTRACION only: denominator unit (e.g. mL in "5 mg/mL"); "" = %. */
  unidadReferenciaId?: string;
  unidadBaseId?: string;
  seDosificaEnUi?: boolean;
  drogaTexto?: string;
  sinMatch?: boolean;
  recordar?: boolean;
}

export interface ItemState {
  id?: string;
  descripcion: string;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: string;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string;
  unidadTotalId: string;
  observaciones: string;
  posologia: string;
  duracionTratamientoDias: string;
  componentes: ComponenteState[];
  /** UI only: prevents duration auto-fill from overwriting user-entered cantidad. */
  cantidadUnidadesEditada?: boolean;
}

export const UNIDAD_POR_FORMA: Partial<Record<FormaFarmaceutica, string>> = {
  CAPSULA: "cápsulas",
  COMPRIMIDO: "comprimidos",
  OVULO: "óvulos",
  SUPOSITORIO: "supositorios",
};

export function nuevoComponente(defaultUnidadMedidaId = ""): ComponenteState {
  return { drogaId: "", drogaNombre: "", cantidad: "", unidadMedidaId: defaultUnidadMedidaId, modoExpresion: "POR_DOSIS" };
}

export function nuevoItem(defaultUnidadMedidaId = ""): ItemState {
  return {
    descripcion: "",
    formaFarmaceutica: "CAPSULA",
    cantidadUnidades: "1",
    fraccionDosisPorUnidad: "1",
    cantidadTotal: "",
    unidadTotalId: "",
    observaciones: "",
    posologia: "",
    duracionTratamientoDias: "",
    componentes: [nuevoComponente(defaultUnidadMedidaId)],
  };
}

export const FRACCIONES_DOSIS = [
  { valor: "1", etiqueta: "Dosis entera" },
  { valor: "0.5", etiqueta: "Media dosis (1/2)" },
  { valor: "0.333333", etiqueta: "Un tercio de dosis (1/3)" },
  { valor: "0.25", etiqueta: "Un cuarto de dosis (1/4)" },
] as const;

/** Matches stored fraction strings (e.g. "0.50") to option values. */
export function opcionFraccion(valor: string): string {
  return FRACCIONES_DOSIS.find((f) => Number(f.valor) === Number(valor))?.valor ?? valor;
}

/** Semisolid and powder formas are prepared by mass; other non-capsular formas by volume. */
export const FORMAS_EN_GRAMOS: ReadonlySet<FormaFarmaceutica> = new Set(["CREMA", "GEL", "UNGUENTO", "POLVO"]);

export interface UnidadesTotalPorDefecto {
  gramoId: string;
  mililitroId: string;
}

export function unidadTotalPorDefecto(forma: FormaFarmaceutica, defaults: UnidadesTotalPorDefecto): string {
  if (esFormaCapsular(forma)) return "";
  return FORMAS_EN_GRAMOS.has(forma) ? defaults.gramoId : defaults.mililitroId;
}

/** Clears forma-specific fields when switching; preserves user-chosen total unit. */
export function cambioDeForma(item: ItemState, formaFarmaceutica: FormaFarmaceutica, defaults: UnidadesTotalPorDefecto): Partial<ItemState> {
  if (esFormaCapsular(formaFarmaceutica)) return { formaFarmaceutica, cantidadTotal: "", unidadTotalId: "" };
  const elegidaPorUsuario = item.unidadTotalId !== "" && item.unidadTotalId !== unidadTotalPorDefecto(item.formaFarmaceutica, defaults);
  return {
    formaFarmaceutica,
    fraccionDosisPorUnidad: "1",
    unidadTotalId: elegidaPorUsuario ? item.unidadTotalId : unidadTotalPorDefecto(formaFarmaceutica, defaults),
  };
}

export function itemParaEnvio(it: ItemState) {
  return {
    id: it.id,
    descripcion: it.descripcion.trim().length > 0 ? it.descripcion.trim() : null,
    formaFarmaceutica: it.formaFarmaceutica,
    cantidadUnidades: Number.parseInt(it.cantidadUnidades, 10),
    fraccionDosisPorUnidad: it.fraccionDosisPorUnidad.trim() || "1",
    cantidadTotal: it.cantidadTotal.trim().length > 0 ? it.cantidadTotal.trim() : null,
    unidadTotalId: it.unidadTotalId.trim().length > 0 ? it.unidadTotalId.trim() : null,
    observaciones: it.observaciones.trim().length > 0 ? it.observaciones.trim() : null,
    posologia: it.posologia.trim().length > 0 ? it.posologia.trim() : null,
    duracionTratamientoDias: it.duracionTratamientoDias.trim().length > 0 ? Number(it.duracionTratamientoDias.trim()) : null,
    componentes: it.componentes.map((c) => ({
      drogaId: c.drogaId,
      drogaAliasId: c.drogaAliasId ?? null,
      cantidad: c.cantidad.trim().length > 0 ? c.cantidad.trim() : null,
      unidadMedidaId: c.unidadMedidaId,
      modoExpresion: c.modoExpresion,
      unidadReferenciaId: c.modoExpresion === "CONCENTRACION" && c.unidadReferenciaId ? c.unidadReferenciaId : null,
    })),
  };
}

export type ItemRecetaBorrador = ReturnType<typeof itemParaEnvio>;

/** Normalizes es-AR decimals before client `validarItemsReceta` (which uses `new Decimal` and rejects commas). */
export function itemsConNumerosCanonicos(items: ItemRecetaBorrador[]): ItemRecetaBorrador[] {
  const leer = (texto: string | null, donde: string): string | null => {
    if (texto === null) return null;
    const numero = interpretarNumero(texto);
    if (!numero.ok) throw new Error(`${donde}: ${numero.mensaje}`);
    return numero.valor;
  };
  return items.map((it, i) => ({
    ...it,
    cantidadTotal: leer(it.cantidadTotal, `Ítem ${i + 1}, cantidad total`),
    componentes: it.componentes.map((c, j) => ({ ...c, cantidad: leer(c.cantidad, `Ítem ${i + 1}, componente ${j + 1}`) })),
  }));
}

export interface BorradorReceta {
  items: ItemRecetaBorrador[];
  sinGuardar: boolean;
  itemsModificados: string[];
}

export function compararBorrador(itemsJson: string, guardadosJson: string): BorradorReceta {
  const items = JSON.parse(itemsJson) as ItemRecetaBorrador[];
  const guardados = JSON.parse(guardadosJson) as ItemRecetaBorrador[];
  const borradorPorId = new Map(items.flatMap((item) => (item.id ? [[item.id, JSON.stringify(item)] as const] : [])));
  return {
    items,
    sinGuardar: itemsJson !== guardadosJson,
    itemsModificados: guardados.flatMap((guardado) => (guardado.id && borradorPorId.get(guardado.id) !== JSON.stringify(guardado) ? [guardado.id] : [])),
  };
}

export function fechaVisible(iso: string): string {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : "";
}

export function magnitudDe(unidadId: string, unidades: readonly UnidadOpcion[]): string | undefined {
  return unidades.find((u) => u.id === unidadId)?.tipoMagnitud;
}

/** Defaults concentration "por" unit to the total's unit (V11 requires same magnitude), else mL. */
export function referenciaPorDefecto(unidadTotalId: string, unidades: readonly UnidadOpcion[], mililitroId: string): string {
  const magnitud = magnitudDe(unidadTotalId, unidades);
  return magnitud === "MASA" || magnitud === "VOLUMEN" ? unidadTotalId : mililitroId;
}

export function referenciasSegunTotal(componentes: ComponenteState[], unidadTotalId: string, unidades: readonly UnidadOpcion[]): ComponenteState[] {
  const magnitud = magnitudDe(unidadTotalId, unidades);
  if (magnitud !== "MASA" && magnitud !== "VOLUMEN") return componentes;
  return componentes.map((c) =>
    c.modoExpresion === "CONCENTRACION" && c.unidadReferenciaId && magnitudDe(c.unidadReferenciaId, unidades) !== magnitud ? { ...c, unidadReferenciaId: unidadTotalId } : c,
  );
}

/** UI sentinel for "% del total" (not a unit id, never submitted). */
export const PORCENTAJE = "%";

/** `%` concentrations use the droga's base unit, not a user-chosen unit. */
export function esPorcentaje(c: Pick<ComponenteState, "modoExpresion" | "unidadReferenciaId">): boolean {
  return c.modoExpresion === "CONCENTRACION" && !c.unidadReferenciaId;
}

export function unidadDePorcentaje(c: ComponenteState): Partial<ComponenteState> {
  return esPorcentaje(c) && c.unidadBaseId ? { unidadMedidaId: c.unidadBaseId } : {};
}

export function itemsDesdeVistaPrevia(vista: VistaPreviaImportacion, defaults: UnidadesTotalPorDefecto): ItemState[] {
  return vista.borrador.items.map((item, itemIdx) => ({
    descripcion: "",
    formaFarmaceutica: item.formaFarmaceutica ?? "COMPRIMIDO",
    cantidadUnidades: item.cantidadUnidades !== null ? String(item.cantidadUnidades) : "",
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
    cantidadTotal: "",
    unidadTotalId: unidadTotalPorDefecto(item.formaFarmaceutica ?? "COMPRIMIDO", defaults),
    observaciones: "",
    posologia: item.posologia ?? "",
    duracionTratamientoDias: item.duracionTratamientoDias !== null ? String(item.duracionTratamientoDias) : "",
    componentes: item.componentes.map((c, compIdx) => {
      const match = vista.componentes[itemIdx]?.[compIdx];
      return {
        drogaId: match?.drogaId ?? "",
        drogaNombre: match?.drogaNombre ?? "",
        drogaAliasId: match?.drogaAliasId ?? null,
        sinonimo: match?.sinonimo ?? null,
        cantidad: c.cantidad,
        unidadMedidaId: match?.unidadMedidaId ?? "",
        modoExpresion: c.modoExpresion,
        seDosificaEnUi: match?.seDosificaEnUi ?? false,
        drogaTexto: c.drogaTexto,
        sinMatch: !match?.drogaId,
        recordar: false,
      };
    }),
  }));
}

/** Maps `null` to `undefined` because JSON.stringify drops `undefined` for optional schema fields. */
export function opcional(valor: string | null | undefined): string | undefined {
  return valor ?? undefined;
}
