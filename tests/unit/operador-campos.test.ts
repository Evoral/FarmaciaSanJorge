import { describe, it, expect } from "vitest";
import {
  CAMPOS_DE_OPERADOR,
  CLAVES_Y_CAMPOS_DE_PRUEBA,
  camposDeOperador,
  tocaCampoDeOperador,
} from "@/shared/auth/operador-campos";
import { REDACT_PATHS } from "@/shared/logging/logger";

describe("camposDeOperador", () => {
  it.each(["constructor", "toString", "__proto__", "NOPE"])(
    "returns the default method's fields without throwing for %s",
    (metodo) => {
      expect(camposDeOperador(metodo)).toEqual(["operadorPin"]);
    },
  );

  it("returns the method's own fields for HUELLA", () => {
    expect(camposDeOperador("HUELLA")).toEqual(["operadorHuella"]);
  });

  it("derives CAMPOS_DE_OPERADOR, CLAVES_Y_CAMPOS_DE_PRUEBA and logger redaction from the catalog", () => {
    expect(CAMPOS_DE_OPERADOR).toEqual(["operadorPin", "operadorHuella"]);
    expect(CLAVES_Y_CAMPOS_DE_PRUEBA).toEqual(["pin", "operadorPin", "huella", "operadorHuella"]);
    expect(tocaCampoDeOperador(["operadorHuella"])).toBe(true);
    expect(tocaCampoDeOperador(["otroCampo"])).toBe(false);
    expect(REDACT_PATHS).toContain("huella");
    expect(REDACT_PATHS).toContain("operadorHuella");
  });
});
