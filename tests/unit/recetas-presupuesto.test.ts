/**
 * `recetas.presupuestar` (openspec/specs/presupuesto-receta/spec.md): the in-memory
 * ficha + cotización of an unsaved receta draft, through the REAL pipeline
 * and the REAL pure calculators, with only the loaders mocked (no DB).
 * Cases: normal price, parcial (CSP in cápsulas), informational faltante,
 * no price rule, invalid items reported as messages (not thrown), and
 * nothing written (INV-R02). Plus the pure helpers of domain/presupuesto.ts.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { AuthorizationError } from "@/shared/errors";

vi.mock("@/shared/audit", () => ({
  record: vi.fn(async () => undefined),
  TipoAccion: new Proxy({}, { get: (_t, prop) => String(prop) }),
}));
const FAKE_TX = { __fakeTx: true };
vi.mock("@/shared/db/transaction", () => ({
  withTenantTransaction: async (_tenantId: string, fn: (tx: unknown) => unknown) => fn(FAKE_TX),
}));
const requireSessionMock = vi.fn();
vi.mock("@/shared/auth/session", () => ({
  requireSession: (...args: unknown[]) => requireSessionMock(...args),
  requireRecentReauth: vi.fn(),
}));

const U_G = "a0000000-0000-4000-a000-000000000001";
const U_MG = "a0000000-0000-4000-a000-000000000002";
const D_UREA = "b0000000-0000-4000-a000-000000000001";
const D_MAZINDOL = "b0000000-0000-4000-a000-000000000002";
const D_LACTOSA = "b0000000-0000-4000-a000-000000000003";
const D_BAJA = "b0000000-0000-4000-a000-000000000004";
const D_SIN_PRECIO_1 = "b0000000-0000-4000-a000-000000000011";
const D_SIN_PRECIO_2 = "b0000000-0000-4000-a000-000000000012";

const fichaRepo = {
  getUnidadesBase: vi.fn(async () => ({ MASA: { id: U_G, tipoMagnitud: "MASA", factorABase: "1", simbolo: "g" } })),
  getParametrosPesaje: vi.fn(async () => ({ precisionBalanza: "0.001", excesoPesadaPorcentaje: "0" })),
  getUnidadesParaBorrador: vi.fn(async () => new Map([
    [U_G, { ref: { id: U_G, tipoMagnitud: "MASA", factorABase: "1" }, vigente: true }],
    [U_MG, { ref: { id: U_MG, tipoMagnitud: "MASA", factorABase: "0.001" }, vigente: true }],
  ])),
  getDrogasParaBorrador: vi.fn(async () => new Map([
    [D_UREA, { nombre: "Urea", vigente: true }],
    [D_MAZINDOL, { nombre: "Mazindol", vigente: true }],
    [D_LACTOSA, { nombre: "Lactosa", vigente: true }],
    [D_BAJA, { nombre: "Droga vieja", vigente: false }],
    [D_SIN_PRECIO_1, { nombre: "Droga Sin Costo", vigente: true }],
    [D_SIN_PRECIO_2, { nombre: "Droga Tambien Sin Costo", vigente: true }],
  ])),
  getSinonimosParaBorrador: vi.fn(async () => new Map()),
  insertFichaConLineas: vi.fn(),
};
vi.mock("@/modules/elaboracion/infrastructure/ficha-repository", () => ({
  insertFichaConLineas: fichaRepo.insertFichaConLineas,
}));
vi.mock("@/modules/elaboracion/infrastructure/referencias-repository", () => ({
  getUnidadesBase: fichaRepo.getUnidadesBase,
  getParametrosPesaje: fichaRepo.getParametrosPesaje,
  getUnidadesParaBorrador: fichaRepo.getUnidadesParaBorrador,
  getDrogasParaBorrador: fichaRepo.getDrogasParaBorrador,
  getSinonimosParaBorrador: fichaRepo.getSinonimosParaBorrador,
}));

const partidas = new Map<string, { id: string; cantidadDisponible: string; fechaVencimiento: string; fechaApertura: string | null; costoUnitario: string }[]>();
/** Each droga's unidad base (stock unit); a droga not listed is kept in g. */
const unidadesStock = new Map<string, { factorABase: string; tipoMagnitud: string }>();
const cotizacionRepo = {
  jornadaActualTenant: vi.fn(async () => "2026-09-30"),
  getPartidasElegiblesDeDroga: vi.fn(async (_tx: unknown, _tenant: unknown, drogaId: string) => partidas.get(drogaId) ?? []),
  getUnidadesBaseDeDrogas: vi.fn(
    async (_tx: unknown, _tenant: unknown, drogaIds: string[]) =>
      new Map(drogaIds.map((id) => [id, unidadesStock.get(id) ?? { factorABase: "1", tipoMagnitud: "MASA" }])),
  ),
  insertCotizacion: vi.fn(),
};
vi.mock("@/modules/precios/infrastructure/cotizacion-repository", () => cotizacionRepo);
// No droga has a fórmula: the cost fallback (R38) never applies here.
vi.mock("@/modules/drogas/application/formula-de-droga", () => ({ formulasDeDrogasEnTx: vi.fn(async () => new Map()) }));

