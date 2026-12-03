import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { validateCodigoHuella } from "@/modules/auth/domain/verificacion/metodos/huella";
import { OPERADOR_ELEGIBLE } from "@/modules/auth/infrastructure/verificacion/operador-elegible";

const auditRecordMock = vi.fn(async (...args: unknown[]): Promise<undefined> => {
  void args;
  return undefined;
});
vi.mock("@/shared/audit", () => ({
  record: (...args: unknown[]) => auditRecordMock(...args),
  TipoAccion: new Proxy({}, { get: (_t, prop) => String(prop) }),
}));

const verifyPasswordMock = vi.fn(async (hash: string, plain: string): Promise<boolean> => hash === `hash:${plain}`);
vi.mock("@/modules/auth/domain/password", () => ({
  verifyPassword: (hash: string, plain: string) => verifyPasswordMock(hash, plain),
  hashPassword: vi.fn(),
}));

const loadUsuarioConPermisosMock = vi.fn(async (...args: unknown[]): Promise<unknown> => {
  void args;
  return null;
});
vi.mock("@/modules/auth/infrastructure/session-repository", () => ({
  loadUsuarioConPermisos: (...args: unknown[]) => loadUsuarioConPermisosMock(...args),
}));

const { verificarOperadorEnTx, MENSAJE_OPERADOR_RECHAZADO } = await import("@/modules/auth/application/verificacion/verificar-operador");
const { loadCredencialHashesDeOperadores, loadCredencialHashesDeOtros } = await import(
  "@/modules/auth/infrastructure/verificacion/fuente-credencial"
);

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const SECTOR_ID = "22222222-2222-4222-a222-222222222222";
const ANA_ID = "33333333-3333-4333-a333-333333333333";
const BETO_ID = "44444444-4444-4444-a444-444444444444";
const CODIGO = "H-884213-secreto";

const findManyMock = vi.fn(async (...args: unknown[]): Promise<{ usuarioId: string; hash: string }[]> => {
  void args;
  return [];
});
const executeRawMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return 1;
});
const TX = {
  $executeRaw: (...args: unknown[]) => executeRawMock(...args),
  credencialOperador: { findMany: (...args: unknown[]) => findManyMock(...args) },
} as unknown as Prisma.TransactionClient;

const sector: AuthenticatedSession = {
  usuario: { id: SECTOR_ID, email: "laboratorio@example.com", nombre: "Laboratorio", apellido: "Fondo" },
  tenantId: TENANT_ID,
  sesionId: "sesion-sector",
  permisos: new Set(["preparaciones.confirmar"]) as AuthenticatedSession["permisos"],
  reautenticadaEn: null,
  sector: {
    permisosConPin: new Set(["preparaciones.confirmar"]) as AuthenticatedSession["permisos"],
    metodosHabilitados: new Set(["PIN", "HUELLA"]),
  },
};

function empleado(overrides: Record<string, unknown> = {}) {
  return {
    id: ANA_ID,
    tenantId: TENANT_ID,
    email: "ana@example.com",
    nombre: "Ana",
    apellido: "Gómez",
    estado: "ACTIVO",
    esSector: false,
    esTecnico: false,
    debeCambiarPassword: false,
    permisos: new Set(["preparaciones.confirmar"]),
    ...overrides,
  };
}

beforeEach(() => {
  auditRecordMock.mockClear();
  verifyPasswordMock.mockClear();
  loadUsuarioConPermisosMock.mockReset().mockResolvedValue(empleado());
  findManyMock.mockReset().mockResolvedValue([{ usuarioId: ANA_ID, hash: `hash:${CODIGO}` }]);
  executeRawMock.mockClear();
});

describe("validateCodigoHuella", () => {
  it("enforces min 6 and max 128 characters", () => {
    expect(validateCodigoHuella("")).toEqual(["Ingresá el código de la huella."]);
    expect(validateCodigoHuella("12345")).toEqual(["El código de la huella debe tener al menos 6 caracteres."]);
    expect(validateCodigoHuella("x".repeat(129))).toEqual(["El código de la huella no puede superar los 128 caracteres."]);
    expect(validateCodigoHuella(CODIGO)).toEqual([]);
  });
});

