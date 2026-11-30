export type EntregaActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "operador-required" }
  | { status: "success"; message?: string; id?: string };

export const IDLE_STATE: EntregaActionState = { status: "idle" };
