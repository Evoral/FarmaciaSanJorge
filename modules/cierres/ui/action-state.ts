/** No `reauth-required` variant: `firmarCierre` uses the DT's own full password directly instead of `requireRecentReauth`. */
export type CierresActionState = { status: "idle" } | { status: "error"; message: string; fields?: string[] } | { status: "success"; message?: string };

export const IDLE_STATE: CierresActionState = { status: "idle" };
