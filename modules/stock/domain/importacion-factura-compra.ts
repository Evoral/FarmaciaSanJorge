import type { ViaMatchDroga } from "@/modules/recetas/domain/importacion-receta";
import type { AdvertenciaParserFactura, BorradorFactura } from "./factura-compra-pdf-parser";

export type CodigoAdvertenciaFactura = AdvertenciaParserFactura["codigo"] | "PROVEEDOR_SIN_MATCH" | "PROVEEDOR_DADO_DE_BAJA" | "DROGA_SIN_MATCH" | "UNIDAD_SIN_MATCH";

export interface AdvertenciaFactura {
  codigo: CodigoAdvertenciaFactura;
  mensaje: string;
}

export interface LineaFacturaVistaPrevia {
  codigo: string;
  descripcion: string;
  drogaTexto: string;
  drogaId: string | null;
  drogaNombre: string | null;
  via: ViaMatchDroga | null;
  unidadTexto: string;
  unidadCompraId: string | null;
  cantidad: string;
  precioUnitario: string;
  lote: string;
  despacho: string | null;
  paisOrigen: string | null;
  fechaVencimiento: string | null;
}

export interface VistaPreviaFactura {
  comprobante: Omit<BorradorFactura, "items">;
  proveedor: { id: string; razonSocial: string } | null;
  lineas: LineaFacturaVistaPrevia[];
  advertencias: AdvertenciaFactura[];
}

export function formatearComprobante(letra: string | null, puntoVenta: string, numero: string): string {
  return `${letra ? `${letra} ` : ""}${puntoVenta.padStart(4, "0")}-${numero.padStart(8, "0")}`;
}

export function mensajeFacturaYaImportada(comprobante: string, registradoEn: Date): string {
  return `La factura ${comprobante} ya se importó el ${registradoEn.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}.`;
}
