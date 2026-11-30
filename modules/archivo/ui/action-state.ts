export type ArchivoActionState = { status: "idle" } | { status: "error"; message: string; fields?: string[] } | { status: "success"; message?: string };

export const IDLE_STATE: ArchivoActionState = { status: "idle" };
