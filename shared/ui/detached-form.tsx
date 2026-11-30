"use client";

/**
 * Portals a `<form>` to `document.body` (client-only after hydration) to avoid
 * invalid nested `<form>` markup while associating controls via `form={id}`.
 * Submit handlers must still stop React event propagation (`useFormSubmit` does).
 */
import { useSyncExternalStore, type FormEvent, type Ref } from "react";
import { createPortal } from "react-dom";

export interface DetachedFormProps {
  id: string;
  action: (payload: FormData) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  ref?: Ref<HTMLFormElement>;
  "aria-label"?: string;
}

const subscribeNoop = () => () => {};

export function DetachedForm({ id, action, onSubmit, ref, "aria-label": ariaLabel }: DetachedFormProps) {
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  if (!hydrated) return null;
  return createPortal(<form id={id} ref={ref} action={action} onSubmit={onSubmit} noValidate aria-label={ariaLabel} hidden />, document.body);
}
