import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { DomainError, NotFoundError, ValidationError } from "@/shared/errors";

const auditRecordMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return undefined;
});
vi.mock("@/shared/audit", () => ({
  record: (...args: unknown[]) => auditRecordMock(...args),
}));

vi.mock("@/shared/db/transaction", () => ({
  withTenantTransaction: async (tenantId: string, fn: (tx: unknown) => unknown) => fn({ __fakeTx: true, tenantId }),
}));

const sessionHolder = { current: null as AuthenticatedSession | null };
vi.mock("@/shared/auth/session", () => ({
  requireSession: async () => sessionHolder.current,
  requireRecentReauth: vi.fn(),
}));

vi.mock("@/shared/auth/authorize", () => ({
  authorize: vi.fn(),
}));

const verifyPasswordMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return true;
});
const hashPasswordMock = vi.fn(async (plain: string) => `hashed:${plain}`);
vi.mock("@/modules/auth/domain/password", () => ({
  verifyPassword: (...args: unknown[]) => verifyPasswordMock(...args),
  hashPassword: (plain: string) => hashPasswordMock(plain),
}));

const loadUsuarioParaPasswordMock = vi.fn(async (...args: unknown[]): Promise<unknown> => {
  void args;
  return null;
});
const loadEsSoloAdministradorMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return false;
});
vi.mock("@/modules/auth/infrastructure/usuario-repository", () => ({
  loadUsuarioParaPassword: (...args: unknown[]) => loadUsuarioParaPasswordMock(...args),
  loadEsSoloAdministrador: (...args: unknown[]) => loadEsSoloAdministradorMock(...args),
}));

const upsertCredencialMock = vi.fn(async (...args: unknown[]) => {
  void args;
});
const listMetodosCredencialMock = vi.fn(async (...args: unknown[]): Promise<string[]> => {
  void args;
  return [];
});
const deleteCredencialMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return 1;
});
vi.mock("@/modules/auth/infrastructure/verificacion/credencial-operador-repository", () => ({
  upsertCredencialOperador: (...args: unknown[]) => upsertCredencialMock(...args),
  listMetodosCredencialUsuario: (...args: unknown[]) => listMetodosCredencialMock(...args),
  deleteCredencialOperador: (...args: unknown[]) => deleteCredencialMock(...args),
}));

const loadCredencialHashesDeOtrosMock = vi.fn(async (...args: unknown[]): Promise<string[]> => {
  void args;
  return [];
});
vi.mock("@/modules/auth/infrastructure/verificacion/fuente-credencial", () => ({
  loadCredencialHashesDeOperadores: vi.fn(async () => []),
  loadCredencialHashesDeOtros: (...args: unknown[]) => loadCredencialHashesDeOtrosMock(...args),
}));

const lockUsuarioMock = vi.fn(async (...args: unknown[]) => {
  void args;
});
vi.mock("@/modules/usuarios/infrastructure/admin-guard", () => ({
  lockUsuarioYAdministradoresActivos: (...args: unknown[]) => lockUsuarioMock(...args),
}));

const loadUsuarioParaRestablecerPinMock = vi.fn(async (...args: unknown[]): Promise<unknown> => {
  void args;
  return null;
});
vi.mock("@/modules/usuarios/infrastructure/usuario-repository", () => ({
  loadUsuarioParaRestablecerPin: (...args: unknown[]) => loadUsuarioParaRestablecerPinMock(...args),
}));

const { registrarCredencialOperadorCommand, metodosConCredencialQuery } = await import(
  "@/modules/auth/application/verificacion/credenciales-usuario"
);
const { eliminarCredencialOperadorCommand } = await import("@/modules/usuarios/application/eliminar-credencial-operador");

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USUARIO_ID = "22222222-2222-4222-a222-222222222222";
const OTRO_ID = "33333333-3333-4333-a333-333333333333";
const CODIGO = "H-884213-secreto";

const baseSession: AuthenticatedSession = {
  usuario: { id: USUARIO_ID, email: "u@example.com", nombre: "Ana", apellido: "Gómez" },
  tenantId: TENANT_ID,
  sesionId: "s1",
  permisos: new Set(["auth.password.cambiar", "usuarios.credencial.restablecer"]) as AuthenticatedSession["permisos"],
  reautenticadaEn: null,
};

beforeEach(() => {
  sessionHolder.current = baseSession;
  auditRecordMock.mockClear();
  verifyPasswordMock.mockReset().mockResolvedValue(true);
  hashPasswordMock.mockClear();
  loadUsuarioParaPasswordMock.mockReset().mockResolvedValue({
    id: USUARIO_ID,
    passwordHash: "pw-hash",
    esSector: false,
    pinHash: "pin-hash",
    debeCambiarPassword: false,
  });
  loadEsSoloAdministradorMock.mockReset().mockResolvedValue(false);
  upsertCredencialMock.mockReset().mockResolvedValue(undefined);
  listMetodosCredencialMock.mockReset().mockResolvedValue([]);
  deleteCredencialMock.mockReset().mockResolvedValue(1);
  loadCredencialHashesDeOtrosMock.mockReset().mockResolvedValue([]);
  lockUsuarioMock.mockReset().mockResolvedValue(undefined);
  loadUsuarioParaRestablecerPinMock.mockReset().mockResolvedValue({
    id: OTRO_ID,
    estado: "ACTIVO",
    esSector: false,
    soloAdministrador: false,
    tienePin: true,
    pinBloqueado: false,
  });
});

