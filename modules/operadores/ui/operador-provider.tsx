"use client";

/**
 * Mounted once for cuentas de sector (openspec/specs/cuentas-de-sector/spec.md): PIN alone identifies the empleado
 * (unique per farmacia, no user selector); verification happens server-side on the same request.
 * Uses native `<dialog>` + `showModal()` so the prompt renders above any open form dialog (top layer).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CircleAlert, UserRoundCheck } from "lucide-react";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { CAMPO_OPERADOR_METODO, campoDeOperador } from "@/shared/auth/operador-campos";
import { OperadorContextProvider, type CamposDeOperador, type OperadorContextValue } from "@/shared/ui/operador";
import { PasswordInput } from "@/shared/ui/password-input";

interface Pedido {
  error?: string;
  resolver: (campos: CamposDeOperador | null) => void;
}

export interface OperadorProviderProps {
  /** Intersection of acciones the sector account holds and those configured to require a PIN. */
  permisosConPin: readonly string[];
  children: ReactNode;
}

export function OperadorProvider({ permisosConPin, children }: OperadorProviderProps) {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const pedidoRef = useRef<Pedido | null>(null);

  const responder = useCallback((campos: CamposDeOperador | null) => {
    pedidoRef.current?.resolver(campos);
    pedidoRef.current = null;
    setPedido(null);
  }, []);

  const value = useMemo<OperadorContextValue>(() => {
    const conPin = new Set(permisosConPin);
    return {
      requierePin: (accion) => conPin.has(accion),
      pedir: (error) =>
        new Promise((resolver) => {
          // One prompt at a time: a newer request supersedes a pending one.
          pedidoRef.current?.resolver(null);
          const nuevo: Pedido = { error, resolver };
          pedidoRef.current = nuevo;
          setPedido(nuevo);
        }),
    };
  }, [permisosConPin]);

  return (
    <OperadorContextProvider value={value}>
      {children}
      {pedido ? <OperadorPrompt error={pedido.error} onConfirm={responder} onCancel={() => responder(null)} /> : null}
    </OperadorContextProvider>
  );
}

interface OperadorPromptProps {
  error?: string;
  onConfirm: (campos: CamposDeOperador) => void;
  onCancel: () => void;
}

function OperadorPrompt({ error, onConfirm, onCancel }: OperadorPromptProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  const tituloId = useId();
  const pinId = useId();
  const [pin, setPin] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    pinRef.current?.focus();
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (pin.length === 0) return;
    onConfirm({ [CAMPO_OPERADOR_METODO]: "PIN", [campoDeOperador("pin")]: pin });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={tituloId}
      // Escape closes the native dialog: that is a cancel.
      onClose={onCancel}
      className="card m-auto w-[calc(100%-2rem)] max-w-sm p-0 text-left text-foreground shadow-lg backdrop:bg-black/40 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <span className="tone-tile" data-tone="success" aria-hidden>
            <UserRoundCheck />
          </span>
          <div>
            <h2 id={tituloId} className="text-lg font-semibold">
              ¿Quién realiza esta acción?
            </h2>
            <p className="text-sm text-zinc-600">Ingresá tu PIN. La acción queda registrada a tu nombre.</p>
          </div>
        </div>

        <div className="field">
          <label htmlFor={pinId} className="field-label">
            PIN
          </label>
          <PasswordInput
            ref={pinRef}
            id={pinId}
            value={pin}
            onChange={(event) => setPin(event.target.value)}
            inputMode="numeric"
            pattern={`\\d{${AUTH_POLICY.pinLength}}`}
            maxLength={AUTH_POLICY.pinLength}
            required
            autoComplete="off"
            className="input"
          />
        </div>

        {error ? (
          <div role="alert" className="alert alert-danger">
            <CircleAlert aria-hidden />
            <p>{error}</p>
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn btn-secondary">
            Cancelar
          </button>
          <button type="submit" disabled={pin.length === 0} className="btn btn-primary">
            Confirmar
          </button>
        </div>
      </form>
    </dialog>
  );
}
