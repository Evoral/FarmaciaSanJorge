/**
 * Shared Server Action result shape for `/preparaciones/**` (`reauth-required` surfaces `StepUpRequiredError`).
 */
import type { FichaPrevista } from "../application/previsualizar-fichas";
import type { DatosConfirmacion } from "../application/datos-confirmacion";

export type PreparacionActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "reauth-required" }
  | { status: "operador-required" }
  | { status: "success"; message?: string; id?: string };

export const IDLE_STATE: PreparacionActionState = { status: "idle" };

export type VistaPreviaFichasState = { status: "success"; fichas: FichaPrevista[] } | { status: "error"; message: string };

export type ConfirmacionDeFichaState = { status: "success"; datos: DatosConfirmacion } | { status: "error"; message: string };
