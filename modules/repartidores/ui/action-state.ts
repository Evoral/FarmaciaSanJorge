export type RepartidorActionState = { status: "idle" } | { status: "error"; message: string; fields?: string[] } | { status: "success"; message?: string };

export const IDLE_STATE: RepartidorActionState = { status: "idle" };
