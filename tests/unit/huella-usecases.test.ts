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
vi.mock("@/modules/auth/infrastructure/verificacion/credencial-operador-repository", () => ({
  upsertCredencialOperador: (...args: unknown[]) => upsertCredencialMock(...args),
  listMetodosCredencialUsuario: (...args: unknown[]) => listMetodosCredencialMock(...args),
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
const eliminarCredencialHuellaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return 1;
});
vi.mock("@/modules/usuarios/infrastructure/usuario-repository", () => ({
  loadUsuarioParaRestablecerPin: (...args: unknown[]) => loadUsuarioParaRestablecerPinMock(...args),
  eliminarCredencialHuellaDeUsuario: (...args: unknown[]) => eliminarCredencialHuellaMock(...args),
}));

const { registrarHuellaCommand } = await import("@/modules/auth/application/verificacion/registrar-huella");
const { getEstadoHuellaQuery } = await import("@/modules/auth/application/verificacion/estado-huella");
const { eliminarHuellaUsuarioCommand } = await import("@/modules/usuarios/application/eliminar-huella");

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
  eliminarCredencialHuellaMock.mockReset().mockResolvedValue(1);
});

describe("registrarHuellaCommand", () => {
  it("hashes and upserts huella without logging the code or hash", async () => {
    await registrarHuellaCommand.execute({ passwordActual: "Clave-123", huella: CODIGO }, { session: baseSession });

    expect(upsertCredencialMock).toHaveBeenCalledWith(expect.anything(), TENANT_ID, USUARIO_ID, "HUELLA", `hashed:${CODIGO}`, expect.any(Date));
    expect(auditRecordMock).toHaveBeenCalledTimes(1);
    const auditPayload = JSON.stringify(auditRecordMock.mock.calls[0]);
    expect(auditPayload).not.toContain(CODIGO);
    expect(auditPayload).not.toContain("hashed:");
  });

  it("rejects wrong current password on field passwordActual", async () => {
    verifyPasswordMock.mockResolvedValue(false);

    const err = await registrarHuellaCommand.execute({ passwordActual: "Mala", huella: CODIGO }, { session: baseSession }).catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).fields).toEqual(["passwordActual"]);
  });

  it("rejects duplicate huella code on field huella", async () => {
    loadCredencialHashesDeOtrosMock.mockResolvedValue(["other-hash"]);
    verifyPasswordMock.mockImplementation(async (hash: unknown) => hash === "pw-hash" || hash === "other-hash");

    const err = await registrarHuellaCommand.execute({ passwordActual: "Clave-123", huella: CODIGO }, { session: baseSession }).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fields).toEqual(["huella"]);
  });

  it("rejects cuentas de sector", async () => {
    const sectorSession = { ...baseSession, sector: { permisosConPin: new Set() as AuthenticatedSession["permisos"] } };
    await expect(registrarHuellaCommand.execute({ passwordActual: "Clave-123", huella: CODIGO }, { session: sectorSession })).rejects.toBeInstanceOf(DomainError);
  });
});

describe("getEstadoHuellaQuery", () => {
  it("returns whether HUELLA is enrolled", async () => {
    listMetodosCredencialMock.mockResolvedValue(["HUELLA"]);
    await expect(getEstadoHuellaQuery.execute({}, { session: baseSession })).resolves.toEqual({ tieneHuella: true });

    listMetodosCredencialMock.mockResolvedValue([]);
    await expect(getEstadoHuellaQuery.execute({}, { session: baseSession })).resolves.toEqual({ tieneHuella: false });
  });
});

describe("eliminarHuellaUsuarioCommand", () => {
  it("deletes the usuario's huella and audits without hashes", async () => {
    await eliminarHuellaUsuarioCommand.execute({ usuarioId: OTRO_ID }, { session: baseSession });

    expect(eliminarCredencialHuellaMock).toHaveBeenCalledWith(expect.anything(), TENANT_ID, OTRO_ID);
    expect(auditRecordMock).toHaveBeenCalledTimes(1);
    expect(auditRecordMock.mock.calls[0]![1]).toMatchObject({
      entidad: "usuario",
      entidadId: OTRO_ID,
      accion: "RESTABLECER_CREDENCIAL",
    });
  });

  it("rejects self-removal, missing usuario, or usuario without huella", async () => {
    await expect(eliminarHuellaUsuarioCommand.execute({ usuarioId: USUARIO_ID }, { session: baseSession })).rejects.toBeInstanceOf(DomainError);

    loadUsuarioParaRestablecerPinMock.mockResolvedValue(null);
    await expect(eliminarHuellaUsuarioCommand.execute({ usuarioId: OTRO_ID }, { session: baseSession })).rejects.toBeInstanceOf(NotFoundError);

    loadUsuarioParaRestablecerPinMock.mockResolvedValue({
      id: OTRO_ID,
      estado: "ACTIVO",
      esSector: false,
      soloAdministrador: false,
      tienePin: true,
      pinBloqueado: false,
    });
    eliminarCredencialHuellaMock.mockResolvedValue(0);
    await expect(eliminarHuellaUsuarioCommand.execute({ usuarioId: OTRO_ID }, { session: baseSession })).rejects.toBeInstanceOf(DomainError);
  });
});
