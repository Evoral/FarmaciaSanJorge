"use client";

/**
 * Uses native `<dialog>` + `showModal()` so the prompt renders above any open form dialog (top layer).
 */
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CircleAlert, UserRoundCheck } from "lucide-react";
import { CAMPO_OPERADOR_METODO, campoDeOperador } from "@/shared/auth/operador-campos";
import type { CamposDeOperador } from "@/shared/ui/operador";
import { METODO_POR_DEFECTO, METODOS, METODOS_VERIFICACION } from "../../domain/verificacion/catalogo";
import type { MetodoVerificacion } from "../../domain/verificacion/metodo";
import { REGISTRO_UI } from "./registro";

const STORAGE_KEY_METODO = "fsj.operador.ultimoMetodo";

function leerUltimoMetodo(ofrecidos: readonly MetodoVerificacion[]): MetodoVerificacion {
  const fallback = ofrecidos.includes(METODO_POR_DEFECTO) ? METODO_POR_DEFECTO : ofrecidos[0]!;
  if (typeof window === "undefined") return fallback;
  try {
    const guardado = window.sessionStorage.getItem(STORAGE_KEY_METODO);
    if (guardado && ofrecidos.includes(guardado as MetodoVerificacion)) {
      return guardado as MetodoVerificacion;
    }
  } catch {
    // sessionStorage unavailable: keep default method.
  }
  return fallback;
}

export interface OperadorPromptProps {
  metodos?: readonly MetodoVerificacion[];
  error?: string;
  onConfirm: (campos: CamposDeOperador) => void;
  onCancel: () => void;
}

export function OperadorPrompt({ metodos = METODOS_VERIFICACION, error, onConfirm, onCancel }: OperadorPromptProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const metodosOfrecidos = metodos.length > 0 ? metodos : METODOS_VERIFICACION;
  const [metodo, setMetodo] = useState<MetodoVerificacion>(() => leerUltimoMetodo(metodosOfrecidos));
  const [valor, setValor] = useState("");

  const { Campo, instruccion } = REGISTRO_UI[metodo];
  const [clave] = METODOS[metodo].claves;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function seleccionarMetodo(nuevo: MetodoVerificacion) {
    if (nuevo === metodo) return;
    setMetodo(nuevo);
    setValor("");
    try {
      window.sessionStorage.setItem(STORAGE_KEY_METODO, nuevo);
    } catch {
      // Ignore storage write errors.
    }
  }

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

        {metodosOfrecidos.length > 1 ? (
          <div role="group" aria-label="Método de verificación" className="grid grid-cols-2 gap-2">
            {metodosOfrecidos.map((item) => {
              const activo = item === metodo;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={activo}
                  onClick={() => seleccionarMetodo(item)}
                  className={activo ? "btn btn-primary" : "btn btn-secondary"}
                >
                  {METODOS[item].etiqueta}
                </button>
              );
            })}
          </div>
        ) : null}

        <Campo key={metodo} valor={valor} onChange={setValor} />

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
