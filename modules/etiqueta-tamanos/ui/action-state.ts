/** `"reauth-required"` surfaces `StepUpRequiredError` to `ReauthAwareForm`. */
export type EtiquetaTamanoActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "reauth-required" }
  | { status: "success"; message?: string };

export const IDLE_STATE: EtiquetaTamanoActionState = { status: "idle" };
