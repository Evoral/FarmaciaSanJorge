export type ProveedorActionState = { status: "idle" } | { status: "error"; message: string; fields?: string[] } | { status: "success"; message?: string };

export const IDLE_STATE: ProveedorActionState = { status: "idle" };
