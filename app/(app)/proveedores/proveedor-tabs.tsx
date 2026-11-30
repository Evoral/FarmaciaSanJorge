/** "Datos | Historial" tabs for `/proveedores/[id]/**`: "Datos" uses exact match because its href prefixes Historial. */
import { SectionTabs } from "../section-tabs";

export function ProveedorTabs({ id }: { id: string }) {
  return (
    <SectionTabs
      ariaLabel="Secciones del proveedor"
      links={[
        { href: `/proveedores/${id}`, label: "Datos", exact: true },
        { href: `/proveedores/${id}/historial`, label: "Historial" },
      ]}
    />
  );
}
