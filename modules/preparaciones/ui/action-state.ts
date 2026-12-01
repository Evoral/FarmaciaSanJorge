/**
 * Shared Server Action result shape for `/preparaciones/**` (`reauth-required` surfaces `StepUpRequiredError`).
 */
import type { FichaPrevista } from "../application/previsualizar-fichas";
import type { DatosConfirmacion } from "../application/datos-confirmacion";
import type { ConfirmacionEtiquetasDeReceta } from "../application/get-confirmacion-etiquetas-receta";

export type PreparacionActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "reauth-required" }
  | { status: "operador-required" }
  | { status: "success"; message?: string; id?: string };

export const IDLE_STATE: PreparacionActionState = { status: "idle" };

export type VistaPreviaFichasState = { status: "success"; fichas: FichaPrevista[] } | { status: "error"; message: string };

export type ConfirmacionDeFichaState = { status: "success"; datos: DatosConfirmacion } | { status: "error"; message: string };

export type ConfirmacionEtiquetasState =
  | { status: "success"; datos: ConfirmacionEtiquetasDeReceta & { incluirExcipientes: boolean } }
  | { status: "error"; message: string };