type CostoProveedorCandidato = {
  id: string;
  drogaId: string;
  proveedorId: string;
  proveedorNombre: string;
  proveedorDeBaja: boolean;
  precioInformado: string;
  unidadPrecioSimbolo: string;
  costoUnitario: string;
  alicuotaIva: string;
  precioInformadoConIva: string;
  costoUnitarioConIva: string;
  fechaPrecio: string;
  vigenteDesde: Date;
};

const costosProveedor = new Map<string, CostoProveedorCandidato>();
vi.mock("@/modules/costos-proveedor/infrastructure/costos-queries", () => ({
  getCostosProveedorVigentesDeDrogas: vi.fn(async (_tx: unknown, _tenant: unknown, drogaIds: readonly string[]) =>
    drogaIds.flatMap((id) => {
      const c = costosProveedor.get(id);
      return c ? [c] : [];
    }),
  ),
}));

const getReglaVigente = vi.fn();
vi.mock("@/modules/precios/infrastructure/regla-precio-repository", () => ({ getReglaVigente: (...a: unknown[]) => getReglaVigente(...a) }));

const { presupuestarReceta, presupuestarRecetaQuery } = await import("@/modules/recetas/application/presupuestar-receta");
const { armarPresupuesto, itemsListosParaPresupuesto, presupuestoItemDesdeCotizacion, MENSAJE_SIN_REGLA_PRECIO } = await import(
  "@/modules/recetas/domain/presupuesto"
);
const { Decimal } = await import("@/shared/decimal");
import type { CotizacionCalculada } from "@/modules/precios/domain/calcular-cotizacion";

const SESSION_SOLO_CALCULAR: AuthenticatedSession = {
  usuario: { id: "u-1", email: "u@example.com", nombre: "N", apellido: "A" },
  tenantId: "11111111-1111-1111-1111-111111111111",
  sesionId: "s1",
  permisos: new Set(["cotizaciones.calcular"]) as AuthenticatedSession["permisos"],
  reautenticadaEn: new Date(),
};

const SESSION_SOLO_COSTO: AuthenticatedSession = {
  ...SESSION_SOLO_CALCULAR,
  permisos: new Set(["cotizaciones.costo.ver"]) as AuthenticatedSession["permisos"],
};

const SESSION_CON_COSTO: AuthenticatedSession = {
  ...SESSION_SOLO_CALCULAR,
  permisos: new Set(["cotizaciones.calcular", "cotizaciones.costo.ver"]) as AuthenticatedSession["permisos"],
};

const SESSION_SIN_PERMISOS: AuthenticatedSession = {
  ...SESSION_SOLO_CALCULAR,
  permisos: new Set() as AuthenticatedSession["permisos"],
};

const cremaUrea = {
  formaFarmaceutica: "CREMA" as const,
  cantidadUnidades: 1,
  fraccionDosisPorUnidad: "1",
  cantidadTotal: null,
  unidadTotalId: null,
  componentes: [{ drogaId: D_UREA, cantidad: "10", unidadMedidaId: U_G, modoExpresion: "TOTAL" as const, esPrincipioActivo: true }],
};

