/**
 * "Partidas | Kardex | Existencia inicial" tabs rendered by list pages (not `partidas/layout.tsx`, which wraps detail/ingresar
 * pages). "Partidas" uses exact match because its href prefixes the other tabs.
 */
import { SectionTabs } from "../section-tabs";

export interface PartidasTabsProps {
  mostrarExistenciaInicial: boolean;
}

export function PartidasTabs({ mostrarExistenciaInicial }: PartidasTabsProps) {
  return (
    <SectionTabs
      ariaLabel="Secciones del listado de partidas"
      links={[
        { href: "/partidas", label: "Partidas", exact: true },
        { href: "/partidas/kardex", label: "Kardex" },
        ...(mostrarExistenciaInicial ? [{ href: "/partidas/existencia-inicial", label: "Existencia inicial" }] : []),
      ]}
    />
  );
}