describe("registrarCredencialOperadorCommand", () => {
  it("hashes and upserts HUELLA without logging the code or hash", async () => {
    await registrarCredencialOperadorCommand.execute(
      { metodo: "HUELLA", passwordActual: "Clave-123", codigo: CODIGO },
      { session: baseSession },
    );

    expect(upsertCredencialMock).toHaveBeenCalledWith(expect.anything(), TENANT_ID, USUARIO_ID, "HUELLA", `hashed:${CODIGO}`, expect.any(Date));
    expect(auditRecordMock).toHaveBeenCalledTimes(1);
    const auditPayload = JSON.stringify(auditRecordMock.mock.calls[0]);
    expect(auditPayload).not.toContain(CODIGO);
    expect(auditPayload).not.toContain("hashed:");
    expect(auditPayload).toContain("Registro de huella de operador");
  });

  it("rejects wrong current password on field passwordActual", async () => {
    verifyPasswordMock.mockResolvedValue(false);

    const err = await registrarCredencialOperadorCommand
      .execute({ metodo: "HUELLA", passwordActual: "Mala", codigo: CODIGO }, { session: baseSession })
      .catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).fields).toEqual(["passwordActual"]);
  });

  it("rejects duplicate code on the method's proof key (huella)", async () => {
    loadCredencialHashesDeOtrosMock.mockResolvedValue(["other-hash"]);
    verifyPasswordMock.mockImplementation(async (hash: unknown) => hash === "pw-hash" || hash === "other-hash");

    const err = await registrarCredencialOperadorCommand
      .execute({ metodo: "HUELLA", passwordActual: "Clave-123", codigo: CODIGO }, { session: baseSession })
      .catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fields).toEqual(["huella"]);
  });

  it("rejects cuentas de sector", async () => {
    const sectorSession = { ...baseSession, sector: { permisosConPin: new Set() as AuthenticatedSession["permisos"], metodosHabilitados: new Set<"PIN" | "HUELLA">(["PIN"]) } };
    await expect(
      registrarCredencialOperadorCommand.execute({ metodo: "HUELLA", passwordActual: "Clave-123", codigo: CODIGO }, { session: sectorSession }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it.each(["PIN", "NOPE", "constructor", "__proto__"])(
    "rejects non-credential or unknown/inherited metodo (%s)",
    async (metodo) => {
      await expect(
        registrarCredencialOperadorCommand.execute(
          { metodo: metodo as never, passwordActual: "Clave-123", codigo: CODIGO },
          { session: baseSession },
        ),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(upsertCredencialMock).not.toHaveBeenCalled();
    },
  );
});

describe("metodosConCredencialQuery", () => {
  it("returns only catalog credential methods for the usuario", async () => {
    listMetodosCredencialMock.mockResolvedValue(["HUELLA", "PIN", "NOPE"]);
    await expect(metodosConCredencialQuery.execute({}, { session: baseSession })).resolves.toEqual(["HUELLA"]);

    listMetodosCredencialMock.mockResolvedValue([]);
    await expect(metodosConCredencialQuery.execute({}, { session: baseSession })).resolves.toEqual([]);
  });
});

describe("eliminarCredencialOperadorCommand", () => {
  it("deletes the usuario's credential via auth helper and audits without hashes", async () => {
    await eliminarCredencialOperadorCommand.execute({ usuarioId: OTRO_ID, metodo: "HUELLA" }, { session: baseSession });

    expect(deleteCredencialMock).toHaveBeenCalledWith(expect.anything(), TENANT_ID, OTRO_ID, "HUELLA");
    expect(auditRecordMock).toHaveBeenCalledTimes(1);
    expect(auditRecordMock.mock.calls[0]![1]).toMatchObject({
      entidad: "usuario",
      entidadId: OTRO_ID,
      accion: "RESTABLECER_CREDENCIAL",
      valorNuevo: { metodo: "HUELLA", estado: "eliminada" },
    });
  });

  it("rejects self-removal, missing usuario, or usuario without that credential", async () => {
    await expect(
      eliminarCredencialOperadorCommand.execute({ usuarioId: USUARIO_ID, metodo: "HUELLA" }, { session: baseSession }),
    ).rejects.toBeInstanceOf(DomainError);

    loadUsuarioParaRestablecerPinMock.mockResolvedValue(null);
    await expect(
      eliminarCredencialOperadorCommand.execute({ usuarioId: OTRO_ID, metodo: "HUELLA" }, { session: baseSession }),
    ).rejects.toBeInstanceOf(NotFoundError);

    loadUsuarioParaRestablecerPinMock.mockResolvedValue({
      id: OTRO_ID,
      estado: "ACTIVO",
      esSector: false,
      soloAdministrador: false,
      tienePin: true,
      pinBloqueado: false,
    });
    deleteCredencialMock.mockResolvedValue(0);
    await expect(
      eliminarCredencialOperadorCommand.execute({ usuarioId: OTRO_ID, metodo: "HUELLA" }, { session: baseSession }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it.each(["PIN", "NOPE", "constructor", "__proto__"])(
    "rejects non-credential or unknown/inherited metodo (%s)",
    async (metodo) => {
      await expect(
        eliminarCredencialOperadorCommand.execute({ usuarioId: OTRO_ID, metodo: metodo as never }, { session: baseSession }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(deleteCredencialMock).not.toHaveBeenCalled();
    },
  );
});
