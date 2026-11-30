/** `operador-required`: a cuenta de sector must identify the acting employee (`conOperador`). */
export type DrogaActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "operador-required" }
  /** Returned only by `crearDrogaAction` so callers in dialogs can select the newly created droga. */
  | { status: "success"; message?: string; droga?: DrogaCreada };

export interface DrogaCreada {
  id: string;
  nombre: string;
  unidadBaseId: string;
  /** DROGA | EXCIPIENTE | MATERIAL: determines whether its lots must expire. */
  clase: string;
}

export const IDLE_STATE: DrogaActionState = { status: "idle" };
