import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ValidationError } from "@/shared/errors";

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePathMock(...args) }));

const registrarCredencialMock = vi.fn(async (...args: unknown[]) => {
  void args;
});
vi.mock("@/modules/auth/application/verificacion/credenciales-usuario", () => ({
  registrarCredencialOperador: (...args: unknown[]) => registrarCredencialMock(...args),
}));
vi.mock("@/modules/auth/application/cambiar-password", () => ({ cambiarPassword: vi.fn() }));
vi.mock("@/modules/auth/application/configurar-pin", () => ({ configurarPin: vi.fn() }));

const eliminarCredencialMock = vi.fn(async (...args: unknown[]) => {
  void args;
});
vi.mock("@/modules/usuarios/application/eliminar-credencial-operador", () => ({
  eliminarCredencialOperador: (...args: unknown[]) => eliminarCredencialMock(...args),
}));
vi.mock("@/modules/usuarios/application/editar-usuario", () => ({}));
vi.mock("@/modules/usuarios/application/cambiar-roles", () => ({}));
vi.mock("@/modules/usuarios/application/suspender-usuario", () => ({}));
vi.mock("@/modules/usuarios/application/reactivar-usuario", () => ({}));
vi.mock("@/modules/usuarios/application/dar-de-baja-usuario", () => ({}));
vi.mock("@/modules/usuarios/application/restablecer-credencial", () => ({}));
vi.mock("@/modules/usuarios/application/restablecer-pin", () => ({}));

const { CodigoLectorInput } = await import("@/shared/ui/codigo-lector-input");
const { OperadorPrompt } = await import("@/modules/auth/ui/verificacion/dialogo-operador");
const { registrarCredencialOperadorAction } = await import("@/app/(app)/cuenta/actions");
const { eliminarCredencialOperadorAction } = await import("@/modules/usuarios/ui/actions");

function form(campos: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  revalidatePathMock.mockClear();
  registrarCredencialMock.mockReset().mockResolvedValue(undefined);
  eliminarCredencialMock.mockReset().mockResolvedValue(undefined);
});

describe("CodigoLectorInput", () => {
  it("renders masked text input opting out of password managers", () => {
    const html = renderToStaticMarkup(createElement(CodigoLectorInput, { id: "h", name: "huella" }));
    expect(html).toContain('type="text"');
    expect(html).toContain('autoComplete="off"');
    expect(html).toContain("data-1p-ignore");
    expect(html).toContain('data-lpignore="true"');
    expect(html).toContain("-webkit-text-security");
  });
});

describe("OperadorPrompt method selector", () => {
  it("hides the selector when only one method is offered", () => {
    const html = renderToStaticMarkup(createElement(OperadorPrompt, { metodos: ["PIN"], onConfirm: vi.fn(), onCancel: vi.fn() }));
    expect(html).not.toContain('aria-label="Método de verificación"');
    expect(html).toContain("Ingresá tu PIN");
  });

  it("shows the selector defaulting to PIN when PIN and HUELLA are offered", () => {
    const html = renderToStaticMarkup(createElement(OperadorPrompt, { metodos: ["PIN", "HUELLA"], onConfirm: vi.fn(), onCancel: vi.fn() }));
    expect(html).toContain('aria-label="Método de verificación"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Huella");
  });
});

describe("registrarCredencialOperadorAction and eliminarCredencialOperadorAction", () => {
  it("forwards fields without echoing the code in error state", async () => {
    registrarCredencialMock.mockRejectedValue(new ValidationError("Ese código no se puede usar. Probá con otro.", { fields: ["huella"] }));
    const estado = await registrarCredencialOperadorAction(
      { message: null, success: false },
      form({ metodo: "HUELLA", passwordActual: "pw", huella: "H-secret" }),
    );
    expect(estado).toEqual({ message: "Ese código no se puede usar. Probá con otro.", success: false, fields: ["huella"] });
    expect(JSON.stringify(estado)).not.toContain("H-secret");
  });

  it("rejects PIN or unknown methods before calling use cases", async () => {
    await expect(
      registrarCredencialOperadorAction({ message: null, success: false }, form({ metodo: "PIN", passwordActual: "pw", pin: "1234" })),
    ).resolves.toEqual({ message: "Método de verificación no admitido.", success: false });
    expect(registrarCredencialMock).not.toHaveBeenCalled();

    await expect(
      eliminarCredencialOperadorAction({ status: "idle" }, form({ usuarioId: "u-1", metodo: "constructor" })),
    ).resolves.toEqual({ status: "error", message: "Método de verificación no admitido." });
    expect(eliminarCredencialMock).not.toHaveBeenCalled();
  });

  it("eliminarCredencialOperadorAction calls eliminarCredencialOperador", async () => {
    const res = await eliminarCredencialOperadorAction({ status: "idle" }, form({ usuarioId: "u-1", metodo: "HUELLA" }));
    expect(eliminarCredencialMock).toHaveBeenCalledWith({ usuarioId: "u-1", metodo: "HUELLA" });
    expect(res).toEqual({ status: "success", message: "Huella eliminada." });
  });
});
