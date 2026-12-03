/**
 * Request-scoped AsyncLocalStorage carrier for cuenta-de-sector operador
 * credentials (openspec/specs/cuentas-de-sector/spec.md). `conOperador` holds
 * the untrusted FormData credential; `shared/usecase.ts` verifies it and
 * `shared/audit` reads the verified terminal. Server-only.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { METODO_POR_DEFECTO, METODOS } from "@/modules/auth/domain/verificacion/catalogo";
import { CAMPO_OPERADOR_METODO, campoDeOperador } from "./operador-campos";

/** Untrusted credential from the request; validated by `modules/auth/application/verificacion/verificar-operador.ts`. */
export interface CredencialDeOperador {
  /** Proof alone identifies the empleado (no separate user picker). */
  prueba: { metodo: string } & Record<string, string>;
}

export interface OperadorDeLaSolicitud {
  usuarioId: string;
  terminal: { usuarioId: string; usuario: string; sesionId: string };
  verificacion: string;
}

export interface SolicitudDeOperador {
  credencial: CredencialDeOperador | null;
  /** Memoized per-request so chained commands verify the PIN only once. */
  verificacion?: Promise<unknown>;
  operador?: OperadorDeLaSolicitud;
  /** Set by the pipeline when a command was rejected for missing operador credential. */
  requerido: boolean;
}

const storage = new AsyncLocalStorage<SolicitudDeOperador>();

export function solicitudDeOperador(): SolicitudDeOperador | undefined {
  return storage.getStore();
}

function credencialDesde(formData: FormData): CredencialDeOperador | null {
  const metodoRaw = formData.get(CAMPO_OPERADOR_METODO);
  const metodo = typeof metodoRaw === "string" && metodoRaw.length > 0 ? metodoRaw : METODO_POR_DEFECTO;
  const prueba: Record<string, string> = { metodo };
  let hayAlguno = false;
  for (const { claves } of Object.values(METODOS)) {
    for (const clave of claves) {
      const valor = formData.get(campoDeOperador(clave));
      if (typeof valor === "string" && valor.length > 0) {
        prueba[clave] = valor;
        hayAlguno = true;
      }
    }
  }
  if (!hayAlguno) return null;
  return { prueba: prueba as CredencialDeOperador["prueba"] };
}

/** Core runner used by `conOperador` and tests. */
export function ejecutarConOperador<T>(credencial: CredencialDeOperador | null, fn: (solicitud: SolicitudDeOperador) => Promise<T>): Promise<T> {
  const solicitud: SolicitudDeOperador = { credencial, requerido: false };
  return storage.run(solicitud, () => fn(solicitud));
}

export interface OperadorRequeridoState {
  status: "operador-required";
}

/**
 * Wraps a Server Action; replaces an error result with `{ status: "operador-required" }`
 * only when a command needed an operador PIN (never replaces a success).
 */
export async function conOperador<S extends { status: string }>(formData: FormData, fn: () => Promise<S>): Promise<S | OperadorRequeridoState> {
  return ejecutarConOperador(credencialDesde(formData), async (solicitud) => {
    const resultado = await fn();
    return solicitud.requerido && resultado.status === "error" ? { status: "operador-required" } : resultado;
  });
}
