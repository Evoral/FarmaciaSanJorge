"use client";

/**
 * Client contract for cuenta-de-sector PIN prompts
 * (openspec/specs/cuentas-de-sector/spec.md), keeping `shared/ui` decoupled from
 * `modules/*`. Outside the provider, nothing asks for a PIN.
 */
import { createContext, useContext } from "react";

export type CamposDeOperador = Record<string, string>;

export interface OperadorContextValue {
  requierePin: (accion: string) => boolean;
  /** Opens the PIN prompt; resolves with credential fields or `null` if cancelled. */
  pedir: (error?: string) => Promise<CamposDeOperador | null>;
}

const SIN_OPERADOR: OperadorContextValue = {
  requierePin: () => false,
  pedir: async () => null,
};

const OperadorContext = createContext<OperadorContextValue>(SIN_OPERADOR);

export const OperadorContextProvider = OperadorContext.Provider;

export function useOperador(): OperadorContextValue {
  return useContext(OperadorContext);
}
