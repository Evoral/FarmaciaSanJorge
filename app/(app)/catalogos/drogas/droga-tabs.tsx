/**
 * "Datos | Historial" tabs for `/catalogos/drogas/[id]/**`: "Datos" uses exact match because its href prefixes
 * Historial. Hidden when the session lacks `recetas.crear` (`puedeVerHistorialDroga`).
 */
import { SectionTabs } from "../../section-tabs";

export function DrogaTabs({ id, conHistorial }: { id: string; conHistorial: boolean }) {
  if (!conHistorial) return null;
  return (
    <SectionTabs
      ariaLabel="Secciones de la droga"
      links={[
        { href: `/catalogos/drogas/${id}`, label: "Datos", exact: true },
        { href: `/catalogos/drogas/${id}/historial`, label: "Historial" },
      ]}
    />
  );
}
