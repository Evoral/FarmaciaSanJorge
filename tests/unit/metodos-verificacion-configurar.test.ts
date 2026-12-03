import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { AuthorizationError, DomainError, ValidationError } from "@/shared/errors";

const auditRecordMock = vi.fn(async (...args: unknown[]): Promise<undefined> => {
  void args;
  return undefined;
});
vi.mock("@/shared/audit", () => ({
  record: (...args: unknown[]) => auditRecordMock(...args),
  TipoAccion: new Proxy({}, { get: (_t, prop) => String(prop) }),
}));

const executeRawMock = vi.fn(async () => 1);
const findManyMock = vi.fn(async (): Promise<{ metodo: string }[]> => []);
const deleteManyMock = vi.fn(async () => ({ count: 0 }));
const createManyMock = vi.fn(async () => ({ count: 0 }));

vi.mock("@/shared/db/transaction", () => ({
  withTenantTransaction: vi.fn(async (_tenantId: string, fn: (tx: unknown) => unknown) =>
    fn({
      $executeRaw: executeRawMock,
      metodoVerificacionHabilitado: {
        findMany: findManyMock,
        deleteMany: deleteManyMock,
        createMany: createManyMock,
      },
    }),
  ),
}));

const { configurarMetodosVerificacionCommand } = await import(
  "@/modules/operadores/application/configurar-metodos-verificacion"
);

const TENANT_ID = "11111111-1111-1111-1111-111111111111";

function sessionCon(permisos: string[]): AuthenticatedSession {
  return {
    usuario: { id: "u-1", email: "admin@example.com", nombre: "Admin", apellido: "Test" },
    tenantId: TENANT_ID,
    sesionId: "s-1",
    permisos: new Set(permisos) as AuthenticatedSession["permisos"],
    reautenticadaEn: new Date(),
  };
}

beforeEach(() => {
  auditRecordMock.mockClear();
  executeRawMock.mockClear();
  findManyMock.mockReset().mockResolvedValue([]);
  deleteManyMock.mockClear();
  createManyMock.mockClear();
});

describe("configurarMetodosVerificacionCommand", () => {
  it("requires config.editar", async () => {
    await expect(
      configurarMetodosVerificacionCommand.execute({ metodos: ["HUELLA"] }, { session: sessionCon(["config.ver"]) }),
    ).rejects.toBeInstanceOf(AuthorizationError);
    expect(deleteManyMock).not.toHaveBeenCalled();
  });

  it("audits enabled set before and after when enabling HUELLA", async () => {
    const res = await configurarMetodosVerificacionCommand.execute(
      { metodos: ["HUELLA"] },
      { session: sessionCon(["config.editar"]) },
    );

    expect(res).toEqual({ metodos: ["HUELLA"] });
    expect(executeRawMock).toHaveBeenCalledTimes(1);
    expect(deleteManyMock).toHaveBeenCalledWith({ where: { tenantId: TENANT_ID } });
    expect(createManyMock).toHaveBeenCalledWith({ data: [{ tenantId: TENANT_ID, metodo: "HUELLA" }] });
    expect(auditRecordMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: TENANT_ID,
        entidad: "metodo_verificacion_habilitado",
        entidadId: TENANT_ID,
        accion: "MODIFICAR",
        valorAnterior: { metodos: [] },
        valorNuevo: { metodos: ["HUELLA"], activados: ["HUELLA"], desactivados: [] },
      }),
    );
  });

  it("audits enabled set before and after when disabling HUELLA", async () => {
    findManyMock.mockResolvedValueOnce([{ metodo: "HUELLA" }]);

    const res = await configurarMetodosVerificacionCommand.execute(
      { metodos: [] },
      { session: sessionCon(["config.editar"]) },
    );

    expect(res).toEqual({ metodos: [] });
    expect(deleteManyMock).toHaveBeenCalledWith({ where: { tenantId: TENANT_ID } });
    expect(createManyMock).not.toHaveBeenCalled();
    expect(auditRecordMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        valorAnterior: { metodos: ["HUELLA"] },
        valorNuevo: { metodos: [], activados: [], desactivados: ["HUELLA"] },
      }),
    );
  });

  it("rejects PIN as non-storable", async () => {
    await expect(
      configurarMetodosVerificacionCommand.execute({ metodos: ["PIN"] }, { session: sessionCon(["config.editar"]) }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(deleteManyMock).not.toHaveBeenCalled();
  });

  it.each(["NOPE", "constructor", "toString", "__proto__"])(
    "rejects unknown or inherited metodo name (%s)",
    async (metodo) => {
      await expect(
        configurarMetodosVerificacionCommand.execute({ metodos: [metodo] }, { session: sessionCon(["config.editar"]) }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(deleteManyMock).not.toHaveBeenCalled();
    },
  );

  it("rejects when there are no changes", async () => {
    findManyMock.mockResolvedValueOnce([{ metodo: "HUELLA" }]);

    await expect(
      configurarMetodosVerificacionCommand.execute({ metodos: ["HUELLA"] }, { session: sessionCon(["config.editar"]) }),
    ).rejects.toBeInstanceOf(DomainError);
    expect(deleteManyMock).not.toHaveBeenCalled();
  });
});
