/** Pure domain rules for entregas; DB triggers (`fsj.receta_validar_transicion_estado`, INV-ENT-001/002) remain the authoritative backstop. */
import { ValidationError } from "@/shared/errors";
import type { EstadoReceta } from "@/modules/recetas/domain/receta";

export type ModalidadEntrega = "RETIRO_PRESENCIAL" | "ENVIO";
export const MODALIDADES_ENTREGA = ["RETIRO_PRESENCIAL", "ENVIO"] as const satisfies readonly ModalidadEntrega[];

export function puedeRegistrarEntrega(estado: EstadoReceta): boolean {
  return estado === "PREPARADA";
}

/** `RETIRO_VENCIDO` (openspec/specs/retiro-vencido/spec.md) is omitted from the default listing and only shown when explicitly filtered. */
export const ESTADOS_FILTRO_ENTREGAS = ["PREPARADA", "ENVIADA_PEND_FIRMA", "RETIRO_VENCIDO"] as const satisfies readonly EstadoReceta[];
export type EstadoFiltroEntregas = (typeof ESTADOS_FILTRO_ENTREGAS)[number];

export function estadoFiltroEntregas(valor: string | null | undefined): EstadoFiltroEntregas | undefined {
  return ESTADOS_FILTRO_ENTREGAS.find((estado) => estado === valor);
}

/** openspec/specs/anular-entrega/spec.md A1: an entrega registered by mistake is reverted from either estado it reaches. */
export function puedeAnularEntrega(estado: EstadoReceta): boolean {
  return estado === "ENTREGADA" || estado === "ENVIADA_PEND_FIRMA";
}

export const MENSAJE_ANULAR_ENTREGA_ARCHIVADA = "La receta ya está en un lote de archivo: su entrega no se puede anular.";
export const MENSAJE_ANULAR_ENTREGA_SIN_ITEMS =
  "Todos los ítems de la receta quedaron sin efecto en el libro: no volvería a poder entregarse, así que su entrega no se anula.";

/** openspec/specs/anular-entrega/spec.md A3: refused for an archived receta, and when the receta would come back with nothing left to deliver. */
export function validarAnularEntrega(input: { archivada: boolean; items: readonly ItemParaEntrega[] }): void {
  if (input.archivada) throw new ValidationError(MENSAJE_ANULAR_ENTREGA_ARCHIVADA);
  if (calcularItemsEntregables(input.items).entregables.length === 0) throw new ValidationError(MENSAJE_ANULAR_ENTREGA_SIN_ITEMS);
}

export function puedeConfirmarFirmaRecibida(estado: EstadoReceta): boolean {
  return estado === "ENVIADA_PEND_FIRMA";
}

/** Only items with a VIGENTE SISTEMA asiento are deliverable; SIN_EFECTO and PENDIENTE items are excluded. */
export interface ItemParaEntrega {
  id: string;
  estadoAsiento: "PENDIENTE" | "VIGENTE" | "SIN_EFECTO";
}

export function calcularItemsEntregables(items: readonly ItemParaEntrega[]): { entregables: string[]; excluidos: string[] } {
  const entregables: string[] = [];
  const excluidos: string[] = [];
  for (const item of items) {
    if (item.estadoAsiento === "VIGENTE") {
      entregables.push(item.id);
    } else {
      excluidos.push(item.id);
    }
  }
  return { entregables, excluidos };
}

/** No partial deliveries: fails if every item is excluded (defensive re-check; the DB should already have annulled the receta). */
export function validarTieneItemsEntregables(items: readonly ItemParaEntrega[]): void {
  const { entregables } = calcularItemsEntregables(items);
  if (entregables.length === 0) {
    throw new ValidationError("La receta no tiene ítems para entregar: todos quedaron sin efecto.");
  }
}

export function estadoDestinoEntrega(modalidad: ModalidadEntrega): EstadoReceta {
  return modalidad === "RETIRO_PRESENCIAL" ? "ENTREGADA" : "ENVIADA_PEND_FIRMA";
}

