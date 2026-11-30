import { describe, it, expect } from "vitest";
import { dec } from "@/shared/decimal";
import {
  relacionConcentracion,
  valorPotencia,
  formatPotencia,
  relacionConcentracionIngresada,
} from "@/shared/format/potencia";

describe("shared/format/potencia", () => {
  describe("relacionConcentracion", () => {
    it("returns null for null, undefined, and values <= 100", () => {
      expect(relacionConcentracion(null)).toBeNull();
      expect(relacionConcentracion(undefined)).toBeNull();
      expect(relacionConcentracion("100")).toBeNull();
      expect(relacionConcentracion("98")).toBeNull();
      expect(relacionConcentracion(dec("50"))).toBeNull();
    });

    it("formats extract ratios above 100", () => {
      expect(relacionConcentracion("300")).toBe("3:1");
      expect(relacionConcentracion("250")).toBe("2,5:1");
      expect(relacionConcentracion("1000")).toBe("10:1");
      expect(relacionConcentracion(dec("300"))).toBe("3:1");
    });
  });

  describe("valorPotencia", () => {
    it("formats purity percentages without extract ratio", () => {
      expect(valorPotencia(null)).toBe("100 %");
      expect(valorPotencia(undefined)).toBe("100 %");
      expect(valorPotencia("98")).toBe("98 %");
    });

    it("formats extract ratios with percentage in parentheses", () => {
      expect(valorPotencia("300")).toBe("3:1 (300 %)");
      expect(valorPotencia("250")).toBe("2,5:1 (250 %)");
      expect(valorPotencia("1000")).toBe("10:1 (1.000 %)");
    });
  });

  describe("formatPotencia", () => {
    it("prefixes Pureza for <= 100 or null and Concentración for > 100", () => {
      expect(formatPotencia(null)).toBe("Pureza 100 %");
      expect(formatPotencia("98")).toBe("Pureza 98 %");
      expect(formatPotencia("300")).toBe("Concentración 3:1 (300 %)");
    });
  });

  describe("relacionConcentracionIngresada", () => {
    it("returns the ratio when typed input is a number above 100", () => {
      expect(relacionConcentracionIngresada("300")).toBe("3:1");
      expect(relacionConcentracionIngresada("250")).toBe("2,5:1");
    });

    it("returns null for invalid, empty, or <= 100 inputs", () => {
      expect(relacionConcentracionIngresada("abc")).toBeNull();
      expect(relacionConcentracionIngresada("")).toBeNull();
      expect(relacionConcentracionIngresada(null)).toBeNull();
      expect(relacionConcentracionIngresada("80")).toBeNull();
      expect(relacionConcentracionIngresada("100")).toBeNull();
    });
  });
});
