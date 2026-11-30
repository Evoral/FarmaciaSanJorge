/**
 * DILUCION rounds potencia down to avoid under-dosing; DB triggers re-check
 * the elaboration at commit.
 */
import { Decimal, dec } from "@/shared/decimal";
import { formatNumero } from "@/shared/format/cantidad";
import { DomainError } from "@/shared/errors";
import { estaVencida } from "./reparto";

/** Rounded down so DB tolerance (10^-4) holds up to 10,000 units produced. */
export const DECIMALES_POTENCIA = 6;

const CIEN = dec(100);

export type TipoElaboracion = "DILUCION" | "FORMULA";

export const MENSAJE_CONTRALOR_ELABORACION =
  "El contralor está activo y esta elaboración incluye una droga controlada: los asientos del contralor para elaborar lotes todavía no están definidos.";

export interface ConsumoElaboracion {
  partidaId: string;
  lote: string;
  drogaId: string;
  drogaNombre: string;
  cantidad: Decimal | string;
  cantidadDisponible: Decimal | string;
  costoUnitario: Decimal | string;
  potenciaDeclarada: Decimal | string | null;
  actividadDeclarada?: Decimal | string | null;
  fechaVencimiento: string | null;
  drogaClase: string;
}

export interface ElaboracionInput {
  tipo: TipoElaboracion;
  drogaProducidaId: string;
  /** A droga of clase DROGA must expire (trg_partida_validar_vencimiento). */
  drogaProducidaRequiereVencimiento: boolean;
  cantidadProducida: Decimal | string;
  consumos: readonly ConsumoElaboracion[];
  jornada: string;
}

export interface LoteElaborado {
  potenciaDeclarada: Decimal | null;
  actividadDeclarada: Decimal | null;
  costoUnitario: Decimal;
  fechaVencimiento: string | null;
}

function potenciaOCien(potencia: Decimal | string | null): Decimal {
  return potencia === null ? CIEN : dec(potencia);
}

export function activoConsumido(consumos: readonly ConsumoElaboracion[], drogaId: string): Decimal {
  return consumos
    .filter((c) => c.drogaId === drogaId)
    .reduce((total, c) => total.plus(dec(c.cantidad).times(potenciaOCien(c.potenciaDeclarada)).dividedBy(CIEN)), dec(0));
}

/** Constant while `fsj.parametro` only holds numeric values. */
export const SIGLA_LOTE_ELABORADO = "FSJ";

const PREFIJO_POR_TIPO: Record<TipoElaboracion, string> = { DILUCION: "DIL", FORMULA: "ELA" };

export function prefijoLoteElaborado(tipo: TipoElaboracion): string {
  return `${SIGLA_LOTE_ELABORADO}-${PREFIJO_POR_TIPO[tipo]}-`;
}

export function codigoLoteElaborado(tipo: TipoElaboracion, yaUsados: number): string {
  return `${prefijoLoteElaborado(tipo)}${String(yaUsados + 1).padStart(4, "0")}`;
}

export const NOMBRE_LOTE_MAX = 120;

export function actividadConsumida(consumos: readonly ConsumoElaboracion[], drogaId: string): Decimal {
  return consumos
    .filter((c) => c.drogaId === drogaId && c.actividadDeclarada != null)
    .reduce((total, c) => total.plus(dec(c.cantidad).times(dec(c.actividadDeclarada!))), dec(0));
}

export function actividadDeDilucion(consumos: readonly ConsumoElaboracion[], drogaId: string, cantidadProducida: Decimal | string): Decimal {
  return actividadConsumida(consumos, drogaId).dividedBy(dec(cantidadProducida)).toDecimalPlaces(DECIMALES_POTENCIA, Decimal.ROUND_DOWN);
}

export function nombreSugeridoLote(
  drogaNombre: string,
  potenciaDilucion: Decimal | null,
  actividadDilucion: Decimal | null = null,
): string {
  if (actividadDilucion !== null && actividadDilucion.greaterThan(0)) {
    return `${drogaNombre} ${formatNumero(actividadDilucion.toSignificantDigits(3))} U.I./g`;
  }
  if (potenciaDilucion === null || !potenciaDilucion.greaterThan(0)) return drogaNombre;
  const proporcion = dec(100).dividedBy(potenciaDilucion);
  const entera = proporcion.toDecimalPlaces(0);
  if (entera.greaterThan(1) && proporcion.minus(entera).abs().lessThanOrEqualTo(entera.times("0.005"))) return `${drogaNombre} 1:${entera.toFixed()}`;
  return `${drogaNombre} ${formatNumero(potenciaDilucion.toSignificantDigits(3))} %`;
}

export function potenciaDeDilucion(consumos: readonly ConsumoElaboracion[], drogaId: string, cantidadProducida: Decimal | string): Decimal {
  return activoConsumido(consumos, drogaId).dividedBy(dec(cantidadProducida)).times(CIEN).toDecimalPlaces(DECIMALES_POTENCIA, Decimal.ROUND_DOWN);
}

/** Form displays and accepts all masses in mg (ficha técnica convention); command receives each droga's unidad base. */
const MG_POR_SIMBOLO: Readonly<Record<string, string>> = { mcg: "0.001", mg: "1", g: "1000", kg: "1000000" };

export function simboloEnFormulario(simbolo: string): string {
  return MG_POR_SIMBOLO[simbolo] === undefined ? simbolo : "mg";
}