/** openspec/specs/ficha-tecnica/spec.md T3: cápsulas with a CSP excipiente -> manual enrase. */
const capsulasMazindol = {
  formaFarmaceutica: "CAPSULA" as const,
  cantidadUnidades: 30,
  fraccionDosisPorUnidad: "1",
  cantidadTotal: null,
  unidadTotalId: null,
  componentes: [
    { drogaId: D_MAZINDOL, cantidad: "3", unidadMedidaId: U_MG, modoExpresion: "POR_DOSIS", esPrincipioActivo: true },
    { drogaId: D_LACTOSA, cantidad: null, unidadMedidaId: U_G, modoExpresion: "CSP", esPrincipioActivo: false },
  ],
};

async function presupuestar(items: unknown[], session: AuthenticatedSession = SESSION_CON_COSTO) {
  return presupuestarRecetaQuery.execute({ items }, { session });
}

beforeEach(() => {
  requireSessionMock.mockReset().mockResolvedValue(SESSION_CON_COSTO);
  getReglaVigente.mockReset().mockResolvedValue({
    id: "r1",
    precioMinimo: "0",
    tramos: [{ costoHasta: null, margen: "50" }],
    vigenteDesde: new Date(),
    creadoPorNombre: "N",
    creadoPorApellido: "A",
  });
  partidas.clear();
  unidadesStock.clear();
  costosProveedor.clear();
  costosProveedor.set(D_UREA, {
    id: "cp-urea",
    drogaId: D_UREA,
    proveedorId: "prov-1",
    proveedorNombre: "Droguería Sur",
    proveedorDeBaja: false,
    precioInformado: "2000",
    unidadPrecioSimbolo: "kg",
    costoUnitario: "2",
    alicuotaIva: "0",
    precioInformadoConIva: "2000",
    costoUnitarioConIva: "2",
    fechaPrecio: "2026-06-01",
    vigenteDesde: new Date("2026-01-01"),
  });
  costosProveedor.set(D_MAZINDOL, {
    id: "cp-maz",
    drogaId: D_MAZINDOL,
    proveedorId: "prov-1",
    proveedorNombre: "Droguería Sur",
    proveedorDeBaja: false,
    precioInformado: "100000",
    unidadPrecioSimbolo: "kg",
    costoUnitario: "100",
    alicuotaIva: "0",
    precioInformadoConIva: "100000",
    costoUnitarioConIva: "100",
    fechaPrecio: "2026-06-01",
    vigenteDesde: new Date("2026-01-01"),
  });
  partidas.set(D_UREA, [{ id: "p-urea", cantidadDisponible: "100", fechaVencimiento: "2027-01-01", fechaApertura: null, costoUnitario: "2" }]);
  partidas.set(D_MAZINDOL, [{ id: "p-maz", cantidadDisponible: "1", fechaVencimiento: "2027-01-01", fechaApertura: null, costoUnitario: "100" }]);
  fichaRepo.insertFichaConLineas.mockClear();
  cotizacionRepo.insertCotizacion.mockClear();
});