export const MENSAJE_ENVIO_SIN_REPARTIDOR = "Elija el repartidor que lleva el envío.";
export const MENSAJE_RETIRO_CON_REPARTIDOR = "Un retiro presencial no lleva repartidor.";
export const MENSAJE_ENVIO_SIN_DOMICILIO = "Ingrese el domicilio de entrega.";
export const MENSAJE_DOMICILIO_YA_CARGADO = "La receta ya tiene domicilio: el envío va a ese domicilio y no se puede cambiar desde acá.";
export const MENSAJE_RETIRO_CON_DOMICILIO = "Un retiro presencial no lleva domicilio de entrega.";
export const MENSAJE_REPARTIDOR_NO_ENCONTRADO = "El repartidor elegido no existe.";
export const MENSAJE_REPARTIDOR_INACTIVO = "El repartidor elegido está inactivo: elija otro.";

/** E1/E2 (openspec/specs/envios-repartidores/spec.md): ENVIO requires a repartidor and RETIRO_PRESENCIAL forbids it (DB backstops: INV-ENT-005 and CHECK). */
export function mensajeRepartidorSegunModalidad(modalidad: ModalidadEntrega, repartidorId: string | null | undefined): string | null {
  const tiene = repartidorId != null && repartidorId !== "";
  if (modalidad === "ENVIO" && !tiene) return MENSAJE_ENVIO_SIN_REPARTIDOR;
  if (modalidad === "RETIRO_PRESENCIAL" && tiene) return MENSAJE_RETIRO_CON_REPARTIDOR;
  return null;
}

export function recetaTieneDomicilio(domicilio: string | null | undefined): boolean {
  return domicilio != null && domicilio.trim().length > 0;
}

/** E4 / openspec/specs/domicilios/spec.md: uses `domicilio_entrega` when present, otherwise falls back to `domicilio_paciente`. */
export function domicilioDeEnvio(domicilioPaciente: string | null | undefined, domicilioEntrega: string | null | undefined): string | null {
  if (recetaTieneDomicilio(domicilioEntrega)) return domicilioEntrega!;
  if (recetaTieneDomicilio(domicilioPaciente)) return domicilioPaciente!;
  return null;
}

/**
 * E4: a receta is only editable in PENDIENTE_PREPARACION, so an envío from PREPARADA collects `domicilio` only when the
 * receta has none and saves it as `domicilio_entrega` without overwriting an existing address.
 */
export function resolverDomicilioParaEnvio(domicilioReceta: string | null | undefined, ingresado: string | null | undefined): string | null {
  const escrito = ingresado?.trim() ?? "";
  if (recetaTieneDomicilio(domicilioReceta)) {
    if (escrito.length > 0) throw new ValidationError(MENSAJE_DOMICILIO_YA_CARGADO, { fields: ["domicilio"] });
    return null;
  }
  if (escrito.length === 0) throw new ValidationError(MENSAJE_ENVIO_SIN_DOMICILIO, { fields: ["domicilio"] });
  return escrito;
}

/** E3: only an existing, active repartidor of the tenant (`null` = not found in the tenant) can be assigned to an envío. */
export function validarRepartidorAsignable(repartidor: { activo: boolean } | null): void {
  if (!repartidor) throw new ValidationError(MENSAJE_REPARTIDOR_NO_ENCONTRADO, { fields: ["repartidorId"] });
  if (!repartidor.activo) throw new ValidationError(MENSAJE_REPARTIDOR_INACTIVO, { fields: ["repartidorId"] });
}

/** E5: the repartidor of an envío can be changed only while the receta waits for its firma. */
export function puedeCambiarRepartidor(estado: EstadoReceta): boolean {
  return estado === "ENVIADA_PEND_FIRMA";
}

export const MENSAJE_ENTREGA_REQUIERE_PAGO ="Para entregar la receta tiene que quedar pagada: activá “Marcar como pagada”.";

/** openspec/specs/pago-receta/spec.md P4: a receta only reaches ENTREGADA paid (INV-R14); an ENVIO may stay unpaid until firma confirmation. */
export function entregaExigePago(modalidad: ModalidadEntrega): boolean {
  return estadoDestinoEntrega(modalidad) === "ENTREGADA";
}

export function validarPagoAlEntregar(input: { yaPagada: boolean; pagarAhora: boolean }): void {
  if (!input.yaPagada && !input.pagarAhora) {
    throw new ValidationError(MENSAJE_ENTREGA_REQUIERE_PAGO, { fields: ["pagada"] });
  }
}
