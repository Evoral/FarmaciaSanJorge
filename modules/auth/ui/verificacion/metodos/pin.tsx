"use client";

import { useEffect, useId, useRef } from "react";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { PasswordInput } from "@/shared/ui/password-input";
import type { CampoDeMetodoProps } from "../registro";

export function CampoPin({ valor, onChange }: CampoDeMetodoProps) {
  const pinRef = useRef<HTMLInputElement>(null);
  const pinId = useId();

  useEffect(() => {
    pinRef.current?.focus();
  }, []);

  return (
    <div className="field">
      <label htmlFor={pinId} className="field-label">
        PIN
      </label>
      <PasswordInput
        ref={pinRef}
        id={pinId}
        value={valor}
        onChange={(event) => onChange?.(event.target.value)}
        inputMode="numeric"
        pattern={`\\d{${AUTH_POLICY.pinLength}}`}
        maxLength={AUTH_POLICY.pinLength}
        required
        autoComplete="off"
        className="input"
      />
    </div>
  );
}