describe("recetas.presupuestar", () => {
  it("a droga kept in mg is costed from the línea's g converted into mg: 10 g of urea = 10000 mg at $0.002/mg -> $20 cost", async () => {
    unidadesStock.set(D_UREA, { factorABase: "0.001", tipoMagnitud: "MASA" });
    const cpUrea = costosProveedor.get(D_UREA)!;
    costosProveedor.set(D_UREA, { ...cpUrea, costoUnitario: "0.002", costoUnitarioConIva: "0.002" });
    partidas.set(D_UREA, [{ id: "p-urea", cantidadDisponible: "15000", fechaVencimiento: "2027-01-01", fechaApertura: null, costoUnitario: "0.002" }]);
    const p = await presupuestar([cremaUrea, cremaUrea]);
    if (!p.ok) throw new Error("expected ok");
    expect(p.items[0]).toMatchObject({ ok: true, costoConIva: "20", esIncompleta: false });
    // 15000 mg = 15 g for two items of 10 g: the second misses 5 g, reported in g (the línea's unit).
    expect(p.items[1]).toMatchObject({ ok: true, costoConIva: "20", esIncompleta: false, faltantes: [{ drogaNombre: "Urea", cantidad: "5", unidadSimbolo: "g" }] });
  });

  it("prices a normal item: 10 g of urea at $2/g, margen 50% -> $30", async () => {
    const p = await presupuestar([cremaUrea]);
    expect(p).toEqual({
      ok: true,
      total: "30",
      totalCostoConIva: "20",
      totalCompleto: true,
      items: [
        {
          indice: 1,
          ok: true,
          precioFinal: "30",
          costoConIva: "20",
          esParcial: false,
          enraseManual: [],
          esIncompleta: false,
          faltantes: [],
          fuentes: [{ drogaNombre: "Urea", fuente: "PROVEEDOR", proveedorNombre: "Droguería Sur" }],
        },
      ],
      faltantesReceta: [],
    });
  });

  it("two items sharing a droga with stock for only one: both are fully costed, the second reports the faltante, and the receta-level warning appears", async () => {
    // 15 g of urea; each item needs 10 g.
    partidas.set(D_UREA, [{ id: "p-urea", cantidadDisponible: "15", fechaVencimiento: "2027-01-01", fechaApertura: null, costoUnitario: "2" }]);
    const p = await presupuestar([cremaUrea, cremaUrea]);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.items[0]).toMatchObject({ ok: true, esIncompleta: false, costoConIva: "20", precioFinal: "30", faltantes: [] });
    expect(p.items[1]).toMatchObject({ ok: true, esIncompleta: false, faltantes: [{ drogaNombre: "Urea", cantidad: "5", unidadSimbolo: "g" }], costoConIva: "20", precioFinal: "30" });
    expect(p.faltantesReceta).toEqual([
      {
        drogaNombre: "Urea",
        requerida: "20",
        disponible: "15",
        unidadSimbolo: "g",
        mensaje: "Falta stock de Urea para toda la receta: se necesitan 20 g y hay 15 g disponibles.",
      },
    ]);
  });

  it("two items sharing a droga with stock for both: no warning, both fully costed", async () => {
    partidas.set(D_UREA, [{ id: "p-urea", cantidadDisponible: "20", fechaVencimiento: "2027-01-01", fechaApertura: null, costoUnitario: "2" }]);
    const p = await presupuestar([cremaUrea, cremaUrea]);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.items.map((i) => i.ok && i.esIncompleta)).toEqual([false, false]);
    expect(p.faltantesReceta).toEqual([]);
    expect(p.total).toBe("60");
  });

  it("the cumulative split follows the same reparto: stock is consumed open-then-FEFO across items", async () => {
    partidas.set(D_UREA, [
      { id: "p-vence-antes", cantidadDisponible: "12", fechaVencimiento: "2026-12-01", fechaApertura: null, costoUnitario: "1" },
      { id: "p-vence-despues", cantidadDisponible: "5", fechaVencimiento: "2027-06-01", fechaApertura: null, costoUnitario: "3" },
    ]);
    const p = await presupuestar([cremaUrea, cremaUrea]);
    if (!p.ok) throw new Error(p.mensaje);
    // Both items cost $20 from costo de proveedor
    expect(p.items.map((i) => (i.ok ? i.costoConIva : null))).toEqual(["20", "20"]);
    // Total stock was 17 g for 20 g demand: item 1 takes 10 (2 left in first partida), item 2 takes 2 + 5 = 7 (faltante: 3)
    expect(p.items[0]).toMatchObject({ ok: true, faltantes: [] });
    expect(p.items[1]).toMatchObject({ ok: true, faltantes: [{ drogaNombre: "Urea", cantidad: "3", unidadSimbolo: "g" }] });
  });

  it("CSP in cápsulas is parcial: the excipiente is completed when preparing and priced at 0", async () => {
    const p = await presupuestar([capsulasMazindol]);
    if (!p.ok) throw new Error(p.mensaje);
    const [item] = p.items;
    // 3 mg x 30 = 0.09 g of mazindol at $100/g = $9; +50% = $13.5.
    expect(item).toMatchObject({ ok: true, esParcial: true, enraseManual: ["Lactosa"], costoConIva: "9", precioFinal: "13.5" });
  });

  it("not enough stock is priced with costo de proveedor, informational faltante recorded, esIncompleta false", async () => {
    partidas.set(D_UREA, [{ id: "p-urea", cantidadDisponible: "4", fechaVencimiento: "2027-01-01", fechaApertura: null, costoUnitario: "2" }]);
    const p = await presupuestar([cremaUrea]);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.items[0]).toMatchObject({ ok: true, esIncompleta: false, faltantes: [{ drogaNombre: "Urea", cantidad: "6", unidadSimbolo: "g" }], precioFinal: "30" });
  });

  it("each item is priced on its OWN cost: tramo and floor per item, not on the receta's total", async () => {
    // Each item costs $20 (10 g x $2): tramo "<= 30 -> +50%" for each, although the receta's $40 would be in "> 30 -> +10%".
    // Floor $35 raises each $30 item to $35.
    partidas.set(D_UREA, [{ id: "p-urea", cantidadDisponible: "100", fechaVencimiento: "2027-01-01", fechaApertura: null, costoUnitario: "2" }]);
    getReglaVigente.mockResolvedValue({
      id: "r2",
      precioMinimo: "35",
      tramos: [
        { costoHasta: "30", margen: "50" },
        { costoHasta: null, margen: "10" },
      ],
      vigenteDesde: new Date(),
      creadoPorNombre: "N",
      creadoPorApellido: "A",
    });
    const p = await presupuestar([cremaUrea, cremaUrea]);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.items.map((i) => (i.ok ? i.precioFinal : null))).toEqual(["35", "35"]);
    expect(p.total).toBe("70");
  });

  it("without a price rule: one clear message, nothing priced", async () => {
    getReglaVigente.mockResolvedValue(null);
    expect(await presupuestar([cremaUrea], SESSION_SOLO_CALCULAR)).toEqual({ ok: false, mensaje: expect.stringContaining("No hay regla de precios configurada") });
  });

  it("an invalid item gets a message instead of a price (not a throw); the others are still priced", async () => {
    const p = await presupuestar([{ ...cremaUrea, fraccionDosisPorUnidad: "2" }, cremaUrea, { ...cremaUrea, componentes: [{ ...cremaUrea.componentes[0], drogaId: D_BAJA }] }]);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.items[0]).toEqual({ indice: 1, ok: false, mensaje: "La fracción de dosis por unidad debe ser mayor que 0 y menor o igual a 1." });
    expect(p.items[1]).toMatchObject({ indice: 2, ok: true, precioFinal: "30" });
    expect(p.items[2]).toEqual({ indice: 3, ok: false, mensaje: "Una o más drogas o unidades del ítem no existen o están dadas de baja." });
    expect(p.total).toBe("30");
    expect(p.totalCompleto).toBe(false);
  });

  it("an item with a droga without costo de proveedor gets a message instead of a price, never the precio mínimo", async () => {
    getReglaVigente.mockResolvedValue({
      id: "r-min",
      precioMinimo: "5000",
      tramos: [{ costoHasta: null, margen: "50" }],
      vigenteDesde: new Date(),
      creadoPorNombre: "N",
      creadoPorApellido: "A",
    });
    const itemSinCosto = {
      formaFarmaceutica: "CREMA",
      cantidadUnidades: 1,
      fraccionDosisPorUnidad: "1",
      cantidadTotal: null,
      unidadTotalId: null,
      componentes: [{ drogaId: D_SIN_PRECIO_1, cantidad: "10", unidadMedidaId: U_G, modoExpresion: "TOTAL", esPrincipioActivo: true }],
    };
    const p = await presupuestar([itemSinCosto]);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.items[0]).toEqual({
      indice: 1,
      ok: false,
      mensaje: "No se puede dar el precio: Droga Sin Costo no tiene precio cargado en costos de proveedor.",
    });
    expect(p.total).toBe("0");
    expect(p.totalCompleto).toBe(false);
  });

  it("mixed item (one droga with costo, one without): item gets no price, total sums only priced items", async () => {
    const itemMixto = {
      formaFarmaceutica: "CREMA",
      cantidadUnidades: 1,
      fraccionDosisPorUnidad: "1",
      cantidadTotal: null,
      unidadTotalId: null,
      componentes: [
        { drogaId: D_UREA, cantidad: "10", unidadMedidaId: U_G, modoExpresion: "TOTAL", esPrincipioActivo: true },
        { drogaId: D_SIN_PRECIO_1, cantidad: "5", unidadMedidaId: U_G, modoExpresion: "TOTAL", esPrincipioActivo: true },
      ],
    };
    const p = await presupuestar([cremaUrea, itemMixto]);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.items[0]).toMatchObject({ indice: 1, ok: true, precioFinal: "30" });
    expect(p.items[1]).toEqual({
      indice: 2,
      ok: false,
      mensaje: "No se puede dar el precio: Droga Sin Costo no tiene precio cargado en costos de proveedor.",
    });
    expect(p.total).toBe("30");
    expect(p.totalCompleto).toBe(false);
  });

  it("several drogas without costo in the same item: message lists them in plural", async () => {
    const itemVariasSinCosto = {
      formaFarmaceutica: "CREMA",
      cantidadUnidades: 1,
      fraccionDosisPorUnidad: "1",
      cantidadTotal: null,
      unidadTotalId: null,
      componentes: [
        { drogaId: D_SIN_PRECIO_1, cantidad: "10", unidadMedidaId: U_G, modoExpresion: "TOTAL", esPrincipioActivo: true },
        { drogaId: D_SIN_PRECIO_2, cantidad: "5", unidadMedidaId: U_G, modoExpresion: "TOTAL", esPrincipioActivo: true },
      ],
    };
    const p = await presupuestar([itemVariasSinCosto]);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.items[0]).toEqual({
      indice: 1,
      ok: false,
      mensaje: "No se puede dar el precio: Droga Sin Costo, Droga Tambien Sin Costo no tienen precio cargado en costos de proveedor.",
    });
  });

  it("writes nothing: no ficha, no cotización (INV-R02)", async () => {
    await presupuestar([cremaUrea, capsulasMazindol]);
    expect(fichaRepo.insertFichaConLineas).not.toHaveBeenCalled();
    expect(cotizacionRepo.insertCotizacion).not.toHaveBeenCalled();
  });

  it("requires cotizaciones.calcular or cotizaciones.costo.ver", async () => {
    await expect(presupuestarRecetaQuery.execute({ items: [cremaUrea] }, { session: SESSION_SIN_PERMISOS })).rejects.toBeInstanceOf(
      AuthorizationError,
    );
  });
});

