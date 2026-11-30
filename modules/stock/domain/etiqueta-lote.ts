import { CONSERVACION_ETIQUETA, textoDeUnaLinea } from "@/modules/preparaciones/domain/etiqueta";

export interface OrigenEtiquetaLote {
  drogaNombre: string;
  lote: string;
}

export interface DatosEtiquetaLote {
  nombre: string;
  lote: string;
  aspecto: string | null;
  elaboradoEl: string;
  fechaVencimiento: string | null;
  origenes: readonly OrigenEtiquetaLote[];
  directorTecnico: { nombre: string; apellido: string; matricula: string } | null;
  tenantDomicilio: string | null;
  tenantTelefonoFijo: string | null;
  tenantTelefonoCelular: string | null;
}

export interface ContenidoEtiquetaLote {
  directorTecnico: { nombre: string; matricula: string } | null;
  domicilio: string | null;
  telefonoFijo: string | null;
  celular: string | null;
  nombre: string;
  lote: string;
  origen: string | null;
  elaborado: string;
  vence: string;
  aspecto: string | null;
  conservacion: string;
}

export function mesAnioEtiqueta(iso: string): string {
  return `${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
}

export function origenEtiquetaLote(origenes: readonly OrigenEtiquetaLote[]): string | null {
  if (origenes.length === 0) return null;
  const unaDroga = new Set(origenes.map((o) => o.drogaNombre)).size === 1;
  return origenes.map((o) => (unaDroga ? o.lote : `${o.drogaNombre} ${o.lote}`)).join(", ");
}

export function armarContenidoEtiquetaLote(datos: DatosEtiquetaLote): ContenidoEtiquetaLote {
  const dt = datos.directorTecnico;
  return {
    directorTecnico: dt ? { nombre: `${dt.nombre} ${dt.apellido}`.toLocaleUpperCase("es-AR"), matricula: dt.matricula } : null,
    domicilio: textoDeUnaLinea(datos.tenantDomicilio),
    telefonoFijo: textoDeUnaLinea(datos.tenantTelefonoFijo),
    celular: textoDeUnaLinea(datos.tenantTelefonoCelular),
    nombre: datos.nombre,
    lote: datos.lote,
    origen: origenEtiquetaLote(datos.origenes),
    elaborado: mesAnioEtiqueta(datos.elaboradoEl),
    vence: datos.fechaVencimiento ? mesAnioEtiqueta(datos.fechaVencimiento) : "No vence",
    aspecto: textoDeUnaLinea(datos.aspecto),
    conservacion: CONSERVACION_ETIQUETA,
  };
}

export function hrefEtiquetaLotePdf(partidaId: string): string {
  return `/api/partidas/${encodeURIComponent(partidaId)}/etiqueta/pdf`;
}
