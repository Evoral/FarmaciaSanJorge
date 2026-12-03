"use client";

import { useSyncExternalStore, type ComponentProps } from "react";

/** Whether the browser masks a plain text input through `-webkit-text-security` (Chromium, Safari; not Firefox). */
export function soportaEnmascaradoCss(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("-webkit-text-security", "disc");
}

const sinSuscripcion = () => () => undefined;

/**
 * Input for a keyboard-wedge reader (the huella): the reader types the code and presses Enter to submit.
 * Masks via `-webkit-text-security` where supported (avoiding password-manager prompts) and falls back to `type="password"` otherwise.
 */
export function CodigoLectorInput({ className, ...props }: Omit<ComponentProps<"input">, "type" | "autoComplete">) {
  const enmascaradoCss = useSyncExternalStore(sinSuscripcion, soportaEnmascaradoCss, () => true);

  return (
    <input
      {...props}
      type={enmascaradoCss ? "text" : "password"}
      autoComplete="off"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      data-1p-ignore
      data-lpignore="true"
      data-bwignore
      data-form-type="other"
      className={`${className ?? "input"} w-full font-mono [-webkit-text-security:disc]`}
    />
  );
}
