/**
 * "Todos | Seguimiento" tabs rendered by list pages (not `clientes/layout.tsx`, which wraps `/clientes/[id]/**`).
 * "Todos" uses exact match because its href prefixes Seguimiento.
 */
import { SectionTabs } from "../section-tabs";

export function ClientesTabs() {
  return (
    <SectionTabs
      ariaLabel="Secciones del listado de clientes"
      links={[
        { href: "/clientes", label: "Todos", exact: true },
        { href: "/clientes/seguimiento", label: "Seguimiento" },
      ]}
    />
  );
}

/** "Datos | Historial" tabs for `/clientes/[id]/**`: "Datos" uses exact match because its href prefixes Historial. */
export function ClienteTabs({ id }: { id: string }) {
  return (
    <SectionTabs
      ariaLabel="Secciones del cliente"
      links={[
        { href: `/clientes/${id}`, label: "Datos", exact: true },
        { href: `/clientes/${id}/historial`, label: "Historial" },
      ]}
    />
  );
}
