export type LibroActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "reauth-required" }
  | { status: "success"; message?: string };

export const IDLE_STATE: LibroActionState = { status: "idle" };
