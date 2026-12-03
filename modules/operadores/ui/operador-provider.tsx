"use client";

/**
 * Mounted once for cuentas de sector (openspec/specs/cuentas-de-sector/spec.md): proof alone identifies the empleado
 * (unique per farmacia, no user selector); verification happens server-side on the same request.
 */
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import type { MetodoVerificacion } from "@/modules/auth/domain/verificacion/metodo";
import { OperadorPrompt } from "@/modules/auth/ui/verificacion/dialogo-operador";
import { OperadorContextProvider, type CamposDeOperador, type OperadorContextValue } from "@/shared/ui/operador";

interface Pedido {
  error?: string;
  resolver: (campos: CamposDeOperador | null) => void;
}

export interface OperadorProviderProps {
  /** Intersection of acciones the sector account holds and those configured to require a PIN. */
  permisosConPin: readonly string[];
  /** Verification methods enabled for this farmacia. */
  metodos: readonly MetodoVerificacion[];
  children: ReactNode;
}

export function OperadorProvider({ permisosConPin, metodos, children }: OperadorProviderProps) {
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
      {pedido ? <OperadorPrompt metodos={metodos} error={pedido.error} onConfirm={responder} onCancel={() => responder(null)} /> : null}
    </OperadorContextProvider>
  );
}
