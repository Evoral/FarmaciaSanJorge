/**
 * Creates an ACTIVO usuario with a temporary password (openspec/specs/contrasena-temporal/spec.md)
 * or a cuenta de sector with a definitive password (openspec/specs/cuentas-de-sector/spec.md).
 * Uses manual `auditRecord` to emit one CREAR row plus one ASIGNAR_ROL row per initial role.
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { record as auditRecord } from "@/shared/audit";
import { ValidationError } from "@/shared/errors";
import { email as emailSchema, nonEmptyString, textoOpcional as textoOpcionalONull } from "@/shared/validation";
import { hashPassword } from "@/modules/auth/domain/password";
import { passwordTemporalFields, refinarPasswordTemporal } from "./password-temporal";
import { codigoRolAsignableSchema, ROLES_VEDADOS_A_SECTOR } from "../domain/roles";
import { identidadDeCuentaDeSector } from "../domain/cuenta-de-sector";
import { resolverRolesAAsignar } from "./roles-asignables";
import { existeEmail, existeDni, insertUsuario, insertUsuarioRol } from "../infrastructure/usuario-repository";
import { dniValido, MENSAJE_DNI_INVALIDO, normalizarDni } from "@/shared/validation/dni";

const textoOpcional = z.string().trim().optional();

const crearUsuarioInput = z
  .object({
    nombre: nonEmptyString,
    apellido: textoOpcional,
    email: emailSchema,
    dni: textoOpcional,
    numeroMatricula: textoOpcionalONull(100),
    roles: z
      .array(codigoRolAsignableSchema)
      .min(1, "Elegí al menos un rol.")
      .max(50)
      .transform((roles) => [...new Set(roles)]),
    esSector: z.boolean().default(false),
    ...passwordTemporalFields,
  })
  .superRefine((value, ctx) => {
    refinarPasswordTemporal(value, ctx, value.esSector);
    if (!value.esSector) {
      for (const campo of ["apellido", "dni"] as const) {
        if (!value[campo]) ctx.addIssue({ code: "custom", path: [campo], message: "Este campo no puede estar vacío." });
      }
      if (value.dni && !dniValido(normalizarDni(value.dni))) ctx.addIssue({ code: "custom", path: ["dni"], message: MENSAJE_DNI_INVALIDO });
    }
  })
  // Stored digits only so "12.345.678" and "12345678" collide on usuario_tenant_dni_key.
  .transform((value) => (value.esSector || !value.dni ? value : { ...value, dni: normalizarDni(value.dni) }));

export type CrearUsuarioInput = z.input<typeof crearUsuarioInput>;

export interface CrearUsuarioResult {
  usuarioId: string;
}

export const crearUsuarioCommand = defineCommand({
  name: "usuarios.crear",
  permiso: "usuarios.crear",
  input: crearUsuarioInput,
  audit: { skip: true, reason: "Audits one CREAR row plus one ASIGNAR_ROL row per initial role via manual auditRecord calls below (plan §9 M03 historia 2), not a single command-level entry." },
  handler: async ({ tx, session, input }) => {
    // Pre-checks avoid leaking which tenant owns a conflicting email; DB unique constraints remain the backstop.
    const identidad = input.esSector ? identidadDeCuentaDeSector(input.nombre) : { nombre: input.nombre, apellido: input.apellido ?? "", dni: input.dni ?? "" };
    if (!identidad) {
      throw new ValidationError("El nombre del sector debe tener al menos una letra o un número.", { fields: ["nombre"] });
    }
    const numeroMatricula = input.esSector ? null : (input.numeroMatricula ?? null);

    if (await existeEmail(tx, input.email)) {
      throw new ValidationError("Ya existe un usuario con ese email.");
    }
    if (await existeDni(tx, session.tenantId, identidad.dni)) {
      throw new ValidationError(input.esSector ? "Ya existe una cuenta de sector con ese nombre." : "Ya existe un usuario con ese DNI en esta farmacia.", {
        fields: [input.esSector ? "nombre" : "dni"],
      });
    }

    if (input.esSector && input.roles.some((rol) => ROLES_VEDADOS_A_SECTOR.includes(rol))) {
      throw new ValidationError("Una cuenta de sector no puede tener el rol Administrador ni el de Director Técnico.", { fields: ["roles"] });
    }

    await resolverRolesAAsignar(tx, session, input.roles);

    const passwordHash = await hashPassword(input.passwordTemporal);
    const nuevo = await insertUsuario(tx, {
      tenantId: session.tenantId,
      nombre: identidad.nombre,
      apellido: identidad.apellido,
      email: input.email,
      dni: identidad.dni,
      numeroMatricula,
      esSector: input.esSector,
      passwordHash,
      creadoPorId: session.usuario.id,
    });

    for (const rolCodigo of input.roles) {
      await insertUsuarioRol(tx, {
        tenantId: session.tenantId,
        usuarioId: nuevo.id,
        rolCodigo,
        asignadoPorId: session.usuario.id,
      });
    }

    await auditRecord(tx, {
      tenantId: session.tenantId,
      usuarioId: session.usuario.id,
      entidad: "usuario",
      entidadId: nuevo.id,
      accion: TipoAccion.CREAR,
      // Never audit the password or its hash.
      valorNuevo: { nombre: identidad.nombre, apellido: identidad.apellido, email: input.email, dni: identidad.dni, roles: input.roles, ...(input.esSector ? { esSector: true } : {}) },
    });
    for (const rolCodigo of input.roles) {
      await auditRecord(tx, {
        tenantId: session.tenantId,
        usuarioId: session.usuario.id,
        entidad: "usuario",
        entidadId: nuevo.id,
        accion: TipoAccion.ASIGNAR_ROL,
        valorNuevo: { rol: rolCodigo },
      });
    }

    return {
      output: { usuarioId: nuevo.id },
    };
  },
});

export async function crearUsuario(input: CrearUsuarioInput): Promise<CrearUsuarioResult> {
  return crearUsuarioCommand.execute(input);
}
