"use client";

/** Generic step-up re-authentication dialog. Checks `pinDisponibleAction()` on mount to default to PIN mode with a password toggle when available. */
import { useEffect, useRef, useState, useTransition } from "react";
import { CircleAlert } from "lucide-react";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { reautenticarAction, pinDisponibleAction } from "./actions";
import { PasswordInput } from "@/shared/ui/password-input";

export interface ReauthPromptProps {
  onReauthenticated: () => void;
  onCancel: () => void;
}

/** Tracks which `{ status: "reauth-required" }` state object was dismissed so "Cancelar" hides the prompt until a new submit returns a new state. */
export function useReauthPrompt(state: { status: string }): { abierto: boolean; cancelar: () => void } {
  const [descartado, setDescartado] = useState<object | null>(null);
  return {
    abierto: state.status === "reauth-required" && descartado !== state,
    cancelar: () => setDescartado(state),
  };
}

export function ReauthPrompt({ onReauthenticated, onCancel }: ReauthPromptProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [modo, setModo] = useState<"pin" | "password">("password");
  const [pinDisponible, setPinDisponible] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    let vigente = true;
    pinDisponibleAction().then((disponible) => {
      if (!vigente) return;
      setPinDisponible(disponible);
      if (disponible) setModo("pin");
    });
    return () => {
      vigente = false;
    };
  }, []);

  function handleSubmit(formData: FormData) {
    setError(null);
    const credential = modo === "pin" ? { pin: String(formData.get("pin") ?? "") } : { password: String(formData.get("password") ?? "") };
    startTransition(async () => {
      const result = await reautenticarAction(credential);
      if (result.ok) {
        formRef.current?.reset();
        onReauthenticated();
      } else {
        setError(result.message);
      }
    });
  }

  function alternarModo() {
    setError(null);
    setModo((actual) => (actual === "pin" ? "password" : "pin"));
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="reauth-prompt-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form
        ref={formRef}
        action={handleSubmit}
        className="card w-full max-w-sm p-5 text-foreground shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
      >
        <h2 id="reauth-prompt-title" className="mb-2 text-lg font-semibold">
          {modo === "pin" ? "Ingresá tu PIN" : "Confirmá tu contraseña"}
        </h2>
        <p className="mb-4 text-sm text-zinc-600">
          {modo === "pin" ? "Esta acción requiere que confirmes tu PIN de reautenticación rápida." : "Esta acción requiere que vuelvas a ingresar tu contraseña."}
        </p>

        {modo === "pin" ? (
          <>
            <label htmlFor="reauth-pin" className="mb-1 block text-sm font-medium">
              PIN
            </label>
            <PasswordInput
              id="reauth-pin"
              name="pin"
              inputMode="numeric"
              pattern={`\\d{${AUTH_POLICY.pinLength}}`}
              maxLength={AUTH_POLICY.pinLength}
              required
              autoComplete="off"
              autoFocus
              className="input mb-2 w-full"
            />
          </>
        ) : (
          <>
            <label htmlFor="reauth-password" className="mb-1 block text-sm font-medium">
              Contraseña
            </label>
            <PasswordInput
              id="reauth-password"
              name="password"
              required
              autoComplete="current-password"
              autoFocus
              className="input mb-2 w-full"
            />
          </>
        )}

        {pinDisponible ? (
          <button type="button" onClick={alternarModo} className="link-button mb-2">
            {modo === "pin" ? "Usar contraseña" : "Usar PIN"}
          </button>
        ) : null}

        {error ? (
          <div role="alert" className="alert alert-danger mb-2">
            <CircleAlert aria-hidden />
            <p>{error}</p>
          </div>
        ) : null}

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn btn-secondary">
            Cancelar
          </button>
          <button type="submit" disabled={pending} className="btn btn-primary">
            {pending ? "Verificando…" : "Confirmar"}
          </button>
        </div>
      </form>
    </div>
  );
}
