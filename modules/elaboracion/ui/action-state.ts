export type FichaActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "operador-required" }
  | { status: "success"; message?: string; id?: string; version?: number };

export const IDLE_STATE: FichaActionState = { status: "idle" };