describe("verificarOperadorEnTx with HUELLA", () => {
  it("identifies a single eligible empleado and returns metodo HUELLA", async () => {
    const res = await verificarOperadorEnTx(TX, sector, { prueba: { metodo: "HUELLA", huella: CODIGO } });

    expect(res).toEqual({
      ok: true,
      metodo: "HUELLA",
      operador: { id: ANA_ID, email: "ana@example.com", nombre: "Ana", apellido: "Gómez", permisos: new Set(["preparaciones.confirmar"]) },
    });
    expect(auditRecordMock).not.toHaveBeenCalled();
  });

  it("treats a code shorter than 6 as NO_RECONOCIDA and audits without the code", async () => {
    const res = await verificarOperadorEnTx(TX, sector, { prueba: { metodo: "HUELLA", huella: "123" } });

    expect(res).toEqual({ ok: false, message: "La huella no corresponde a ningún empleado habilitado." });
    expect(findManyMock).not.toHaveBeenCalled();
    expect(auditRecordMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(auditRecordMock.mock.calls[0])).not.toContain("123");
  });

  it("rejects as AMBIGUA when two empleados match without exposing the code", async () => {
    findManyMock.mockResolvedValue([
      { usuarioId: ANA_ID, hash: `hash:${CODIGO}` },
      { usuarioId: BETO_ID, hash: `hash:${CODIGO}` },
    ]);

    const res = await verificarOperadorEnTx(TX, sector, { prueba: { metodo: "HUELLA", huella: CODIGO } });

    expect(res).toEqual({
      ok: false,
      message: "Esa huella la tiene más de un empleado. Volvé a enrolarla desde «Mi cuenta» para poder identificarte.",
    });
    expect(JSON.stringify(auditRecordMock.mock.calls[0])).not.toContain(CODIGO);
  });

  it("rejects a disabled method with the generic rejection and audits it", async () => {
    const soloPin: AuthenticatedSession = {
      ...sector,
      sector: {
        permisosConPin: new Set(["preparaciones.confirmar"]) as AuthenticatedSession["permisos"],
        metodosHabilitados: new Set(["PIN"]),
      },
    };
    const res = await verificarOperadorEnTx(TX, soloPin, { prueba: { metodo: "HUELLA", huella: CODIGO } });

    expect(res).toEqual({ ok: false, message: MENSAJE_OPERADOR_RECHAZADO });
    expect(findManyMock).not.toHaveBeenCalled();
    expect(loadUsuarioConPermisosMock).not.toHaveBeenCalled();
    expect(auditRecordMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(auditRecordMock.mock.calls[0])).not.toContain(CODIGO);
  });

  it.each(["NOPE", "constructor", "toString", "__proto__"])(
    "never resolves an unknown or inherited metodo name (%s)",
    async (metodo) => {
      const res = await verificarOperadorEnTx(TX, sector, { prueba: { metodo, huella: CODIGO } });

      expect(res).toEqual({ ok: false, message: MENSAJE_OPERADOR_RECHAZADO });
      expect(findManyMock).not.toHaveBeenCalled();
      expect(loadUsuarioConPermisosMock).not.toHaveBeenCalled();
    },
  );
});

describe("fuente-credencial", () => {
  it("filters candidates by OPERADOR_ELEGIBLE and locks hashesDeOtros per tenant + metodo", async () => {
    await loadCredencialHashesDeOperadores(TX, TENANT_ID, "HUELLA");
    expect(findManyMock).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, metodo: "HUELLA", usuario: { tenantId: TENANT_ID, ...OPERADOR_ELEGIBLE } },
      select: { usuarioId: true, hash: true },
    });

    await loadCredencialHashesDeOtros(TX, TENANT_ID, ANA_ID, "HUELLA");
    expect(executeRawMock).toHaveBeenCalledTimes(1);
    expect(findManyMock).toHaveBeenLastCalledWith({
      where: { tenantId: TENANT_ID, metodo: "HUELLA", usuarioId: { not: ANA_ID } },
      select: { hash: true },
    });
  });
});
