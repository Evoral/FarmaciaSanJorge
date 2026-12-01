import { describe, it, expect } from "vitest";
import { cantidadConSigno, signoMovimiento } from "@/modules/stock/domain/movimiento";

describe("signoMovimiento", () => {
  it.each(["INGRESO_COMPRA", "INGRESO_INICIAL", "INGRESO_ELABORACION", "CORRECCION_INICIAL_SUMA"])("%s adds stock", (tipo) => {
    expect(signoMovimiento(tipo)).toBe(1);
  });

  it.each(["EGRESO_PREPARACION", "EGRESO_ELABORACION", "AJUSTE", "CORRECCION_INICIAL_RESTA"])("%s subtracts stock", (tipo) => {
    expect(signoMovimiento(tipo)).toBe(-1);
  });
});

describe("cantidadConSigno", () => {
  it("negates egresos and keeps ingresos, with exact decimals", () => {
    expect(cantidadConSigno("AJUSTE", "0.125")).toBe("-0.125");
    expect(cantidadConSigno("INGRESO_COMPRA", "1000.5")).toBe("1000.5");
  });
});
