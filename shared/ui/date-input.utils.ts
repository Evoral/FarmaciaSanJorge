import { finDeMes } from "@/shared/time/vencimiento-lote";

export const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
export const MIN_YEAR = 1900;
export const MAX_YEAR = 2199;
const POPOVER_WIDTH = 272;
const POPOVER_MAX_HEIGHT = 340;
const GAP = 6;

/**
 * Viewport coordinates for the `position: fixed` calendar, next to `anchor`. When the portal `container` (a `<dialog>`)
 * is itself the containing block of fixed descendants (a transform, filter, `contain`...), the coordinates are made
 * relative to its padding box instead; a plain modal dialog is not, so they stay viewport-relative.
 */
export function computePosition(anchor: HTMLElement | null, container: HTMLElement | null): { left: number; top?: number; bottom?: number } {
  if (!anchor) return { left: 0 };
  const rect = anchor.getBoundingClientRect();
  const vw = Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth);
  const vh = window.visualViewport?.height ?? window.innerHeight;
  const left = Math.max(8, Math.min(rect.left, vw - POPOVER_WIDTH - 8));
  const fitsBelow = rect.bottom + GAP + POPOVER_MAX_HEIGHT <= vh;
  const fitsAbove = rect.top - GAP - POPOVER_MAX_HEIGHT >= 0;
  const clampedTop = Math.max(8, Math.min(rect.bottom + GAP, vh - POPOVER_MAX_HEIGHT - 8));
  const origin = fixedContainingBlockOrigin(container);
  if (!origin) {
    return !fitsBelow && fitsAbove ? { left, bottom: window.innerHeight - rect.top + GAP } : { left, top: fitsBelow ? rect.bottom + GAP : clampedTop };
  }
  const x = left - origin.left;
  return !fitsBelow && fitsAbove ? { left: x, top: rect.top - GAP - POPOVER_MAX_HEIGHT - origin.top } : { left: x, top: (fitsBelow ? rect.bottom + GAP : clampedTop) - origin.top };
}

/** The viewport offset of `container`'s padding box when it is the containing block of its fixed descendants, else null. */
function fixedContainingBlockOrigin(container: HTMLElement | null): { left: number; top: number } | null {
  if (!container || container === document.body) return null;
  const style = getComputedStyle(container);
  const contain = style.contain;
  const establishes =
    style.transform !== "none" ||
    style.translate !== "none" ||
    style.scale !== "none" ||
    style.rotate !== "none" ||
    style.perspective !== "none" ||
    style.filter !== "none" ||
    style.backdropFilter !== "none" ||
    /transform|filter|perspective/.test(style.willChange) ||
    /paint|layout|strict|content/.test(contain);
  if (!establishes) return null;
  const box = container.getBoundingClientRect();
  return { left: box.left + container.clientLeft - container.scrollLeft, top: box.top + container.clientTop - container.scrollTop };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function parts(iso: string): [number, number, number] {
  const [year, month, day] = iso.split("-").map(Number);
  return [year!, month!, day!];
}

export function toIso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidIso(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [year, month, day] = parts(iso);
  return year >= MIN_YEAR && year <= MAX_YEAR && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export function addDays(iso: string, delta: number): string {
  const [year, month, day] = parts(iso);
  return new Date(Date.UTC(year, month - 1, day + delta)).toISOString().slice(0, 10);
}

export function addMonths(iso: string, delta: number): string {
  const [year, month, day] = parts(iso);
  const index = year * 12 + (month - 1) + delta;
  const nextYear = Math.min(MAX_YEAR, Math.max(MIN_YEAR, Math.floor(index / 12)));
  const nextMonth = (index % 12) + 1;
  return toIso(nextYear, nextMonth, Math.min(day, daysInMonth(nextYear, nextMonth)));
}

/** Monday-based weekday index (0 = lunes). */
export function weekdayIndex(iso: string): number {
  const [year, month, day] = parts(iso);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

export function isInRange(iso: string, min?: string, max?: string): boolean {
  return (min === undefined || iso >= min) && (max === undefined || iso <= max);
}

export function clampIso(iso: string, min?: string, max?: string): string {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}

export function monthWeeks(year: number, month: number): (string | null)[][] {
  const cells: (string | null)[] = Array.from({ length: weekdayIndex(toIso(year, month, 1)) }, () => null);
  for (let day = 1; day <= daysInMonth(year, month); day++) cells.push(toIso(year, month, day));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

export function formatDisplay(iso: string, mensual: boolean): string {
  if (!isValidIso(iso)) return "";
  const [year, month, day] = parts(iso);
  return mensual ? `${pad(month)}/${year}` : `${pad(day)}/${pad(month)}/${year}`;
}

export function longLabel(iso: string): string {
  const [year, month, day] = parts(iso);
  return `${day} de ${MONTHS[month - 1]!.toLowerCase()} de ${year}`;
}

/** Digits only, slashes auto-inserted: "25092026" -> "25/09/2026" (by month: "092026" -> "09/2026"). */
export function maskTyping(raw: string, mensual: boolean): string {
  if (mensual) {
    const digits = raw.replace(/\D/g, "").slice(0, 6);
    return digits.length <= 2 ? digits : `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function parseDisplay(text: string, mensual: boolean): string | null {
  if (mensual) {
    const mes = /^(\d{2})\/(\d{4})$/.exec(text);
    if (!mes) return null;
    const iso = finDeMes(`${mes[2]}-${mes[1]}`);
    return isValidIso(iso) ? iso : null;
  }
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return isValidIso(iso) ? iso : null;
}
