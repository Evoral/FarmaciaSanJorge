"use client";

/**
 * "Nueva contraseña" + "Repetir contraseña" pair with a live requirements checklist (`PASSWORD_REQUIREMENTS` or
 * `TEMPORARY_PASSWORD_REQUIREMENTS`). Controlled inputs preserve values across failed server actions; the server still re-validates.
 */
import { useEffect, useId, useState } from "react";
import { Check, X } from "lucide-react";
import { PASSWORD_REQUIREMENTS, type PasswordRequirement } from "@/shared/auth/policy";
import { PasswordInput } from "@/shared/ui/password-input";

export interface NewPasswordFieldsProps {
  name: string;
  repeatName: string;
  label?: string;
  repeatLabel?: string;
  onValidityChange: (valid: boolean) => void;
  /** Rules for the live checklist and submit gate; must match the server's policy. */
  requirements?: readonly PasswordRequirement[];
}

export function NewPasswordFields({
  name,
  repeatName,
  label = "Nueva contraseña",
  repeatLabel = "Repetir contraseña",
  onValidityChange,
  requirements = PASSWORD_REQUIREMENTS,
}: NewPasswordFieldsProps) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const checklistId = useId();

  const checks = [
    ...requirements.map((requirement) => ({ ...requirement, ok: requirement.test(password) })),
    { id: "match", label: "Las dos contraseñas coinciden", ok: repeat.length > 0 && password === repeat, internal: false },
  ];
  // Internal requirements still gate the submit button -- they are only left out of the visible list.
  const valid = checks.every((check) => check.ok);
  const visibleChecks = checks.filter((check) => !check.internal);
  const started = password.length > 0 || repeat.length > 0;

  useEffect(() => {
    onValidityChange(valid);
  }, [valid, onValidityChange]);

  return (
    <>
      <div className="field">
        <label htmlFor={name} className="field-label">
          {label}
        </label>
        <PasswordInput
          id={name}
          name={name}
          required
          autoComplete="new-password"
          aria-describedby={started ? checklistId : undefined}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="input"
        />
      </div>

      <div className="field">
        <label htmlFor={repeatName} className="field-label">
          {repeatLabel}
        </label>
        <PasswordInput
          id={repeatName}
          name={repeatName}
          required
          autoComplete="new-password"
          aria-describedby={started ? checklistId : undefined}
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
          className="input"
        />
      </div>

      {started ? (
        <ul id={checklistId} aria-live="polite" className="flex flex-col gap-1 text-xs">
          {visibleChecks.map((check) => (
            <li
              key={check.id}
              className={`flex items-center gap-2 ${check.ok ? "text-emerald-700" : "text-zinc-500"}`}
            >
              {check.ok ? <Check aria-hidden className="size-3.5 shrink-0" /> : <X aria-hidden className="size-3.5 shrink-0" />}
              <span>
                {check.label}
                <span className="sr-only">{check.ok ? " (cumplido)" : " (pendiente)"}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
