import { describe, it, expect } from "vitest";
import { dec } from "@/shared/decimal";
import {
  relacionExtracto,
  valorPotencia,
  formatPotencia,
  relacionExtractoIngresada,
} from "@/shared/format/potencia";

describe("shared/format/potencia", () => {
  describe("relacionExtracto", () => {
    it("returns null for null, undefined, and values <= 100", () => {
      expect(relacionExtracto(null)).toBeNull();
      expect(relacionExtracto(undefined)).toBeNull();
      expect(relacionExtracto("100")).toBeNull();
      expect(relacionExtracto("98")).toBeNull();
      expect(relacionExtracto(dec("50"))).toBeNull();
    });

    it("formats extract ratios above 100", () => {
      expect(relacionExtracto("300")).toBe("3:1");
      expect(relacionExtracto("250")).toBe("2,5:1");
      expect(relacionExtracto("1000")).toBe("10:1");
      expect(relacionExtracto(dec("300"))).toBe("3:1");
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
    it("prefixes Pureza for <= 100 or null and Extracto for > 100", () => {
      expect(formatPotencia(null)).toBe("Pureza 100 %");
      expect(formatPotencia("98")).toBe("Pureza 98 %");
      expect(formatPotencia("300")).toBe("Extracto 3:1 (300 %)");
    });
  });

  describe("relacionExtractoIngresada", () => {
    it("returns the ratio when typed input is a number above 100", () => {
      expect(relacionExtractoIngresada("300")).toBe("3:1");
      expect(relacionExtractoIngresada("250")).toBe("2,5:1");
    });

    it("returns null for invalid, empty, or <= 100 inputs", () => {
      expect(relacionExtractoIngresada("abc")).toBeNull();
      expect(relacionExtractoIngresada("")).toBeNull();
      expect(relacionExtractoIngresada(null)).toBeNull();
      expect(relacionExtractoIngresada("80")).toBeNull();
      expect(relacionExtractoIngresada("100")).toBeNull();
    });
  });
});
