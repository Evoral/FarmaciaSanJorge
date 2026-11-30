"use server";

/**
 * Server Action for `/admin/accesos/usuarios/nuevo`: redirects to the new usuario's detail page on success so the
 * temporary password is never echoed back.
 */
import { redirect } from "next/navigation";
import { crearUsuario } from "@/modules/usuarios/application/crear-usuario";
import { StepUpRequiredError } from "@/shared/errors";
import { actionError } from "@/shared/ui/action-error";

export interface CrearUsuarioFormState {
  status: "idle" | "error" | "reauth-required" | "success";
  message: string | null;
  fields?: string[];
}

export async function crearUsuarioAction(_prevState: CrearUsuarioFormState, formData: FormData): Promise<CrearUsuarioFormState> {
  const roles = formData.getAll("roles").map(String);

  let usuarioId: string;
  try {
    const result = await crearUsuario({
      nombre: String(formData.get("nombre") ?? ""),
      apellido: String(formData.get("apellido") ?? ""),
      email: String(formData.get("email") ?? ""),
      dni: String(formData.get("dni") ?? ""),
      numeroMatricula: String(formData.get("numeroMatricula") ?? "").trim() || undefined,
      roles,
      esSector: formData.get("esSector") === "on",
      passwordTemporal: String(formData.get("passwordTemporal") ?? ""),
      passwordTemporalRepeat: String(formData.get("passwordTemporalRepeat") ?? ""),
    });
    usuarioId = result.usuarioId;
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { status: "reauth-required", message: null };
    }
    return actionError(error, "No se pudo crear el usuario.");
  }

  // Outside the try/catch: redirect() works by throwing.
  redirect(`/admin/accesos/usuarios/${usuarioId}?creado=1`);
}
