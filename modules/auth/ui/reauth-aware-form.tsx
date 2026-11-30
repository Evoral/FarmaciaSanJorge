"use client";

/** Form wrapper that intercepts `{ status: "reauth-required" }`, shows `ReauthPrompt`, and replays the captured `FormData` via `useReauthFormSubmit`. */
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
} from "@/shared/ui/form-parts";
import { useFieldErrors } from "@/shared/ui/field-errors";
import { ReauthPrompt, useReauthPrompt } from "./reauth-prompt";
import { useReauthFormSubmit } from "./use-reauth-form-submit";

export interface ReauthAwareFormProps<S extends FormActionState> {
  action: (prevState: S, formData: FormData) => Promise<S>;
  children?: ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  submitVariant?: ButtonVariant;
  submitSize?: "sm";
  submitDisabled?: boolean;
  layout?: FormLayout;
  /** Rendered in the actions row after the submit button (`stack` layout only). */
  extraActions?: ReactNode;
  /** Width constraints only (e.g. `max-w-lg`). */
  className?: string;
  onSuccess?: (state: SuccessState<S>) => void;
  /** Permiso of the action: in a cuenta de sector that asks a PIN for it, prompts for who is acting before submit. */
  accion?: string | readonly string[];
  /** Runs right before dispatch, after operator verification. */
  antesDeEnviar?: () => void;
}

export function ReauthAwareForm<S extends FormActionState>({
  action,
  children,
  submitLabel,
  pendingLabel = "Guardando…",
  submitVariant,
  submitSize,
  submitDisabled,
  layout = "stack",
  className,
  extraActions,
  onSuccess,
  accion,
  antesDeEnviar,
}: ReauthAwareFormProps<S>) {
  const [state, formAction, isPending] = useActionState(action, { status: "idle" } as Awaited<S>);
  const reauth = useReauthPrompt(state);
  const { onSubmit, resubmit } = useReauthFormSubmit(formAction, { estado: state, accion, antesDeEnviar });
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (state.status === "success") {
      router.refresh();
      onSuccess?.(state as SuccessState<S>);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useFieldErrors(formRef, errorFieldsOf(state));

  const feedback = <FormFeedback state={state} layout={layout} />;

  return (
    <>
      <form ref={formRef} action={formAction} onSubmit={onSubmit} noValidate className={formClassName(layout, className)}>
        {children}
        {layout === "stack" ? feedback : null}
        <FormActions layout={layout}>
          <SubmitButton pending={isPending} label={submitLabel} pendingLabel={pendingLabel} disabled={submitDisabled} variant={submitVariant} size={submitSize} />
          {layout === "stack" ? extraActions : null}
        </FormActions>
        {layout === "inline" ? feedback : null}
      </form>

      {reauth.abierto ? <ReauthPrompt onReauthenticated={resubmit} onCancel={reauth.cancelar} /> : null}
    </>
  );
}