describe("presupuestarReceta usecase permission matrix and rule handling", () => {
  it("solo cotizaciones.calcular -> precio sin costo", async () => {
    requireSessionMock.mockResolvedValue(SESSION_SOLO_CALCULAR);
    const p = await presupuestarReceta({ items: [cremaUrea] });
    expect(p.ok).toBe(true);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.total).toBe("30");
    expect(p).not.toHaveProperty("totalCostoConIva");
    expect(p.items[0]).toHaveProperty("precioFinal", "30");
    expect(p.items[0]).not.toHaveProperty("costoConIva");
  });

  it("solo cotizaciones.costo.ver -> costo sin precio", async () => {
    requireSessionMock.mockResolvedValue(SESSION_SOLO_COSTO);
    const p = await presupuestarReceta({ items: [cremaUrea] });
    expect(p.ok).toBe(true);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p).not.toHaveProperty("total");
    expect(p.totalCostoConIva).toBe("20");
    expect(p.items[0]).not.toHaveProperty("precioFinal");
    expect(p.items[0]).toHaveProperty("costoConIva", "20");
  });

  it("ambos permisos -> tanto precio como costo", async () => {
    requireSessionMock.mockResolvedValue(SESSION_CON_COSTO);
    const p = await presupuestarReceta({ items: [cremaUrea] });
    expect(p.ok).toBe(true);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p.total).toBe("30");
    expect(p.totalCostoConIva).toBe("20");
    expect(p.items[0]).toHaveProperty("precioFinal", "30");
    expect(p.items[0]).toHaveProperty("costoConIva", "20");
  });

  it("ninguno de los permisos -> rechaza con AuthorizationError", async () => {
    requireSessionMock.mockResolvedValue(SESSION_SIN_PERMISOS);
    await expect(presupuestarReceta({ items: [cremaUrea] })).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("sin regla de precio vigente y solo cotizaciones.calcular -> ok:false con MENSAJE_SIN_REGLA_PRECIO", async () => {
    getReglaVigente.mockResolvedValue(null);
    requireSessionMock.mockResolvedValue(SESSION_SOLO_CALCULAR);
    const p = await presupuestarReceta({ items: [cremaUrea] });
    expect(p).toEqual({ ok: false, mensaje: MENSAJE_SIN_REGLA_PRECIO });
  });

  it("sin regla de precio vigente y con cotizaciones.costo.ver -> ok:true, costos, sin total y con sinReglaPrecio: true", async () => {
    getReglaVigente.mockResolvedValue(null);
    requireSessionMock.mockResolvedValue(SESSION_SOLO_COSTO);
    const p = await presupuestarReceta({ items: [cremaUrea] });
    expect(p.ok).toBe(true);
    if (!p.ok) throw new Error(p.mensaje);
    expect(p).not.toHaveProperty("total");
    expect(p.totalCostoConIva).toBe("20");
    expect(p.sinReglaPrecio).toBe(true);
    expect(p.items[0]).not.toHaveProperty("precioFinal");
    expect(p.items[0]).toHaveProperty("costoConIva", "20");
  });
});