export function aUnidadDeFormulario(valorBase: Decimal | string, simbolo: string): Decimal {
  const mg = MG_POR_SIMBOLO[simbolo];
  return mg === undefined ? dec(valorBase) : dec(valorBase).times(mg);
}

export function aUnidadBase(valorFormulario: Decimal | string, simbolo: string): Decimal {
  const mg = MG_POR_SIMBOLO[simbolo];
  return mg === undefined ? dec(valorFormulario) : dec(valorFormulario).dividedBy(mg);
}

export function costoUnitarioDeLote(consumos: readonly ConsumoElaboracion[], cantidadProducida: Decimal | string): Decimal {
  const total = consumos.reduce((suma, c) => suma.plus(dec(c.cantidad).times(dec(c.costoUnitario))), dec(0));
  return total.dividedBy(dec(cantidadProducida));
}

export function vencimientoDelLote(consumos: readonly ConsumoElaboracion[]): string | null {
  return consumos.reduce<string | null>((minimo, c) => {
    if (c.drogaClase !== "DROGA" || c.fechaVencimiento === null) return minimo;
    return minimo === null || c.fechaVencimiento < minimo ? c.fechaVencimiento : minimo;
  }, null);
}

export function validarElaboracion(input: ElaboracionInput): LoteElaborado {
  const cantidadProducida = dec(input.cantidadProducida);
  if (!cantidadProducida.isFinite() || !cantidadProducida.greaterThan(0)) {
    throw new DomainError("La cantidad producida debe ser mayor que 0.", { fields: ["cantidadProducida"] });
  }
  if (input.consumos.length === 0) {
    throw new DomainError("Indicá al menos un lote a consumir.", { fields: ["componentes"] });
  }

  const vistas = new Set<string>();
  for (const c of input.consumos) {
    const campo = `cantidad_${c.partidaId}`;
    if (vistas.has(c.partidaId)) {
      throw new DomainError(`El lote ${c.lote} (${c.drogaNombre}) está repetido.`, { fields: [campo] });
    }
    vistas.add(c.partidaId);
    const cantidad = dec(c.cantidad);
    if (!cantidad.isFinite() || !cantidad.greaterThan(0)) {
      throw new DomainError(`La cantidad del lote ${c.lote} (${c.drogaNombre}) debe ser mayor que 0.`, { fields: [campo] });
    }
    if (estaVencida(c.fechaVencimiento, input.jornada)) {
      throw new DomainError(`El lote ${c.lote} (${c.drogaNombre}) está vencido: no se puede consumir.`, { fields: [campo] });
    }
    if (cantidad.greaterThan(dec(c.cantidadDisponible))) {
      throw new DomainError(`Stock insuficiente en el lote ${c.lote} (${c.drogaNombre}): hay ${dec(c.cantidadDisponible).toFixed()} disponibles.`, {
        fields: [campo],
      });
    }
  }

  const consumosDroga = input.consumos.filter((c) => c.drogaId === input.drogaProducidaId);
  const consumeSuDroga = consumosDroga.length > 0;
  let potenciaDeclarada: Decimal | null = null;
  let actividadDeclarada: Decimal | null = null;
  if (input.tipo === "DILUCION") {
    if (!consumeSuDroga) {
      throw new DomainError("Una dilución tiene que consumir un lote de la droga que se diluye.", { fields: ["componentes"] });
    }
    const hayUi = consumosDroga.some((c) => c.actividadDeclarada != null);
    const hayGramos = consumosDroga.some((c) => c.actividadDeclarada == null);
    if (hayUi && hayGramos) {
      throw new DomainError("No se pueden mezclar lotes en U.I. y lotes en gramos de la misma droga en una dilución.", { fields: ["componentes"] });
    }
    if (hayUi) {
      actividadDeclarada = actividadDeDilucion(input.consumos, input.drogaProducidaId, cantidadProducida);
      if (!actividadDeclarada.greaterThan(0)) {
        throw new DomainError("La dilución queda con una actividad demasiado baja para registrarla: revisá las cantidades.", {
          fields: ["cantidadProducida"],
        });
      }
    } else {
      potenciaDeclarada = potenciaDeDilucion(input.consumos, input.drogaProducidaId, cantidadProducida);
      if (!potenciaDeclarada.greaterThan(0)) {
        throw new DomainError("La dilución queda con una potencia demasiado baja para registrarla: revisá las cantidades.", {
          fields: ["cantidadProducida"],
        });
      }
      const potenciaMaximaConsumida = Decimal.max(...consumosDroga.map((c) => potenciaOCien(c.potenciaDeclarada)));
      if (potenciaDeclarada.greaterThan(potenciaMaximaConsumida)) {
        throw new DomainError("La dilución no puede quedar más concentrada que los lotes que consume: revisá las cantidades.", {
          fields: ["cantidadProducida"],
        });
      }
    }
  } else if (consumeSuDroga) {
    throw new DomainError("Un lote elaborado no puede consumir la misma droga que produce.", { fields: ["componentes"] });
  }

  const fechaVencimiento = vencimientoDelLote(input.consumos);
  if (fechaVencimiento === null && input.drogaProducidaRequiereVencimiento) {
    throw new DomainError("El lote toma el vencimiento de la droga activa que consume: indicá al menos un lote de una droga.", { fields: ["componentes"] });
  }

  return { potenciaDeclarada, actividadDeclarada, costoUnitario: costoUnitarioDeLote(input.consumos, cantidadProducida), fechaVencimiento };
}
