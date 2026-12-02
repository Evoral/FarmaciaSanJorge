"use client";

import type { KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { jornadaDe } from "@/shared/time/jornada";
import { finDeMes } from "@/shared/time/vencimiento-lote";
import {
  addMonths,
  daysInMonth,
  isInRange,
  longLabel,
  MAX_YEAR,
  MIN_YEAR,
  MONTHS,
  monthWeeks,
  parts,
  toIso,
} from "./date-input.utils";

export type View = "days" | "months" | "years";

const MONTHS_SHORT = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const WEEKDAYS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

export function CalendarBody({
  view,
  setView,
  cursor,
  selected,
  min,
  max,
  mensual,
  onMove,
  onSelect,
  onGridKeyDown,
}: {
  view: View;
  setView: (view: View) => void;
  cursor: string;
  selected: string;
  min?: string;
  max?: string;
  /** Month precision: picking a month selects its last day. */
  mensual: boolean;
  /** `focus` = move keyboard focus to the new cursor cell (false for the header arrows). */
  onMove: (iso: string, focus?: boolean) => void;
  onSelect: (iso: string) => void;
  onGridKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const [year, month, day] = parts(cursor);
  const today = jornadaDe(new Date());
  const todayInRange = isInRange(today, min, max);
  const decadeStart = Math.floor(year / 12) * 12;

  const header =
    view === "days"
      ? { label: `${MONTHS[month - 1]} ${year}`, step: 1, next: "months" as View }
      : view === "months"
        ? { label: String(year), step: 12, next: "years" as View }
        : { label: `${decadeStart} – ${decadeStart + 11}`, step: 144, next: null };

  return (
    <>
      <div className="calendar-header">
        <button type="button" className="glass-icon-btn" aria-label="Anterior" onClick={() => onMove(addMonths(cursor, -header.step), false)}>
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        {header.next ? (
          <button type="button" className="calendar-title" onClick={() => setView(header.next!)}>
            {header.label}
          </button>
        ) : (
          <span className="calendar-title">{header.label}</span>
        )}
        <button type="button" className="glass-icon-btn" aria-label="Siguiente" onClick={() => onMove(addMonths(cursor, header.step), false)}>
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>

      {view === "days" ? (
        <div role="grid" aria-label={`${MONTHS[month - 1]} ${year}`} onKeyDown={onGridKeyDown}>
          <div role="row" className="calendar-week">
            {WEEKDAYS.map((weekday) => (
              <span key={weekday} role="columnheader" className="calendar-weekday">
                {weekday}
              </span>
            ))}
          </div>
          {monthWeeks(year, month).map((week, index) => (
            <div key={index} role="row" className="calendar-week">
              {week.map((cell, cellIndex) =>
                cell ? (
                  <span key={cell} role="gridcell">
                    <button
                      type="button"
                      data-focus={cell === cursor || undefined}
                      tabIndex={cell === cursor ? 0 : -1}
                      disabled={!isInRange(cell, min, max)}
                      aria-label={longLabel(cell)}
                      aria-pressed={cell === selected}
                      aria-current={cell === today ? "date" : undefined}
                      className="calendar-day"
                      onClick={() => onSelect(cell)}
                    >
                      {Number(cell.slice(8))}
                    </button>
                  </span>
                ) : (
                  <span key={`empty-${cellIndex}`} role="gridcell" />
                ),
              )}
            </div>
          ))}
        </div>
      ) : view === "months" ? (
        <div className="calendar-cells">
          {MONTHS_SHORT.map((label, index) => {
            const first = toIso(year, index + 1, 1);
            const last = toIso(year, index + 1, daysInMonth(year, index + 1));
            return (
              <button
                key={label}
                type="button"
                className="calendar-day"
                data-focus={index + 1 === month || undefined}
                aria-pressed={selected.slice(0, 7) === first.slice(0, 7)}
                disabled={(min !== undefined && last < min) || (max !== undefined && (mensual ? last : first) > max)}
                onClick={() => {
                  if (mensual) {
                    onSelect(last);
                    return;
                  }
                  onMove(toIso(year, index + 1, Math.min(day, daysInMonth(year, index + 1))));
                  setView("days");
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="calendar-cells">
          {Array.from({ length: 12 }, (_, index) => decadeStart + index).map((candidate) => (
            <button
              key={candidate}
              type="button"
              className="calendar-day"
              data-focus={candidate === year || undefined}
              aria-pressed={selected.slice(0, 4) === String(candidate)}
              disabled={candidate < MIN_YEAR || candidate > MAX_YEAR || (min !== undefined && `${candidate}-12-31` < min) || (max !== undefined && `${candidate}-01-01` > max)}
              onClick={() => {
                onMove(toIso(candidate, month, Math.min(day, daysInMonth(candidate, month))));
                setView("months");
              }}
            >
              {candidate}
            </button>
          ))}
        </div>
      )}

      <div className="calendar-footer">
        <button type="button" className="calendar-link" onClick={() => onSelect("")}>
          Borrar
        </button>
        {mensual ? (
          <button type="button" className="calendar-link" disabled={!isInRange(finDeMes(today), min, max)} onClick={() => onSelect(finDeMes(today))}>
            Este mes
          </button>
        ) : (
          <button type="button" className="calendar-link" disabled={!todayInRange} onClick={() => onSelect(today)}>
            Hoy
          </button>
        )}
      </div>
    </>
  );
}
