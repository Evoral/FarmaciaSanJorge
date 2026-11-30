/**
 * Display-only es-AR date formatting. Postgres `date` arrives as UTC midnight
 * (format in UTC to avoid day shift); `timestamptz` uses the tenant's `zona_horaria`.
 */
export function formatFecha(fecha: Date, timeZone = "UTC"): string {
  return new Intl.DateTimeFormat("es-AR", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(fecha);
}

/** Formats `YYYY-MM-DD` as `dd/mm/aaaa`; returns unexpected input unchanged. */
export function formatFechaIso(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

/** Formats lot expiry as `mm/aaaa` (lots expire by month, shared/time/vencimiento-lote.ts). */
export function formatVencimientoLote(fecha: Date | string): string {
  const iso = typeof fecha === "string" ? fecha : fecha.toISOString().slice(0, 10);
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(iso);
  return match ? `${match[2]}/${match[1]}` : iso;
}

export function formatFechaHora(fecha: Date, timeZone: string): string {
  const partes = new Intl.DateTimeFormat("es-AR", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(fecha);
  const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${parte("day")}/${parte("month")}/${parte("year")} ${parte("hour")}:${parte("minute")}`;
}
