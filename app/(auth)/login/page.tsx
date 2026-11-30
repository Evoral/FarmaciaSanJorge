"use client";

/**
 * `/login`: rejected submits keep the email via `useFormSubmit` but deliberately clear the password field.
 */
import { useActionState, useEffect, useRef } from "react";
import { loginAction, type LoginFormState } from "./actions";
import { useFormSubmit } from "@/shared/ui/use-form-submit";
import { WavesBackground } from "@/shared/ui/waves-background";
import { PasswordInput } from "@/shared/ui/password-input";

const initialState: LoginFormState = { message: null };

function SubmitButton({ pending }: { pending: boolean }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full btn btn-primary"
    >
      {pending ? "Ingresando…" : "Ingresar"}
    </button>
  );
}

export default function LoginPage() {
  const [state, formAction, isPending] = useActionState(loginAction, initialState);
  const { onSubmit } = useFormSubmit(formAction);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.message) {
      if (passwordRef.current) passwordRef.current.value = "";
      errorRef.current?.focus();
    }
  }, [state]);

  return (
    <main>
      <WavesBackground />
      <h1 className="mb-6 text-2xl font-semibold">Iniciar sesión</h1>

      <form action={formAction} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="email" className="text-sm font-medium">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="username"
            autoFocus
            className="input"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="password" className="text-sm font-medium">
            Contraseña
          </label>
          <PasswordInput
            ref={passwordRef}
            id="password"
            name="password"
            required
            autoComplete="current-password"
            className="input"
          />
        </div>

        {state.message ? (
          <p ref={errorRef} role="alert" tabIndex={-1} className="text-sm text-red-600 outline-none">
            {state.message}
          </p>
        ) : null}

        <SubmitButton pending={isPending} />
      </form>

      <p className="mt-6 text-xs leading-relaxed text-zinc-500">
        ¿No podés ingresar o te olvidaste la contraseña? Contactá al administrador de tu farmacia: no hay
        autoregistro ni recuperación automática de contraseña.
      </p>
    </main>
  );
}
