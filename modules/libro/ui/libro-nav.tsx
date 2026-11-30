import { TabNav } from "@/shared/ui/tab-nav";
import type { BadgeTone } from "@/shared/ui/status-badge";

export type SeccionLibro = "recetario" | "dias" | "contralor" | "integridad" | "numeracion";

const SECCIONES: readonly { key: SeccionLibro; label: string; href: string }[] = [
  { key: "recetario", label: "Libro recetario", href: "/libro" },
  { key: "dias", label: "Por día", href: "/libro/dias" },
  { key: "contralor", label: "Libros contralor", href: "/libro/contralor" },
  { key: "integridad", label: "Integridad", href: "/libro/integridad" },
  { key: "numeracion", label: "Numeración", href: "/libro/numeracion" },
];

export function LibroNav({ actual }: { actual: SeccionLibro }) {
  return <TabNav label="Secciones del libro" items={SECCIONES.map((s) => ({ key: s.key, label: s.label, href: s.href, active: s.key === actual }))} />;
}

export function tonoEstadoAsiento(kind: "VIGENTE" | "ANULADO" | "SIN_EFECTO"): BadgeTone {
  return kind === "VIGENTE" ? "success" : kind === "ANULADO" ? "danger" : "warn";
}