describe("domain/presupuesto", () => {
  const cotizacionBase: CotizacionCalculada = {
    costoInsumos: new Decimal("100"),
    costoInsumosConIva: new Decimal("121"),
    margenAplicado: new Decimal("50"),
    tramoAplicado: 0,
    precioMinimoAplicado: false,
    precioFinal: new Decimal("181.5"),
    esParcial: false,
    esIncompleta: false,
    drogasSinPrecio: [],
    detalle: {
      lineas: [
        {
          drogaId: "d-1",
          drogaNombre: "Urea",
          unidadSimbolo: "g",
          orden: 0,
          cantidadRequerida: "10",
          subtotal: "100",
          fuente: "PROVEEDOR",
          esEnraseManual: false,
          faltante: null,
          partidas: [],
        },
      ],
    },
  };

  describe("presupuestoItemDesdeCotizacion", () => {
    it("incluirCosto: false e incluirPrecio: true -> precioFinal presente, costoConIva ausente (no solo undefined)", () => {
      const item = presupuestoItemDesdeCotizacion(1, cotizacionBase, { incluirPrecio: true, incluirCosto: false });
      expect(item.ok).toBe(true);
      if (!item.ok) throw new Error(item.mensaje);
      expect(item.precioFinal).toBe("181.5");
      expect(item).toHaveProperty("precioFinal");
      expect(item).not.toHaveProperty("costoConIva");
    });

    it("incluirCosto: true e incluirPrecio: false -> costoConIva presente, precioFinal ausente", () => {
      const item = presupuestoItemDesdeCotizacion(1, cotizacionBase, { incluirPrecio: false, incluirCosto: true });
      expect(item.ok).toBe(true);
      if (!item.ok) throw new Error(item.mensaje);
      expect(item.costoConIva).toBe("121");
      expect(item).toHaveProperty("costoConIva");
      expect(item).not.toHaveProperty("precioFinal");
    });

    it("incluirCosto: true e incluirPrecio: true -> ambos presentes", () => {
      const item = presupuestoItemDesdeCotizacion(1, cotizacionBase, { incluirPrecio: true, incluirCosto: true });
      expect(item.ok).toBe(true);
      if (!item.ok) throw new Error(item.mensaje);
      expect(item).toHaveProperty("precioFinal", "181.5");
      expect(item).toHaveProperty("costoConIva", "121");
    });

    it("incluirCosto: false e incluirPrecio: false -> ninguno presente", () => {
      const item = presupuestoItemDesdeCotizacion(1, cotizacionBase, { incluirPrecio: false, incluirCosto: false });
      expect(item.ok).toBe(true);
      if (!item.ok) throw new Error(item.mensaje);
      expect(item).not.toHaveProperty("precioFinal");
      expect(item).not.toHaveProperty("costoConIva");
    });

    it("costoConIva usa costoInsumosConIva (con IVA), nunca el neto costoInsumos", () => {
      const item = presupuestoItemDesdeCotizacion(1, cotizacionBase, { incluirPrecio: false, incluirCosto: true });
      expect(item.ok).toBe(true);
      if (!item.ok) throw new Error(item.mensaje);
      expect(item.costoConIva).toBe("121");
      expect(item.costoConIva).not.toBe("100");
    });

    it("un ítem con drogasSinPrecio devuelve ok:false con mensaje y sin costo ni precio", () => {
      const cotSinPrecio: CotizacionCalculada = {
        ...cotizacionBase,
        drogasSinPrecio: ["Droga Sin Costo"],
      };
      const item = presupuestoItemDesdeCotizacion(1, cotSinPrecio, { incluirPrecio: true, incluirCosto: true });
      expect(item.ok).toBe(false);
      expect(item).toEqual({
        indice: 1,
        ok: false,
        mensaje: expect.stringContaining("Droga Sin Costo"),
      });
      expect(item).not.toHaveProperty("precioFinal");
      expect(item).not.toHaveProperty("costoConIva");
    });
  });

  describe("armarPresupuesto", () => {
    it("totalCostoConIva suma solo los ítems ok", () => {
      const p = armarPresupuesto(
        [
          { indice: 1, ok: true, precioFinal: "10.5", costoConIva: "7", esParcial: false, enraseManual: [], esIncompleta: false, faltantes: [] },
          { indice: 2, ok: false, mensaje: "x" },
          { indice: 3, ok: true, precioFinal: "0.25", costoConIva: "1", esParcial: false, enraseManual: [], esIncompleta: false, faltantes: [] },
        ],
        [],
        { incluirPrecio: true, incluirCosto: true },
      );
      expect(p).toMatchObject({ ok: true, total: "10.75", totalCostoConIva: "8", totalCompleto: false });
    });

    it("con sinReglaPrecio: no hay total, sí hay totalCostoConIva, y está sinReglaPrecio: true", () => {
      const p = armarPresupuesto(
        [
          { indice: 1, ok: true, costoConIva: "7", esParcial: false, enraseManual: [], esIncompleta: false, faltantes: [] },
          { indice: 2, ok: true, costoConIva: "3", esParcial: false, enraseManual: [], esIncompleta: false, faltantes: [] },
        ],
        [],
        { incluirCosto: true, sinReglaPrecio: true },
      );
      expect(p.ok).toBe(true);
      if (!p.ok) throw new Error(p.mensaje);
      expect(p).not.toHaveProperty("total");
      expect(p.totalCostoConIva).toBe("10");
      expect(p.sinReglaPrecio).toBe(true);
      expect(p.totalCompleto).toBe(true);
    });

    it("totalCompleto es false si algún ítem falló", () => {
      const p = armarPresupuesto([
        { indice: 1, ok: true, costoConIva: "7", esParcial: false, enraseManual: [], esIncompleta: false, faltantes: [] },
        { indice: 2, ok: false, mensaje: "error" },
      ]);
      expect(p.ok).toBe(true);
      if (!p.ok) throw new Error(p.mensaje);
      expect(p.totalCompleto).toBe(false);
    });

    it("totalCompleto es true si todos los ítems fueron exitosos", () => {
      const p = armarPresupuesto([
        { indice: 1, ok: true, costoConIva: "7", esParcial: false, enraseManual: [], esIncompleta: false, faltantes: [] },
        { indice: 2, ok: true, costoConIva: "3", esParcial: false, enraseManual: [], esIncompleta: false, faltantes: [] },
      ]);
      expect(p.ok).toBe(true);
      if (!p.ok) throw new Error(p.mensaje);
      expect(p.totalCompleto).toBe(true);
    });
  });

  it("itemsListosParaPresupuesto: only a complete draft is priced", () => {
    const base = { cantidadUnidades: 1, fraccionDosisPorUnidad: "1", cantidadTotal: null, unidadTotalId: null };
    const comp = { drogaId: D_UREA, cantidad: "10", unidadMedidaId: U_G, modoExpresion: "TOTAL" as const };
    expect(itemsListosParaPresupuesto([{ ...base, componentes: [comp] }])).toBe(true);
    expect(itemsListosParaPresupuesto([{ ...base, componentes: [{ ...comp, modoExpresion: "CSP", cantidad: null }] }])).toBe(true);
    expect(itemsListosParaPresupuesto([])).toBe(false);
    expect(itemsListosParaPresupuesto([{ ...base, componentes: [{ ...comp, drogaId: "" }] }])).toBe(false);
    expect(itemsListosParaPresupuesto([{ ...base, componentes: [{ ...comp, unidadMedidaId: "" }] }])).toBe(false);
    expect(itemsListosParaPresupuesto([{ ...base, componentes: [{ ...comp, cantidad: "0" }] }])).toBe(false);
    expect(itemsListosParaPresupuesto([{ ...base, componentes: [{ ...comp, cantidad: "1.500" }] }])).toBe(false);
    expect(itemsListosParaPresupuesto([{ ...base, cantidadUnidades: Number.NaN, componentes: [comp] }])).toBe(false);
    expect(itemsListosParaPresupuesto([{ ...base, cantidadTotal: "30", componentes: [comp] }])).toBe(false); // total without its unit
  });
});
