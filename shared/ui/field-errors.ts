"use client";

/**
 * Marks controls matching Server Action error `fields` via `aria-invalid="true"`
 * (not React-owned so React never overwrites it) and clears on edit. Composite
 * widgets with hidden inputs handle `FIELD_ERROR_EVENT` instead.
 */
import { useEffect, type RefObject } from "react";

export const FIELD_ERROR_EVENT = "fsj:field-error";

export interface FieldErrorEventDetail {
  invalid: boolean;
  focusTarget?: HTMLElement | null;
}

const MARK_ATTRIBUTE = "data-field-error";

type FieldControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isFieldControl(element: Element): element is FieldControl {
  return element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement;
}

function fieldControls(form: HTMLFormElement): FieldControl[] {
  return Array.from(form.elements).filter(isFieldControl);
}

function dispatchFieldError(control: FieldControl, invalid: boolean): { handled: boolean; focusTarget: HTMLElement | null } {
  const detail: FieldErrorEventDetail = { invalid };
  const event = new CustomEvent<FieldErrorEventDetail>(FIELD_ERROR_EVENT, { detail, cancelable: true });
  control.dispatchEvent(event);
  return { handled: event.defaultPrevented, focusTarget: detail.focusTarget ?? null };
}

function onEdit(event: Event): void {
  const control = event.currentTarget as FieldControl;
  const form = control.form;
  if (!form) {
    unmark(control);
    return;
  }
  // Same name = same field (e.g. a radio group or a set of checkboxes): editing one clears them all.
  for (const other of fieldControls(form)) {
    if (other.name === control.name) unmark(other);
  }
}

function unmark(control: FieldControl): void {
  const mark = control.getAttribute(MARK_ATTRIBUTE);
  if (mark === null) return;
  control.removeAttribute(MARK_ATTRIBUTE);
  if (mark === "delegated") {
    dispatchFieldError(control, false);
    return;
  }
  control.removeAttribute("aria-invalid");
  control.removeEventListener("input", onEdit);
  control.removeEventListener("change", onEdit);
}

export function clearInvalidFields(form: HTMLFormElement): void {
  for (const control of fieldControls(form)) unmark(control);
}

export function markInvalidFields(form: HTMLFormElement, fields: readonly string[]): void {
  clearInvalidFields(form);
  const names = new Set(fields);
  let first: HTMLElement | null = null;

  for (const control of fieldControls(form)) {
    if (!control.name || !names.has(control.name)) continue;

    const { handled, focusTarget } = dispatchFieldError(control, true);
    if (handled) {
      control.setAttribute(MARK_ATTRIBUTE, "delegated");
      first ??= focusTarget;
      continue;
    }
    if (control.type === "hidden") continue;

    control.setAttribute(MARK_ATTRIBUTE, "self");
    control.setAttribute("aria-invalid", "true");
    control.addEventListener("input", onEdit);
    control.addEventListener("change", onEdit);
    first ??= control;
  }

  first?.focus();
}

/** Marks `fields` whenever a new action result arrives (fresh array per result). */
export function useFieldErrors(formRef: RefObject<HTMLFormElement | null>, fields: readonly string[] | undefined): void {
  useEffect(() => {
    const form = formRef.current;
    if (form && fields && fields.length > 0) markInvalidFields(form, fields);
  }, [formRef, fields]);
}
