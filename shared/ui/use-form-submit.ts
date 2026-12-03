"use client";

/**
 * Submit plumbing for Server Action forms (`<form action>` + `useActionState`).
 *
 * React 19 resets `<form action={fn}>` on every submit, wiping user input on
 * validation/domain errors. `onSubmit` calls `preventDefault()` (avoiding React's
 * `requestFormReset`), stores `FormData` in a ref for `resubmit()`, stops
 * propagation so nested/portal forms do not trigger outer forms, and clears
 * field-error marks. Keep `action={formAction}` as a pre-hydration fallback and
 * drive pending UI from `useActionState`'s `isPending` (not `useFormStatus`).
 *
 * For cuentas de sector (openspec/specs/cuentas-de-sector/spec.md), prompts for
 * the acting empleado's PIN before submit (when `accion` is declared) or on a
 * `{ status: "operador-required" }` / PIN-error response, then resubmits.
 */
import { startTransition, useCallback, useEffect, useRef, type FormEvent } from "react";
import { CAMPO_OPERADOR_METODO, CAMPOS_DE_OPERADOR } from "@/shared/auth/operador-campos";
import { clearInvalidFields } from "./field-errors";
import { useOperador } from "./operador";

export interface FormSubmit {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  resubmit: () => void;
}

export interface FormSubmitOptions {
  /** Must be the exact `useActionState` state reference (effect deduplicates by reference). */
  estado?: { status: string; message?: string; fields?: readonly string[] };
  accion?: string | readonly string[];
  /**
   * Runs right before each submit (and after any PIN prompt) while the click still
   * counts as a user gesture (e.g. opening a tab for a PDF without popup blocking).
   * Not called by `resubmit()`.
   */
  antesDeEnviar?: () => void;
}

export function useFormSubmit(formAction: (payload: FormData) => void, opciones?: FormSubmitOptions): FormSubmit {
  const lastFormData = useRef<FormData | null>(null);
  const estadoAtendido = useRef<object | null>(null);
  const operador = useOperador();
  const estado = opciones?.estado;
  const accion = opciones?.accion;
  const antesDeEnviar = opciones?.antesDeEnviar;
  const antesDeEnviarRef = useRef(antesDeEnviar);
  useEffect(() => {
    antesDeEnviarRef.current = antesDeEnviar;
  }, [antesDeEnviar]);

  const despachar = useCallback((formData: FormData) => startTransition(() => formAction(formData)), [formAction]);

  const enviar = useCallback(
    (formData: FormData) => {
      antesDeEnviarRef.current?.();
      despachar(formData);
    },
    [despachar],
  );

  const despacharConOperador = useCallback(
    (formData: FormData, error?: string) => {
      void operador.pedir(error).then((campos) => {
        if (!campos) return;
        for (const [nombre, valor] of Object.entries(campos)) formData.set(nombre, valor);
        enviar(formData);
      });
    },
    [operador, enviar],
  );

  const onSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const form = event.currentTarget;
      clearInvalidFields(form);
      const submitter = (event.nativeEvent as SubmitEvent).submitter ?? null;
      const formData = new FormData(form, submitter);
      lastFormData.current = formData;
      const acciones = accion === undefined ? [] : typeof accion === "string" ? [accion] : accion;
      if (acciones.some((codigo) => operador.requierePin(codigo))) despacharConOperador(formData);
      else enviar(formData);
    },
    [operador, accion, enviar, despacharConOperador],
  );

  const resubmit = useCallback(() => {
    const formData = lastFormData.current;
    if (!formData) return;
    despachar(formData);
  }, [despachar]);

  useEffect(() => {
    // Each result is answered once (a new submit returns a new state object).
    if (!estado || estadoAtendido.current === estado) return;
    estadoAtendido.current = estado;
    const formData = lastFormData.current;
    if (!formData) return;
    if (estado.status === "operador-required") {
      despacharConOperador(formData);
    } else if (estado.status === "error" && estado.fields?.some((field) => CAMPOS_DE_OPERADOR.includes(field))) {
      despacharConOperador(formData, estado.message);
    } else if (estado.status === "success") {
      // The act is done: operador proof must not linger in memory.
      for (const campo of CAMPOS_DE_OPERADOR) formData.delete(campo);
      formData.delete(CAMPO_OPERADOR_METODO);
    }
  }, [estado, despacharConOperador]);

  return { onSubmit, resubmit };
}
