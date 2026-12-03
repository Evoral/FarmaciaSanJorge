import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ValidationError } from "@/shared/errors";

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePathMock(...args) }));

const registrarHuellaMock = vi.fn(async (...args: unknown[]) => {
  void args;
});
vi.mock("@/modules/auth/application/verificacion/registrar-huella", () => ({
  registrarHuella: (...args: unknown[]) => registrarHuellaMock(...args),
}));
vi.mock("@/modules/auth/application/cambiar-password", () => ({ cambiarPassword: vi.fn() }));
vi.mock("@/modules/auth/application/configurar-pin", () => ({ configurarPin: vi.fn() }));

const eliminarHuellaMock = vi.fn(async (...args: unknown[]) => {
  void args;
});
vi.mock("@/modules/usuarios/application/eliminar-huella", () => ({
  eliminarHuellaUsuario: (...args: unknown[]) => eliminarHuellaMock(...args),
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
const { registrarHuellaAction } = await import("@/app/(app)/cuenta/actions");
const { eliminarHuellaAction } = await import("@/modules/usuarios/ui/actions");

function form(campos: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  revalidatePathMock.mockClear();
  registrarHuellaMock.mockReset().mockResolvedValue(undefined);
  eliminarHuellaMock.mockReset().mockResolvedValue(undefined);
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

describe("registrarHuellaAction and eliminarHuellaAction", () => {
  it("forwards fields without echoing the code in error state", async () => {
    registrarHuellaMock.mockRejectedValue(new ValidationError("Ese código no se puede usar. Probá con otro.", { fields: ["huella"] }));
    const estado = await registrarHuellaAction({ message: null, success: false }, form({ passwordActual: "pw", huella: "H-secret" }));
    expect(estado).toEqual({ message: "Ese código no se puede usar. Probá con otro.", success: false, fields: ["huella"] });
    expect(JSON.stringify(estado)).not.toContain("H-secret");
  });

  it("eliminarHuellaAction calls eliminarHuellaUsuario", async () => {
    const res = await eliminarHuellaAction({ status: "idle" }, form({ usuarioId: "u-1" }));
    expect(eliminarHuellaMock).toHaveBeenCalledWith({ usuarioId: "u-1" });
    expect(res).toEqual({ status: "success", message: "Huella eliminada." });
  });
});
