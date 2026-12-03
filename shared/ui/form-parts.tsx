/** Shared building blocks for Server Action form wrappers (`SimpleForm`, `ReauthAwareForm`). */
import { useId, type ReactNode } from "react";
import Link from "next/link";
import { CAMPOS_DE_OPERADOR } from "@/shared/auth/operador-campos";

/** Base union for module action states (`reauth-required` for `ReauthAwareForm`, `operador-required` for `useFormSubmit`). */
export type FormActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[]; href?: string }
  | { status: "success"; message?: string }
  | { status: "reauth-required" }
  | { status: "operador-required" };

export type SuccessState<S extends FormActionState> = Extract<S, { status: "success" }>;

export function errorFieldsOf(state: { status: string; fields?: readonly string[] }): readonly string[] | undefined {
  return state.status === "error" ? state.fields : undefined;
}

/** `stack` = vertical flex column; `inline` = single button with floating message so it never shifts surrounding layout. */
export type FormLayout = "stack" | "inline";

export type ButtonVariant = "primary" | "secondary" | "danger" | "danger-solid";

export function buttonClassName(variant: ButtonVariant = "primary", size?: "sm"): string {
  return size === "sm" ? `btn btn-${variant} btn-sm` : `btn btn-${variant}`;
}

export function formClassName(layout: FormLayout, className?: string): string {
  const base = layout === "inline" ? "relative inline-flex" : "flex min-w-0 flex-col gap-4";
  return className ? `${base} ${className}` : base;
}

export interface SubmitButtonProps {
  label: string;
  pendingLabel: string;
  pending: boolean;
  disabled?: boolean;
  variant?: ButtonVariant;
  size?: "sm";
  /** Floating note on hover/focus; wrapper handles events since disabled buttons receive none. */
  disabledReason?: ReactNode;
}

export function SubmitButton({ label, pendingLabel, pending, disabled, variant, size, disabledReason }: SubmitButtonProps) {
  const reasonId = useId();
  const button = (
    <button type="submit" disabled={pending || disabled} className={buttonClassName(variant, size)}>
      {pending ? pendingLabel : label}
    </button>
  );
  if (!disabled || pending || !disabledReason) return button;
  return (
    <span tabIndex={0} aria-describedby={reasonId} className="group relative inline-flex cursor-not-allowed [&>button]:pointer-events-none">
      {button}
      <span
        role="tooltip"
        id={reasonId}
        className="pointer-events-none absolute bottom-full left-0 z-30 mb-2 hidden w-max max-w-xs rounded-md bg-zinc-900 px-3 py-2 text-[0.8125rem] text-white shadow-lg group-hover:block group-focus:block"
      >
        {disabledReason}
      </span>
    </span>
  );
}

export function FormActions({ layout, children }: { layout: FormLayout; children: ReactNode }) {
  return layout === "inline" ? <>{children}</> : <div className="flex flex-wrap items-center gap-3">{children}</div>;
}

const TONE_CLASS = {
  error: "text-red-600 dark:text-red-400",
  success: "text-emerald-600 dark:text-emerald-400",
} as const;

const FLOATING_CLASS = "absolute right-0 top-full mt-1 w-max max-w-xs text-right";

export interface FormMessageProps {
  tone: "error" | "success";
  floating?: boolean;
  children: ReactNode;
}

export function FormMessage({ tone, floating = false, children }: FormMessageProps) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`text-sm ${TONE_CLASS[tone]}${floating ? ` ${FLOATING_CLASS}` : ""}`}>
      {children}
    </p>
  );
}

export interface FormFeedbackProps<S extends FormActionState> {
  state: S;
  layout: FormLayout;
  successMessage?: (state: SuccessState<S>) => string | undefined;
}

export function FormFeedback<S extends FormActionState>({ state, layout, successMessage }: FormFeedbackProps<S>) {
  const current: FormActionState = state;
  const floating = layout === "inline";

  // Rejected PIN reopens the operador prompt with this message: show it there only.
  if (current.status === "error" && current.fields?.some((field) => CAMPOS_DE_OPERADOR.includes(field))) return null;

  if (current.status === "error") {
    return (
      <FormMessage tone="error" floating={floating}>
        {current.message}
        {current.href ? (
          <>
            {" "}
            <Link href={current.href} className="font-medium underline">
              Ir ahora
            </Link>
          </>
        ) : null}
      </FormMessage>
    );
  }

  if (current.status === "success") {
    const text = successMessage ? successMessage(state as SuccessState<S>) : current.message;
    return text ? (
      <FormMessage tone="success" floating={floating}>
        {text}
      </FormMessage>
    ) : null;
  }

  return null;
}
