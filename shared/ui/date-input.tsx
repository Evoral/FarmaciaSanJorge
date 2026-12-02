"use client";

/**
 * Custom calendar date field (replaces unstylable native `<input type="date">`).
 * Submits ISO `YYYY-MM-DD` via hidden input, dispatches `change` only on complete
 * valid dates or clears (for `FilterForm`), handles `FIELD_ERROR_EVENT`, and
 * portals into `<dialog>` when inside one so the top layer does not trap it.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { CalendarDays } from "lucide-react";
import { jornadaDe } from "@/shared/time/jornada";
import { FIELD_ERROR_EVENT, type FieldErrorEventDetail } from "./field-errors";
import { CalendarBody, type View } from "./date-input-calendar";
import {
  addDays,
  addMonths,
  clampIso,
  computePosition,
  formatDisplay,
  isValidIso,
  maskTyping,
  parseDisplay,
  weekdayIndex,
} from "./date-input.utils";

export interface DateInputProps {
  id?: string;
  name?: string;
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
  min?: string;
  max?: string;
  /** `"month"` = `mm/aaaa` input stored as the month's last day (`YYYY-MM-DD`). */
  precision?: "day" | "month";
  size?: "md" | "sm";
}

const KEY_DAY_DELTAS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function DateInput({ id, name, defaultValue = "", value, onValueChange, required, disabled, min, max, precision = "day", size = "md" }: DateInputProps) {
  const mensual = precision === "month";
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const calendarId = `${fieldId}-calendar`;

  const controlled = value !== undefined;
  const [innerValue, setInnerValue] = useState(defaultValue);
  // Re-sync when the server hands a new defaultValue on a soft navigation.
  const [seenDefault, setSeenDefault] = useState(defaultValue);
  if (!controlled && defaultValue !== seenDefault) {
    setSeenDefault(defaultValue);
    setInnerValue(defaultValue);
  }
  const iso = controlled ? value : innerValue;

  const [draft, setDraft] = useState<string | null>(null);
  const [showError, setShowError] = useState(false);
  const [serverInvalid, setServerInvalid] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("days");
  const [cursor, setCursor] = useState("");
  const [position, setPosition] = useState<{ left: number; top?: number; bottom?: number }>({ left: 0 });
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const hiddenRef = useRef<HTMLInputElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const focusDayRef = useRef(false);
  const commitRef = useRef(false);

  const error =
    draft !== null
      ? mensual
        ? "Ingresá un mes válido (mm/aaaa)."
        : "Ingresá una fecha válida (dd/mm/aaaa)."
      : iso && min && iso < min
        ? `La fecha no puede ser anterior al ${formatDisplay(min, false)}.`
        : iso && max && iso > max
          ? `La fecha no puede ser posterior al ${formatDisplay(max, false)}.`
          : "";

  useEffect(() => {
    fieldRef.current?.setCustomValidity(error);
  }, [error]);

  // React 19 resets uncontrolled forms after a successful action (and
  // `form.reset()` may be called directly): mirror the native field's reset.
  useEffect(() => {
    const form = fieldRef.current?.form;
    if (!form || controlled) return;
    function onReset() {
      setInnerValue(defaultValue);
      setDraft(null);
      setShowError(false);
      setServerInvalid(false);
    }
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [controlled, defaultValue]);

  useEffect(() => {
    const hidden = hiddenRef.current;
    if (!hidden) return;
    function onFieldError(event: Event) {
      const detail = (event as CustomEvent<FieldErrorEventDetail>).detail;
      event.preventDefault();
      detail.focusTarget = fieldRef.current;
      setServerInvalid(detail.invalid);
    }
    hidden.addEventListener(FIELD_ERROR_EVENT, onFieldError);
    return () => hidden.removeEventListener(FIELD_ERROR_EVENT, onFieldError);
  }, [name]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || calendarRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onViewportChange() {
      setPosition(computePosition(rootRef.current, calendarRef.current?.parentElement ?? null));
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !focusDayRef.current) return;
    focusDayRef.current = false;
    calendarRef.current?.querySelector<HTMLButtonElement>("[data-focus]")?.focus();
  }, [open, cursor, view]);

  // Announces committed edits to the form once React writes the hidden input value.
  useEffect(() => {
    if (!commitRef.current) return;
    commitRef.current = false;
    hiddenRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }, [iso]);

  /** `commit` = a complete valid date or an explicit clear, never a half-typed date. */
  function setIso(next: string, commit = true) {
    setServerInvalid(false);
    if (next === iso) return;
    commitRef.current = commit;
    if (!controlled) setInnerValue(next);
    onValueChange?.(next);
  }

  function openCalendar() {
    if (disabled) return;
    const today = jornadaDe(new Date());
    const target = rootRef.current?.closest("dialog") ?? document.body;
    setPortalTarget(target);
    setPosition(computePosition(rootRef.current, target));
    setCursor(clampIso(isValidIso(iso) ? iso : today, min, max));
    setView(mensual ? "months" : "days");
    focusDayRef.current = true;
    setOpen(true);
  }

  function closeCalendar(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) fieldRef.current?.focus();
  }

  function select(next: string) {
    setIso(next);
    setDraft(null);
    setShowError(false);
    closeCalendar(true);
  }

  function moveCursor(next: string, focus = true) {
    setCursor(clampIso(next, min, max));
    if (focus) focusDayRef.current = true;
  }

  function changeView(next: View) {
    focusDayRef.current = true;
    setView(next);
  }

  function onFieldKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openCalendar();
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closeCalendar(false);
    }
  }

  function onGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    let next: string | null = null;
    if (event.key in KEY_DAY_DELTAS) next = addDays(cursor, KEY_DAY_DELTAS[event.key]!);
    else if (event.key === "PageUp") next = addMonths(cursor, event.shiftKey ? -12 : -1);
    else if (event.key === "PageDown") next = addMonths(cursor, event.shiftKey ? 12 : 1);
    else if (event.key === "Home") next = addDays(cursor, -weekdayIndex(cursor));
    else if (event.key === "End") next = addDays(cursor, 6 - weekdayIndex(cursor));
    if (next === null) return;
    event.preventDefault();
    moveCursor(next);
  }

  const text = draft ?? formatDisplay(iso, mensual);

  return (
    <div ref={rootRef} className="date-input">
      <input
        ref={fieldRef}
        id={fieldId}
        type="text"
        role="combobox"
        inputMode="numeric"
        autoComplete="off"
        placeholder={mensual ? "mm/aaaa" : "dd/mm/aaaa"}
        maxLength={mensual ? 7 : 10}
        value={text}
        required={required}
        disabled={disabled}
        aria-invalid={(showError && error) || serverInvalid ? true : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? calendarId : undefined}
        aria-keyshortcuts="Alt+ArrowDown"
        className={size === "sm" ? "input input-sm" : "input"}
        onChange={(event) => {
          const masked = maskTyping(event.target.value, mensual);
          const parsed = parseDisplay(masked, mensual);
          setShowError(false);
          setDraft(parsed || masked === "" ? null : masked);
          setIso(parsed ?? "", parsed !== null || masked === "");
        }}
        onBlur={() => setShowError(true)}
        onKeyDown={onFieldKeyDown}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label="Abrir calendario"
        aria-expanded={open}
        className="date-input-trigger"
        onClick={() => (open ? closeCalendar(true) : openCalendar())}
      >
        <CalendarDays className="size-4" aria-hidden />
      </button>
      {name ? <input ref={hiddenRef} type="hidden" name={name} value={iso} data-date-input="" /> : null}

      {open && portalTarget
        ? createPortal(
            <div
              ref={calendarRef}
              id={calendarId}
              role="dialog"
              aria-label={mensual ? "Elegir mes" : "Elegir fecha"}
              className="calendar"
              style={{ left: position.left, top: position.top, bottom: position.bottom }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeCalendar(true);
                }
              }}
              onBlur={(event) => {
                const next = event.relatedTarget as Node | null;
                if (next && (calendarRef.current?.contains(next) || rootRef.current?.contains(next))) return;
                if (next) setOpen(false);
              }}
            >
              <CalendarBody view={view} setView={changeView} cursor={cursor} selected={iso} min={min} max={max} mensual={mensual} onMove={moveCursor} onSelect={select} onGridKeyDown={onGridKeyDown} />
            </div>,
            portalTarget,
          )
        : null}
    </div>
  );
}
