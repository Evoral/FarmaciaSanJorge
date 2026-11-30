"use server";

import { reautenticar } from "@/modules/auth/application/reautenticar";
import { pinDisponible } from "@/modules/auth/application/pin-status";
import { actionErrorMessage } from "@/shared/ui/action-error";

export interface ReautenticarActionResult {
  ok: boolean;
  message: string;
}

export async function reautenticarAction(credential: { password: string } | { pin: string }): Promise<ReautenticarActionResult> {
  try {
    await reautenticar(credential);
    return { ok: true, message: "" };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error, "No se pudo confirmar la credencial.") };
  }
}

/** Falls back to `false` (password input) on error as the safer default. */
export async function pinDisponibleAction(): Promise<boolean> {
  try {
    return await pinDisponible();
  } catch {
    return false;
  }
}
