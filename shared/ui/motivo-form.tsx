"use client";

/** Collapsible confirmation card with a required `motivo` field wired to `SimpleForm`. */
import { useId, useState, type ReactNode } from "react";
import { SimpleForm } from "./simple-form";
import { buttonClassName, type ButtonVariant, type FormActionState } from "./form-parts";

export function MotivoField({ name = "motivo", label = "Motivo" }: { name?: string; label?: string }) {
  const motivoId = useId();
  return (
    <div className="field">
      <label htmlFor={motivoId} className="field-label">
        {label}
      </label>
      <textarea id={motivoId} name={name} required rows={2} className="input" />
    </div>
  );
}

export interface CollapsibleActionCardProps {
  label: string;
  helpText?: string;
  variant?: ButtonVariant;
  className?: string;
  children: (controls: { close: () => void; cancelButton: ReactNode }) => ReactNode;
}

export function CollapsibleActionCard({ label, helpText, variant, className, children }: CollapsibleActionCardProps) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={buttonClassName(variant ?? "secondary")}>
        {label}
      </button>
    );
  }

  const cancelButton = (
    <button type="button" onClick={close} className={buttonClassName("secondary")}>
      Cancelar
    </button>
  );

  return (
    <div className={className ? `subpanel ${className}` : "subpanel"}>
      {helpText ? <p className="mb-3 text-[0.8125rem] leading-relaxed text-zinc-600">{helpText}</p> : null}
      {children({ close, cancelButton })}
    </div>
  );
}

export interface MotivoFormProps<S extends FormActionState> {
  action: (prevState: S, formData: FormData) => Promise<S>;
  id: string;
  label: string;
  pendingLabel: string;
  helpText?: string;
  variant?: ButtonVariant;
  accion?: string;
}

export function MotivoForm<S extends FormActionState>({ action, id, label, pendingLabel, helpText, variant, accion }: MotivoFormProps<S>) {
  return (
    <CollapsibleActionCard label={label} helpText={helpText} variant={variant}>
      {({ close, cancelButton }) => (
        <SimpleForm action={action} submitLabel={label} pendingLabel={pendingLabel} submitVariant={variant} onSuccess={close} extraActions={cancelButton} accion={accion}>
          <input type="hidden" name="id" value={id} />
          <MotivoField />
        </SimpleForm>
      )}
    </CollapsibleActionCard>
  );
}
