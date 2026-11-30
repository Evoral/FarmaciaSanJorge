/** Quote ticket model (openspec/specs/presupuesto-receta/spec.md): per-item price for 1 item, total-only for multiple items. */
import { DomainError } from "@/shared/errors";
import type { Presupuesto } from "./presupuesto";

export interface TicketCotizacion {
  farmacia: string;
  fecha: string;
  paciente: string | null;
  medico: string | null;
  renglones: { texto: string; precio: string | null }[];
  total: string | null;
}

export interface DatosTicketCotizacion {
  farmacia: string;
  fecha: string;
  paciente: string | null;
  medico: string | null;
  items: string[];
  presupuesto: Presupuesto;
}

export const MENSAJE_COTIZACION_INCOMPLETA = "No se puede imprimir la cotización: hay ítems sin precio. Revisá el recuadro Precio.";

export function armarTicketCotizacion(datos: DatosTicketCotizacion): TicketCotizacion {
  const { presupuesto } = datos;
  if (!presupuesto.ok) throw new DomainError(presupuesto.mensaje);
  // Never print a partial total that omits an item.
  if (!presupuesto.totalCompleto || presupuesto.total === undefined) throw new DomainError(MENSAJE_COTIZACION_INCOMPLETA);
  const total = presupuesto.total;
  const unico = datos.items.length === 1;
  return {
    farmacia: datos.farmacia,
    fecha: datos.fecha,
    paciente: datos.paciente,
    medico: datos.medico,
    renglones: datos.items.map((texto) => ({ texto, precio: unico ? total : null })),
    total: unico ? null : total,
  };
}
