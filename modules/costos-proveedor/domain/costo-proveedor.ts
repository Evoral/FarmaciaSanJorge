/**
 * Pure rules for `costo_proveedor` (openspec/specs/costos-proveedor/spec.md, R1-R12, R26).
 * `costoUnitario` matches `partida.costo_unitario` (per droga's unidad base); cotizaciones multiply `costoUnitarioConIva`.
 */
import { z } from "zod";
import { Decimal, dec } from "@/shared/decimal";
import { convertirCantidad, mismaMagnitud, type UnidadDeConversion } from "@/shared/decimal/convertir-unidad";
import { DomainError } from "@/shared/errors";
import { decimalString, esFechaIso, positiveDecimalString, uuid } from "@/shared/validation";

/** R4: wider than `partida.costo_unitario` (6) because a price per kg in mg can be tiny. */
export const COSTO_DECIMALES = 10;

export type TipoMagnitudCosto = "MASA" | "VOLUMEN" | "UNIDADES";

const CODIGO_UNIDAD_PRECIO_POR_DEFECTO: Readonly<Record<TipoMagnitudCosto, string>> = {
  MASA: "KILOGRAMO",
  VOLUMEN: "LITRO",
  UNIDADES: "UNIDAD",
};

export function unidadPrecioPorDefecto(tipoMagnitud: TipoMagnitudCosto): string {
  return CODIGO_UNIDAD_PRECIO_POR_DEFECTO[tipoMagnitud];
}

export interface UnidadParaCosto extends UnidadDeConversion {
  id: string;
  codigo: string;
  fechaBaja: Date | null;
}

const MENSAJE_OTRA_MAGNITUD = "La unidad del precio debe ser de la misma magnitud que la unidad base de la droga (no hay conversión por densidad).";

export function calcularCostoUnidadBase(precioInformado: Decimal | string, unidadPrecio: UnidadDeConversion, unidadBase: UnidadDeConversion): string {
  if (!mismaMagnitud(unidadPrecio, unidadBase)) throw new DomainError(MENSAJE_OTRA_MAGNITUD);
  const factor = convertirCantidad("1", unidadPrecio, unidadBase);
  return dec(precioInformado).dividedBy(factor).toDecimalPlaces(COSTO_DECIMALES, Decimal.ROUND_HALF_UP).toFixed();
}

export const ALICUOTA_IVA_POR_DEFECTO = "21";

const PRECIO_CON_IVA_DECIMALES = 6;

export const alicuotaIvaSchema = z
  .string()
  .trim()
  .min(1, "Ingresá la alícuota de IVA.")
  .pipe(decimalString)
  .refine((value) => value.greaterThanOrEqualTo(0) && value.lessThanOrEqualTo(100), "La alícuota de IVA debe estar entre 0 y 100.")
  .transform((value) => value.toFixed());

export function parsearAlicuotaIva(valorRaw: string | null | undefined): string | null {
  if (valorRaw === null || valorRaw === undefined) return null;
  const resultado = alicuotaIvaSchema.safeParse(valorRaw);
  return resultado.success ? resultado.data : null;
}

export function aplicarIva(monto: Decimal | string, alicuotaIva: Decimal | string): Decimal {
  return dec(monto).times(dec(alicuotaIva).dividedBy(100).plus(1));
}

/** R7a: must match the DB CHECKs recomputing `precio_informado_con_iva` and `costo_unitario_con_iva`. */
export function calcularConIva(input: { precioInformado: Decimal | string; costoUnitario: Decimal | string; alicuotaIva: Decimal | string }): {
  precioInformadoConIva: string;
  costoUnitarioConIva: string;
} {
  return {
    precioInformadoConIva: aplicarIva(input.precioInformado, input.alicuotaIva).toDecimalPlaces(PRECIO_CON_IVA_DECIMALES, Decimal.ROUND_HALF_UP).toFixed(),
    costoUnitarioConIva: aplicarIva(input.costoUnitario, input.alicuotaIva).toDecimalPlaces(COSTO_DECIMALES, Decimal.ROUND_HALF_UP).toFixed(),
  };
}

export const precioInformadoSchema = z
  .string()
  .trim()
  .min(1, "Ingresá el precio.")
  // `positiveDecimalString` uses `interpretarNumero` (comma decimals; ambiguous "1.500" refused).
  .pipe(positiveDecimalString)
  .transform((value) => value.toFixed());

/** `jornadaActual` must come from the server (`fsj.jornada_actual`), never the client (R8). */
export function fechaPrecioSchema(jornadaActual: string) {
  return z
    .string()
    .trim()
    .refine(esFechaIso, "La fecha del precio debe ser una fecha válida (AAAA-MM-DD).")
    .refine((fecha) => fecha <= jornadaActual, "La fecha del precio no puede ser posterior a hoy.");
}

/** Empty -> `null` (DB CHECK rejects blank strings). */
const textoOpcional = z
  .string()
  .trim()
  .nullish()
  .transform((value) => (value ? value : null));

