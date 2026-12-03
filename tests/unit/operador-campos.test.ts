import { describe, it, expect } from "vitest";
import { camposDeOperador } from "@/shared/auth/operador-campos";

describe("camposDeOperador", () => {
  it.each(["constructor", "toString", "__proto__", "NOPE"])(
    "returns the default method's fields without throwing for %s",
    (metodo) => {
      expect(camposDeOperador(metodo)).toEqual(["operadorPin"]);
    },
  );
});
