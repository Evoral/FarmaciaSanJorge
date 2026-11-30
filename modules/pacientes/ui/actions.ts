"use server";

/** Health-adjacent data: never pass paciente fields to any logger. */
import { revalidatePath } from "next/cache";
import { crearPaciente } from "@/modules/pacientes/application/crear-paciente";
import { editarPaciente } from "@/modules/pacientes/application/editar-paciente";
import { darDeBajaPaciente } from "@/modules/pacientes/application/dar-de-baja-paciente";
import { reactivarPaciente } from "@/modules/pacientes/application/reactivar-paciente";
import { actionError } from "@/shared/ui/action-error";
import type { PacienteActionState } from "./action-state";

function fromError(error: unknown, fallback: string): PacienteActionState {
  return actionError(error, fallback);
}

function optional(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  if (value === null) return undefined;
  const str = String(value);
  return str.length > 0 ? str : undefined;
}

function optionalOrNull(formData: FormData, key: string): string | null {
  const value = optional(formData, key);
  return value ?? null;
}

/** Unchecked checkboxes are omitted from FormData; explicitly return `false` so consent is never omitted. */
function checkbox(formData: FormData, key: string): boolean {
  return formData.get(key) === "on";
}

function versionBoolean(formData: FormData, key: string): boolean {
  return formData.get(key) === "true";
}

export async function crearPacienteAction(_prevState: PacienteActionState, formData: FormData): Promise<PacienteActionState> {
  try {
    await crearPaciente({
      nombre: String(formData.get("nombre") ?? ""),
      apellido: String(formData.get("apellido") ?? ""),
      cuil: optional(formData, "cuil"),
      dni: optional(formData, "dni"),
      telefono: optional(formData, "telefono"),
      email: optional(formData, "email"),
      fechaNacimiento: optional(formData, "fechaNacimiento"),
      nroCredencial: optional(formData, "nroCredencial"),
      sexo: optional(formData, "sexo"),
      aceptaRecordatoriosWhatsapp: checkbox(formData, "aceptaRecordatoriosWhatsapp"),
      domicilio: optional(formData, "domicilio"),
      domicilioEntrega: optional(formData, "domicilioEntrega"),
    });
    revalidatePath("/clientes");
    return { status: "success", message: "Cliente creado." };
  } catch (error) {
    return fromError(error, "No se pudo crear el cliente.");
  }
}

export async function editarPacienteAction(_prevState: PacienteActionState, formData: FormData): Promise<PacienteActionState> {
  try {
    await editarPaciente({
      id: String(formData.get("id") ?? ""),
      nombre: String(formData.get("nombre") ?? ""),
      apellido: String(formData.get("apellido") ?? ""),
      cuil: optional(formData, "cuil"),
      dni: optional(formData, "dni"),
      telefono: optional(formData, "telefono"),
      email: optional(formData, "email"),
      fechaNacimiento: optional(formData, "fechaNacimiento"),
      nroCredencial: optional(formData, "nroCredencial"),
      sexo: optional(formData, "sexo"),
      aceptaRecordatoriosWhatsapp: checkbox(formData, "aceptaRecordatoriosWhatsapp"),
      domicilio: optional(formData, "domicilio"),
      domicilioEntrega: optional(formData, "domicilioEntrega"),
      version: {
        nombre: String(formData.get("versionNombre") ?? ""),
        apellido: String(formData.get("versionApellido") ?? ""),
        cuil: optionalOrNull(formData, "versionCuil"),
        dni: optionalOrNull(formData, "versionDni"),
        telefono: optionalOrNull(formData, "versionTelefono"),
        email: optionalOrNull(formData, "versionEmail"),
        fechaNacimiento: optionalOrNull(formData, "versionFechaNacimiento"),
        nroCredencial: optionalOrNull(formData, "versionNroCredencial"),
        sexo: optionalOrNull(formData, "versionSexo"),
        aceptaRecordatoriosWhatsapp: versionBoolean(formData, "versionAceptaRecordatoriosWhatsapp"),
        domicilio: optionalOrNull(formData, "versionDomicilio"),
        domicilioEntrega: optionalOrNull(formData, "versionDomicilioEntrega"),
      },
    });
    revalidatePath("/clientes");
    revalidatePath("/clientes/seguimiento");
    return { status: "success", message: "Cliente actualizado." };
  } catch (error) {
    return fromError(error, "No se pudieron guardar los cambios.");
  }
}

export async function darDeBajaPacienteAction(_prevState: PacienteActionState, formData: FormData): Promise<PacienteActionState> {
  try {
    await darDeBajaPaciente({ id: String(formData.get("id") ?? ""), motivo: String(formData.get("motivo") ?? "") });
    revalidatePath("/clientes");
    return { status: "success", message: "Cliente dado de baja." };
  } catch (error) {
    return fromError(error, "No se pudo dar de baja al cliente.");
  }
}

export async function reactivarPacienteAction(_prevState: PacienteActionState, formData: FormData): Promise<PacienteActionState> {
  try {
    await reactivarPaciente({ id: String(formData.get("id") ?? ""), motivo: String(formData.get("motivo") ?? "") });
    revalidatePath("/clientes");
    return { status: "success", message: "Cliente reactivado." };
  } catch (error) {
    return fromError(error, "No se pudo reactivar al cliente.");
  }
}