export function filaCostoSchema(jornadaActual: string) {
  return z.object({
    drogaId: uuid,
    precioInformado: precioInformadoSchema,
    unidadPrecioId: uuid,
    fechaPrecio: fechaPrecioSchema(jornadaActual),
    /** R7a: `null` means inherit the pair's vigente alícuota, or else the tenant's `alicuota_iva_porcentaje`. */
    alicuotaIva: z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : value), alicuotaIvaSchema.nullish()).transform((value) => value ?? null),
    descripcionProveedor: textoOpcional,
    motivo: textoOpcional,
  });
}

export type FilaCosto = z.output<ReturnType<typeof filaCostoSchema>>;

export type ProblemaFilaCosto = "UNIDAD_DE_BAJA" | "OTRA_MAGNITUD" | "COSTO_NULO";

export type ResultadoFilaCosto = { ok: true; costoUnitario: string } | { ok: false; problema: ProblemaFilaCosto; mensaje: string };

/** R5: refuses `costoUnitario` rounding to 0 with a user message instead of hitting the DB `costo_unitario > 0` CHECK. */
export function validarFilaCosto(input: { precioInformado: string; unidadPrecio: UnidadParaCosto; unidadBase: UnidadDeConversion }): ResultadoFilaCosto {
  const { precioInformado, unidadPrecio, unidadBase } = input;
  if (!mismaMagnitud(unidadPrecio, unidadBase)) return { ok: false, problema: "OTRA_MAGNITUD", mensaje: MENSAJE_OTRA_MAGNITUD };
  if (unidadPrecio.fechaBaja !== null) return { ok: false, problema: "UNIDAD_DE_BAJA", mensaje: "La unidad del precio está dada de baja." };
  const costoUnitario = calcularCostoUnidadBase(precioInformado, unidadPrecio, unidadBase);
  if (!dec(costoUnitario).greaterThan(0)) {
    return { ok: false, problema: "COSTO_NULO", mensaje: "El precio es demasiado bajo: convertido a la unidad base de la droga queda en cero." };
  }
  return { ok: true, costoUnitario };
}

export interface ClaveVersionadoCosto {
  precioInformado: Decimal | string;
  unidadPrecioId: string;
  fechaPrecio: string;
  alicuotaIva?: Decimal | string;
}

export interface CostoVigenteParaVersionar extends ClaveVersionadoCosto {
  id: string;
}

export type PlanVersionado =
  | { tipo: "INSERTAR" }
  | { tipo: "REEMPLAZAR"; cerrarId: string }
  | { tipo: "SIN_CAMBIOS" }
  | { tipo: "RECHAZAR"; motivo: "MAS_ANTIGUA" };

/** R9, R10: older date is refused even if price is equal; same price with a later date creates a new version (updates antigüedad). */
export function planVersionar(input: { vigente: CostoVigenteParaVersionar | null; nuevo: ClaveVersionadoCosto }): PlanVersionado {
  const { vigente, nuevo } = input;
  if (!vigente) return { tipo: "INSERTAR" };
  if (nuevo.fechaPrecio < vigente.fechaPrecio) return { tipo: "RECHAZAR", motivo: "MAS_ANTIGUA" };
  const igual =
    dec(nuevo.precioInformado).equals(dec(vigente.precioInformado)) &&
    nuevo.unidadPrecioId === vigente.unidadPrecioId &&
    nuevo.fechaPrecio === vigente.fechaPrecio &&
    dec(nuevo.alicuotaIva ?? 0).equals(dec(vigente.alicuotaIva ?? 0));
  if (igual) return { tipo: "SIN_CAMBIOS" };
  return { tipo: "REEMPLAZAR", cerrarId: vigente.id };
}

/** R18: returns ascending indices of ALL rows sharing a non-null droga so the user omits all but one. */
export function detectarDuplicados(filas: readonly { drogaId: string | null | undefined }[]): number[] {
  const porDroga = new Map<string, number[]>();
  filas.forEach((fila, indice) => {
    if (!fila.drogaId) return;
    const grupo = porDroga.get(fila.drogaId);
    if (grupo) grupo.push(indice);
    else porDroga.set(fila.drogaId, [indice]);
  });
  return [...porDroga.values()]
    .filter((grupo) => grupo.length > 1)
    .flat()
    .sort((a, b) => a - b);
}

export interface CandidatoCostoProveedor {
  fechaPrecio: string;
  vigenteDesde: Date;
  proveedorDeBaja: boolean;
}

/** R26: picks usable (non-baja proveedor) costo with latest `fechaPrecio`, then `vigenteDesde`; remaining ties keep first (callers pass deterministic order). */
export function elegirCostoProveedor<T extends CandidatoCostoProveedor>(candidatos: readonly T[]): T | null {
  let elegido: T | null = null;
  for (const candidato of candidatos) {
    if (candidato.proveedorDeBaja) continue;
    if (elegido === null || esMejorCandidato(candidato, elegido)) elegido = candidato;
  }
  return elegido;
}

function esMejorCandidato(candidato: CandidatoCostoProveedor, actual: CandidatoCostoProveedor): boolean {
  if (candidato.fechaPrecio !== actual.fechaPrecio) return candidato.fechaPrecio > actual.fechaPrecio;
  return candidato.vigenteDesde.getTime() > actual.vigenteDesde.getTime();
}
