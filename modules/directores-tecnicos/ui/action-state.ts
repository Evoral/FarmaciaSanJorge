/** `"reauth-required"` surfaces `StepUpRequiredError` to `ReauthAwareForm` (local copy due to module boundary). */
export type DtActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "reauth-required" }
  | { status: "success"; message?: string };

export const IDLE_STATE: DtActionState = { status: "idle" };
