"use client";

/**
 * Server Action form wrapper (no re-auth branch): uses `useFormSubmit` so
 * errors never wipe typed input, resets only on success, and marks `fields`.
 */
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  FormActions,
  FormFeedback,
  SubmitButton,
  errorFieldsOf,
  formClassName,
  type ButtonVariant,
  type FormActionState,
  type FormLayout,
  type SuccessState,
} from "./form-parts";
import { useFieldErrors } from "./field-errors";
import { useFormSubmit } from "./use-form-submit";

export type { ButtonVariant, FormActionState, FormLayout } from "./form-parts";

export interface SimpleFormProps<S extends FormActionState> {
  action: (prevState: S, formData: FormData) => Promise<S>;
  children?: ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  submitVariant?: ButtonVariant;
  submitSize?: "sm";
  submitDisabled?: boolean;
  submitDisabledReason?: ReactNode;
  layout?: FormLayout;
  extraActions?: ReactNode;
  className?: string;
  successMessage?: (state: SuccessState<S>) => string | undefined;
  onSuccess?: (state: SuccessState<S>) => void;
  /** Permiso(s) for cuenta-de-sector pre-submit PIN prompting (`./use-form-submit.ts`). */
  accion?: string | readonly string[];
}

export function SimpleForm<S extends FormActionState>({
  action,
  children,
  submitLabel,
  pendingLabel = "Guardando…",
  submitVariant,
  submitSize,
  submitDisabled,
  submitDisabledReason,
  layout = "stack",
  className,
  extraActions,
  successMessage,
  onSuccess,
  accion,
}: SimpleFormProps<S>) {
  const [state, formAction, isPending] = useActionState(action, { status: "idle" } as Awaited<S>);
  const { onSubmit } = useFormSubmit(formAction, { estado: state, accion });
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (state.status === "success") {
      formRef.current?.reset();
      router.refresh();
      onSuccess?.(state as SuccessState<S>);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useFieldErrors(formRef, errorFieldsOf(state));

  const feedback = <FormFeedback state={state} layout={layout} successMessage={successMessage} />;

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} noValidate className={formClassName(layout, className)}>
      {children}
      {layout === "stack" ? feedback : null}
      <FormActions layout={layout}>
        <SubmitButton pending={isPending} label={submitLabel} pendingLabel={pendingLabel} disabled={submitDisabled} disabledReason={submitDisabledReason} variant={submitVariant} size={submitSize} />
        {layout === "stack" ? extraActions : null}
      </FormActions>
      {layout === "inline" ? feedback : null}
    </form>
  );
}
