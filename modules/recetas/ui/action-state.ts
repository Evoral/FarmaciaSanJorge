import type { VistaPreviaImportacion } from "../domain/importacion-receta";
import type { Presupuesto } from "../domain/presupuesto";

export type RecetaActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "operador-required" }
  | { status: "success"; message?: string; id?: string; numeroInterno?: string; redirigirA?: string };

export const IDLE_STATE: RecetaActionState = { status: "idle" };

export interface PersonaOpcion {
  id: string;
  nombre: string;
  apellido: string;
}

export type BuscarPersonaState =
  | { status: "idle"; items: PersonaOpcion[] }
  | { status: "error"; message: string; items: PersonaOpcion[] }
  | { status: "success"; items: PersonaOpcion[] };

export const IDLE_BUSCAR_PERSONA_STATE: BuscarPersonaState = { status: "idle", items: [] };

export type CrearPersonaRapidaState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "success"; persona: PersonaOpcion };

export const IDLE_CREAR_PERSONA_STATE: CrearPersonaRapidaState = { status: "idle" };

/** Preview travels only in this POST response, never in a URL. */
export type LeerRecetaState =
  | { status: "idle" }
  /** `campo: "codigo"` marks the QR input invalid on input-level errors. */
  | { status: "error"; message: string; campo?: "codigo" }
  | { status: "success"; vistaPrevia: VistaPreviaImportacion };

export const IDLE_LEER_RECETA_STATE: LeerRecetaState = { status: "idle" };

export type LeerRecetaPdfState = LeerRecetaState;
export const IDLE_LEER_PDF_STATE = IDLE_LEER_RECETA_STATE;

/** Live presupuesto result (openspec/specs/presupuesto-receta/spec.md). */
export type PresupuestoState = { status: "success"; presupuesto: Presupuesto } | { status: "error"; message: string };
