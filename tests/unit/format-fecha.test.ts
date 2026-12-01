import { describe, it, expect } from "vitest";
import { formatFechaHora } from "@/shared/format/fecha";

describe("formatFechaHora", () => {
  it("keeps a late-evening tenant timestamp on its local day instead of shifting to UTC next day", () => {
    // 23:45 in America/Argentina/Mendoza (UTC-3) is 02:45Z of the following day in UTC.
    const lateEvening = new Date("2026-12-01T02:45:00Z");
    expect(formatFechaHora(lateEvening, "America/Argentina/Mendoza")).toBe("30/11/2026 23:45");
  });
});
