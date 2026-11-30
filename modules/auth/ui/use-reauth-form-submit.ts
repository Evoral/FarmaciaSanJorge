"use client";

/** Re-auth-flavored alias of `useFormSubmit` that replays the captured `FormData` on retry instead of re-reading the reset DOM. */
import { useFormSubmit, type FormSubmit, type FormSubmitOptions } from "@/shared/ui/use-form-submit";

export type ReauthFormSubmit = FormSubmit;

export function useReauthFormSubmit(formAction: (payload: FormData) => void, opciones?: FormSubmitOptions): ReauthFormSubmit {
  return useFormSubmit(formAction, opciones);
}
