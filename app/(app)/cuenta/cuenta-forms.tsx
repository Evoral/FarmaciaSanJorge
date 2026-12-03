"use client";

/** Client forms of `/cuenta`: cleared explicitly only on success; PIN/credential panels hidden for cuentas de sector. */
import { useActionState, useEffect, useId, useRef, useState, type RefObject } from "react";
import { CircleAlert, CircleCheck, KeyRound, ShieldCheck } from "lucide-react";
import {
  cambiarPasswordAction,
  configurarPinAction,
  registrarCredencialOperadorAction,
  type CambiarPasswordFormState,
  type CredencialFormState,
  type PinFormState,
} from "./actions";
import { NewPasswordFields } from "@/modules/auth/ui/new-password-fields";
import { NewPinFields } from "@/modules/auth/ui/new-pin-fields";
import { descripcionDeCredencial, METODOS_CON_CREDENCIAL, type MetodoConCredencial } from "@/modules/auth/domain/verificacion/catalogo";
import type { MetodoVerificacion } from "@/modules/auth/domain/verificacion/metodo";
import { enrolamientoDe } from "@/modules/auth/ui/verificacion/registro";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { useFormSubmit } from "@/shared/ui/use-form-submit";
import { PasswordInput } from "@/shared/ui/password-input";

const initialState: CambiarPasswordFormState = { message: null, success: false };
const initialPinState: PinFormState = { message: null, success: false };
const initialCredencialState: CredencialFormState = { message: null, success: false };

function SubmitButton({ label, pendingLabel, pending, className, disabled = false }: { label: string; pendingLabel?: string; pending: boolean; className?: string; disabled?: boolean }) {
  return (
    <button type="submit" disabled={pending || disabled} className={className ?? "btn btn-primary"}>
      {pending ? <span className="spinner" aria-hidden /> : null}
      {pending ? (pendingLabel ?? "Guardando…") : label}
    </button>
  );
}

/** Result of a form: focusable so the effects below can move focus to it. */
function Mensaje({ state, messageRef }: { state: { message: string | null; success: boolean }; messageRef: RefObject<HTMLParagraphElement | null> }) {
  if (!state.message) return null;
  return (
    <p ref={messageRef} role={state.success ? "status" : "alert"} tabIndex={-1} className={`alert outline-none ${state.success ? "alert-success" : "alert-danger"}`}>
      {state.success ? <CircleCheck aria-hidden /> : <CircleAlert aria-hidden />}
      <span>{state.message}</span>
    </p>
  );
}

function PinSection() {
  const [configurarState, configurarFormAction, configurarPending] = useActionState(configurarPinAction, initialPinState);
  const { onSubmit: onConfigurarSubmit } = useFormSubmit(configurarFormAction);
  const configurarMessageRef = useRef<HTMLParagraphElement>(null);
  const configurarFormRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (configurarState.message) {
      configurarMessageRef.current?.focus();
      if (configurarState.success) configurarFormRef.current?.reset();
    }
  }, [configurarState]);

  return (
    <section className="panel" aria-labelledby="pin-heading">
      <div className="panel-header flex items-start gap-3">
        <span className="tone-tile" aria-hidden>
          <ShieldCheck />
        </span>
        <div>
          <h2 id="pin-heading">PIN</h2>
          <p>Un PIN de {AUTH_POLICY.pinLength} dígitos para identificarte en las cuentas de sector (mostrador, laboratorio). Nunca sirve para iniciar sesión.</p>
        </div>
      </div>

      <div className="panel-body flex flex-col gap-6">
        <form ref={configurarFormRef} action={configurarFormAction} onSubmit={onConfigurarSubmit} noValidate className="@container flex flex-col gap-4">
          <div className="field">
            <label htmlFor="passwordActual" className="field-label">
              Contraseña actual
            </label>
            <PasswordInput id="passwordActual" name="passwordActual" required autoComplete="current-password" className="input" />
          </div>

          <div className="grid gap-4 @lg:grid-cols-2">
            <NewPinFields />
          </div>

          <Mensaje state={configurarState} messageRef={configurarMessageRef} />

          <div>
            <SubmitButton label="Guardar PIN" pending={configurarPending} />
          </div>
        </form>
      </div>
    </section>
  );
}

