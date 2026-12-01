/**
 * Unit tests for `getConfirmacionEtiquetasRecetaQuery`
 * (openspec/specs/reserva-stock-preparacion/spec.md R26, openspec/specs/hoja-etiquetas/spec.md R14).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { NotFoundError } from "@/shared/errors";
import { mensajeItemsSinReserva } from "@/modules/preparaciones/domain/toma";

const {
  getRecetaDeTomaMock,
  getMesesVencimientoPreparadoMock,
  withTenantTransactionMock,
  auditRecordMock,
} = vi.hoisted(() => ({
  getRecetaDeTomaMock: vi.fn(),
  getMesesVencimientoPreparadoMock: vi.fn(),
  withTenantTransactionMock: vi.fn(async (_tenantId: string, fn: (tx: unknown) => unknown) =>
    fn({ __fakeTx: true }),
  ),
  auditRecordMock: vi.fn(async () => undefined),
}));

vi.mock("@/shared/audit", () => ({
  record: auditRecordMock,
  TipoAccion: new Proxy({}, { get: (_t, prop) => String(prop) }),
}));

vi.mock("@/shared/db/transaction", () => ({
  withTenantTransaction: (...args: [string, (tx: unknown) => unknown]) => withTenantTransactionMock(...args),
}));

vi.mock("@/shared/auth/session", () => ({
  requireSession: vi.fn(async () => {
    throw new Error("requireSession() unexpectedly called -- inject a session via execute(input, { session })");
  }),
  requireRecentReauth: vi.fn(),
}));

vi.mock("@/modules/preparaciones/infrastructure/toma-queries", () => ({
  getRecetaDeToma: getRecetaDeTomaMock,
}));

vi.mock("@/modules/preparaciones/infrastructure/preparacion-repository", () => ({
  getMesesVencimientoPreparado: getMesesVencimientoPreparadoMock,
}));

const { getConfirmacionEtiquetasRecetaQuery } = await import(
  "@/modules/preparaciones/application/get-confirmacion-etiquetas-receta"
);

const TENANT = "11111111-1111-4111-8111-111111111111";
const RECETA_ID = "22222222-2222-4222-8222-222222222222";

function fakeSession(permisos: string[] = ["preparaciones.confirmar"]): AuthenticatedSession {
  return {
    tenantId: TENANT,
    usuario: { id: "99999999-9999-4999-8999-999999999999", nombre: "Op", apellido: "Test", email: "op@test.com" },
    permisos: new Set(permisos),
  } as unknown as AuthenticatedSession;
}

function makeItem(overrides: {
  id?: string;
  descripcion?: string | null;
  formaFarmaceutica?: string;
  preparacion?: {
    id: string;
    estado: "INICIADA" | "CONFIRMADA";
    reservas: { partidaId: string }[];
    reservaAlcanza: boolean;
  } | null;
}) {
  return {
    id: overrides.id ?? "item-1",
    descripcion: overrides.descripcion !== undefined ? overrides.descripcion : "Crema base",
    formaFarmaceutica: overrides.formaFarmaceutica ?? "CREMA",
    preparacion: overrides.preparacion !== undefined ? overrides.preparacion : null,
  };
}

describe("getConfirmacionEtiquetasRecetaQuery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMesesVencimientoPreparadoMock.mockResolvedValue(6);
  });

  it("lists all RESERVADA items with reservaAlcanza=true, returns mesesVencimiento, and sets bloqueo to null", async () => {
    getRecetaDeTomaMock.mockResolvedValue({
      id: RECETA_ID,
      items: [
        makeItem({
          id: "item-1",
          descripcion: "Crema hidratante",
          formaFarmaceutica: "CREMA",
          preparacion: { id: "prep-1", estado: "INICIADA", reservas: [{ partidaId: "p-1" }], reservaAlcanza: true },
        }),
        makeItem({
          id: "item-2",
          descripcion: null,
          formaFarmaceutica: "CAPSULA",
          preparacion: { id: "prep-2", estado: "INICIADA", reservas: [{ partidaId: "p-2" }], reservaAlcanza: true },
        }),
      ],
    });

    const res = await getConfirmacionEtiquetasRecetaQuery.execute({ recetaId: RECETA_ID }, { session: fakeSession() });

    expect(res).toEqual({
      recetaId: RECETA_ID,
      items: [
        { preparacionId: "prep-1", numero: 1, nombre: "Crema hidratante", formaFarmaceutica: "CREMA" },
        { preparacionId: "prep-2", numero: 2, nombre: "Cápsula", formaFarmaceutica: "CAPSULA" },
      ],
      mesesVencimiento: 6,
      bloqueo: null,
    });
  });

  it("blocks with mensajeItemsSinReserva when an item has no reserva", async () => {
    getRecetaDeTomaMock.mockResolvedValue({
      id: RECETA_ID,
      items: [
        makeItem({
          id: "item-1",
          preparacion: { id: "prep-1", estado: "INICIADA", reservas: [{ partidaId: "p-1" }], reservaAlcanza: true },
        }),
        makeItem({
          id: "item-2",
          preparacion: null,
        }),
      ],
    });

    const res = await getConfirmacionEtiquetasRecetaQuery.execute({ recetaId: RECETA_ID }, { session: fakeSession() });

    expect(res.bloqueo).toBe(mensajeItemsSinReserva([2]));
  });

  it("blocks asking to recalculate reserva for a single RESERVADA item with reservaAlcanza=false", async () => {
    getRecetaDeTomaMock.mockResolvedValue({
      id: RECETA_ID,
      items: [
        makeItem({
          id: "item-1",
          preparacion: { id: "prep-1", estado: "INICIADA", reservas: [{ partidaId: "p-1" }], reservaAlcanza: false },
        }),
        makeItem({
          id: "item-2",
          preparacion: { id: "prep-2", estado: "INICIADA", reservas: [{ partidaId: "p-2" }], reservaAlcanza: true },
        }),
      ],
    });

    const res = await getConfirmacionEtiquetasRecetaQuery.execute({ recetaId: RECETA_ID }, { session: fakeSession() });

    expect(res.bloqueo).toBe("Recalculá la reserva del ítem 1 para imprimir las etiquetas.");
  });

  it("blocks with plural wording when two RESERVADA items have reservaAlcanza=false", async () => {
    getRecetaDeTomaMock.mockResolvedValue({
      id: RECETA_ID,
      items: [
        makeItem({
          id: "item-1",
          preparacion: { id: "prep-1", estado: "INICIADA", reservas: [{ partidaId: "p-1" }], reservaAlcanza: false },
        }),
        makeItem({
          id: "item-2",
          preparacion: { id: "prep-2", estado: "INICIADA", reservas: [{ partidaId: "p-2" }], reservaAlcanza: false },
        }),
      ],
    });

    const res = await getConfirmacionEtiquetasRecetaQuery.execute({ recetaId: RECETA_ID }, { session: fakeSession() });

    expect(res.bloqueo).toBe("Recalculá la reserva de los ítems 1, 2 para imprimir las etiquetas.");
  });

  it("blocks when there are no RESERVADA items at all", async () => {
    getRecetaDeTomaMock.mockResolvedValue({
      id: RECETA_ID,
      items: [
        makeItem({
          id: "item-1",
          preparacion: { id: "prep-1", estado: "CONFIRMADA", reservas: [], reservaAlcanza: true },
        }),
      ],
    });

    const res = await getConfirmacionEtiquetasRecetaQuery.execute({ recetaId: RECETA_ID }, { session: fakeSession() });

    expect(res.items).toEqual([]);
    expect(res.bloqueo).toBe("Esta receta no tiene ítems para confirmar.");
  });

  it("throws NotFoundError when getRecetaDeToma returns null", async () => {
    getRecetaDeTomaMock.mockResolvedValue(null);

    await expect(
      getConfirmacionEtiquetasRecetaQuery.execute({ recetaId: RECETA_ID }, { session: fakeSession() }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
