/** No `reauth-required` variant: catalog CRUD commands do not require step-up reauth. */
export type UnidadActionState = { status: "idle" } | { status: "error"; message: string; fields?: string[] } | { status: "success"; message?: string };

export const IDLE_STATE: UnidadActionState = { status: "idle" };
