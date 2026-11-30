/** Shared Server Action state; `"reauth-required"` signals `ReauthAwareForm` to prompt for step-up auth. */
export type UsuarioActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "reauth-required" }
  | { status: "success"; message?: string };

export const IDLE_STATE: UsuarioActionState = { status: "idle" };
