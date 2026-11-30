/**
 * Single source of truth for tabbed sections ("Catálogos", "Gestión DT", "Usuarios y accesos", "Configuración").
 * Each visibility check matches the exact permiso of that section's nested layout guard so sidebar/tab links never
 * bounce the user. UX only — real authorization lives in each use case.
 */
import type { AuthenticatedSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export interface SectionLink {
  href: string;
  label: string;
  /** Active only on this exact path, not sub-paths (when a sibling tab shares the prefix). */
  exact?: boolean;
}

function visible(entries: ReadonlyArray<SectionLink & { visible: boolean }>): SectionLink[] {
  return entries.filter((entry) => entry.visible).map(({ href, label, exact }) => (exact === undefined ? { href, label } : { href, label, exact }));
}

/** `/catalogos/**`: Unidades goes last to preserve default landing; `unidades.editar` doubles as section access. */
export function catalogosSections(session: AuthenticatedSession): SectionLink[] {
  return visible([
    { href: "/catalogos/drogas", label: "Drogas", visible: can(session, "drogas.editar") },
    { href: "/catalogos/medicos", label: "Médicos", visible: can(session, "medicos.gestionar") },
    { href: "/catalogos/repartidores", label: "Repartidores", visible: can(session, "repartidores.gestionar") },
    { href: "/catalogos/unidades", label: "Unidades de medida", visible: can(session, "unidades.editar") },
  ]);
}

/** `/cierres/**` ("Gestión DT"): `exact` on `/cierres` because a nested layout would cover sibling tabs. */
export function gestionDtSections(session: AuthenticatedSession): SectionLink[] {
  const puedeCierres = can(session, "cierres.ver");
  const puedeStock = puedeCierres && can(session, "stock.ver");
  return visible([
    { href: "/cierres", label: "Pendientes de firma", exact: true, visible: puedeCierres },
    { href: "/cierres/historial", label: "Historial de cierres", visible: puedeCierres },
    { href: "/cierres/vencimientos", label: "Vencimientos", visible: puedeStock },
  ]);
}

export function accesosSections(session: AuthenticatedSession): SectionLink[] {
  return visible([
    { href: "/admin/accesos/usuarios", label: "Usuarios", visible: can(session, "usuarios.listar") },
    { href: "/admin/accesos/roles", label: "Roles", visible: can(session, "roles.ver") },
    { href: "/admin/accesos/directores-tecnicos", label: "Directores técnicos", visible: can(session, "dt.designar") },
  ]);
}

/** `/admin/configuracion/**`: `config.ver` gates general settings; `precios.reglas.editar` is separate so DT can access Reglas de precio. */
export function configuracionSections(session: AuthenticatedSession): SectionLink[] {
  const puedeConfig = can(session, "config.ver");
  return visible([
    { href: "/admin/configuracion/farmacia", label: "Farmacia", visible: puedeConfig },
    { href: "/admin/configuracion/parametros", label: "Parámetros", visible: puedeConfig },
    { href: "/admin/configuracion/etiquetas", label: "Etiquetas", visible: puedeConfig },
    { href: "/admin/configuracion/pin", label: "PIN por acción", visible: puedeConfig },
    { href: "/admin/configuracion/precios", label: "Reglas de precio", visible: can(session, "precios.reglas.editar") },
  ]);
}

export function firstSectionHref(links: readonly SectionLink[]): string | null {
  return links[0]?.href ?? null;
}
