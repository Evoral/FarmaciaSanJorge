"use server";

import { revalidatePath } from "next/cache";
import { cambiarPassword } from "@/modules/auth/application/cambiar-password";
import { configurarPin } from "@/modules/auth/application/configurar-pin";
import { registrarCredencialOperador } from "@/modules/auth/application/verificacion/credenciales-usuario";
import { descripcionDeCredencial, esMetodoConCredencial } from "@/modules/auth/domain/verificacion/catalogo";
import { actionError, actionErrorMessage } from "@/shared/ui/action-error";

export interface CambiarPasswordFormState {
  message: string | null;
  success: boolean;
}

export async function cambiarPasswordAction(_prevState: CambiarPasswordFormState, formData: FormData): Promise<CambiarPasswordFormState> {
  const actual = String(formData.get("actual") ?? "");
  const nueva = String(formData.get("nueva") ?? "");
  const nuevaRepeat = String(formData.get("nuevaRepeat") ?? "");

  try {
    const result = await cambiarPassword(actual, nueva, nuevaRepeat);
    const sesiones = result.sesionesRevocadas;
    const plural = sesiones === 1 ? "otra sesión" : "otras sesiones";
    return {
      message: sesiones > 0 ? `Contraseña actualizada. Se cerraron ${sesiones} ${plural}.` : "Contraseña actualizada.",
      success: true,
    };
  } catch (error) {
    return { message: actionErrorMessage(error, "No se pudo actualizar la contraseña."), success: false };
  }
}

export interface PinFormState {
  message: string | null;
  success: boolean;
}

export async function configurarPinAction(_prevState: PinFormState, formData: FormData): Promise<PinFormState> {
  const passwordActual = String(formData.get("passwordActual") ?? "");
  const pin = String(formData.get("pin") ?? "");
  const pinRepeat = String(formData.get("pinRepeat") ?? "");

  try {
    await configurarPin(passwordActual, pin, pinRepeat);
    return { message: "PIN actualizado.", success: true };
  } catch (error) {
    return { message: actionErrorMessage(error, "No se pudo actualizar el PIN."), success: false };
  }
}

export interface CredencialFormState {
  message: string | null;
  success: boolean;
  fields?: string[];
}

export async function registrarCredencialOperadorAction(_prevState: CredencialFormState, formData: FormData): Promise<CredencialFormState> {
  const metodoRaw = String(formData.get("metodo") ?? "");
  if (!esMetodoConCredencial(metodoRaw)) {
    return { message: "Método de verificación no admitido.", success: false };
  }
  const descripcion = descripcionDeCredencial(metodoRaw);
  const [clave] = descripcion.claves;
  const passwordActual = String(formData.get("passwordActual") ?? "");
  const codigo = clave ? String(formData.get(clave) ?? "") : "";

  try {
    await registrarCredencialOperador({ metodo: metodoRaw, passwordActual, codigo });
    revalidatePath("/cuenta");
    return { message: descripcion.textos.guardada, success: true };
  } catch (error) {
    const err = actionError(error, "No se pudo registrar la credencial.");
    return { message: err.message, success: false, ...(err.fields ? { fields: err.fields } : {}) };
  }
}
