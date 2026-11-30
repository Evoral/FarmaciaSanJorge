/** Edits only contacto (openspec/specs/plataforma/spec.md P12): tenant datos belong to its Administrador. */
import { z } from "zod";
import { email, textoOpcional, uuid } from "@/shared/validation";
import { definePlataforma } from "./define-plataforma";
import { CONTACTO_NOMBRE_MAX, TELEFONO_MAX } from "../domain/farmacia";
import { editarContactoFarmacia as editarContactoDb } from "../infrastructure/plataforma-repository";

export const contactoInput = {
  contactoNombre: textoOpcional(CONTACTO_NOMBRE_MAX),
  contactoEmail: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), email.nullish()).transform((v) => v ?? null),
  contactoTelefono: textoOpcional(TELEFONO_MAX),
};

export const editarContactoFarmaciaCommand = definePlataforma({
  name: "plataforma.farmacias.contacto",
  input: z.object({ id: uuid, ...contactoInput }),
  handler: ({ tx, actor, input, meta }) =>
    editarContactoDb(tx, actor.tokenHash, input.id, { nombre: input.contactoNombre, email: input.contactoEmail, telefono: input.contactoTelefono }, meta),
});

export function editarContactoFarmacia(raw: Record<string, unknown>) {
  return editarContactoFarmaciaCommand.execute(raw);
}
