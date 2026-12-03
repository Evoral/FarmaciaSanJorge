"use client";

/**
 * Uses native `<dialog>` + `showModal()` so the prompt renders above any open form dialog (top layer).
 */
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CircleAlert, UserRoundCheck } from "lucide-react";
import { CAMPO_OPERADOR_METODO, campoDeOperador } from "@/shared/auth/operador-campos";
import type { CamposDeOperador } from "@/shared/ui/operador";
import { METODO_POR_DEFECTO, METODOS } from "../../domain/verificacion/catalogo";
import { REGISTRO_UI } from "./registro";

export interface OperadorPromptProps {
  error?: string;
  onConfirm: (campos: CamposDeOperador) => void;
  onCancel: () => void;
}

export function OperadorPrompt({ error, onConfirm, onCancel }: OperadorPromptProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const metodo = METODO_POR_DEFECTO;
  const { Campo, instruccion } = REGISTRO_UI[metodo];
  const [clave] = METODOS[metodo].claves;
  const [valor, setValor] = useState("");

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (valor.length === 0 || !clave) return;
    onConfirm({ [CAMPO_OPERADOR_METODO]: metodo, [campoDeOperador(clave)]: valor });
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
            <p className="text-sm text-zinc-600">{instruccion}</p>
          </div>
        </div>

        <Campo valor={valor} onChange={setValor} />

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
          <button type="submit" disabled={valor.length === 0} className="btn btn-primary">
            Confirmar
          </button>
        </div>
      </form>
    </dialog>
  );
}