function CredencialSection({ metodo, registrada }: { metodo: MetodoConCredencial; registrada: boolean }) {
  const [state, formAction, pending] = useActionState(registrarCredencialOperadorAction, initialCredencialState);
  const { onSubmit } = useFormSubmit(formAction);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const headingId = useId();
  const passwordId = useId();
  const campoId = useId();

  const descripcion = descripcionDeCredencial(metodo);
  const { Campo, icono: Icono, etiquetaCampo, descripcion: ayuda } = enrolamientoDe(metodo);
  const [clave] = descripcion.claves;
  const { sustantivo } = descripcion.textos;

  useEffect(() => {
    if (state.message) {
      messageRef.current?.focus();
      if (state.success) formRef.current?.reset();
    }
  }, [state]);

  if (!clave) return null;

  return (
    <section className="panel" aria-labelledby={headingId}>
      <div className="panel-header flex items-start gap-3">
        <span className="tone-tile" aria-hidden>
          <Icono />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId}>{descripcion.etiqueta}</h2>
            <span className={registrada ? "badge badge-success" : "badge"}>{registrada ? descripcion.textos.registrada : "Sin registrar"}</span>
          </div>
          <p>{ayuda}</p>
        </div>
      </div>

      <div className="panel-body flex flex-col gap-6">
        <form ref={formRef} action={formAction} onSubmit={onSubmit} noValidate className="@container flex flex-col gap-4">
          <input type="hidden" name="metodo" value={metodo} />

          <div className="field">
            <label htmlFor={passwordId} className="field-label">
              Contraseña actual
            </label>
            <PasswordInput
              id={passwordId}
              name="passwordActual"
              required
              autoComplete="current-password"
              aria-invalid={state.fields?.includes("passwordActual") ? true : undefined}
              className="input"
            />
          </div>

          <div className="field">
            <label htmlFor={campoId} className="field-label">
              {etiquetaCampo}
            </label>
            <Campo id={campoId} name={clave} ariaInvalid={Boolean(state.fields?.includes(clave))} />
          </div>

          <Mensaje state={state} messageRef={messageRef} />

          <div>
            <SubmitButton label={registrada ? `Reemplazar ${sustantivo}` : `Registrar ${sustantivo}`} pending={pending} />
          </div>
        </form>
      </div>
    </section>
  );
}

export function CuentaForms({
  mostrarPin,
  credenciales = [],
  metodosHabilitados = [],
}: {
  mostrarPin: boolean;
  credenciales?: readonly MetodoConCredencial[];
  metodosHabilitados?: readonly MetodoVerificacion[];
}) {
  // Controlled fields (NewPasswordFields too) so a rejected change keeps what the user typed; cleared only on success.
  const [actual, setActual] = useState("");
  const [fieldsKey, setFieldsKey] = useState(0);
  const [passwordValid, setPasswordValid] = useState(false);
  const [state, formAction, isPending] = useActionState(async (prevState: CambiarPasswordFormState, formData: FormData) => {
    const result = await cambiarPasswordAction(prevState, formData);
    if (result.success) {
      setActual("");
      setFieldsKey((key) => key + 1);
    }
    return result;
  }, initialState);
  const { onSubmit } = useFormSubmit(formAction);
  const messageRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (state.message) {
      messageRef.current?.focus();
    }
  }, [state]);

  return (
    <div className={`grid items-start gap-6${mostrarPin ? " lg:grid-cols-2" : ""}`}>
      <section className="panel" aria-labelledby="password-heading">
        <div className="panel-header flex items-start gap-3">
          <span className="tone-tile" aria-hidden>
            <KeyRound />
          </span>
          <div>
            <h2 id="password-heading">Cambiar contraseña</h2>
            <p>Tiene que cumplir los requisitos que se muestran abajo.</p>
          </div>
        </div>

        <form action={formAction} onSubmit={onSubmit} noValidate className="panel-body flex flex-col gap-4">
          <div className="field">
            <label htmlFor="actual" className="field-label">
              Contraseña actual
            </label>
            <PasswordInput
              id="actual"
              name="actual"
              required
              autoComplete="current-password"
              value={actual}
              onChange={(event) => setActual(event.target.value)}
              className="input"
            />
          </div>

          <NewPasswordFields key={fieldsKey} name="nueva" repeatName="nuevaRepeat" repeatLabel="Repetir nueva contraseña" onValidityChange={setPasswordValid} />

          <Mensaje state={state} messageRef={messageRef} />

          <div>
            <SubmitButton label="Cambiar contraseña" pending={isPending} disabled={actual.length === 0 || !passwordValid} />
          </div>
        </form>
      </section>

      {mostrarPin ? <PinSection /> : null}
      {mostrarPin
        ? METODOS_CON_CREDENCIAL.filter((metodo) => metodosHabilitados.includes(metodo)).map((metodo) => (
            <CredencialSection key={metodo} metodo={metodo} registrada={credenciales.includes(metodo)} />
          ))
        : null}
    </div>
  );
}
