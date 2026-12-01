import { inflateSync } from "node:zlib";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { LineaParaPantalla } from "@/modules/preparaciones/infrastructure/confirmacion-repository";
import { buildFichaTecnicaPdf, type PesadaDeLineaImprimir } from "@/modules/elaboracion/infrastructure/ficha-pdf";
import type { FichaParaImprimir } from "@/modules/elaboracion/infrastructure/ficha-repository";

const {
  getFichaParaImprimirEnTxMock,
  getLineasParaPreparacionMock,
  getPreparacionVivaDeFichaMock,
  listEgresosDeLineasDePreparacionMock,
  listReservasDePreparacionMock,
  getPartidasFrescasMock,
  getBorradoresDeFichaMock,
  cargarPartidasPorDrogaMock,
  withTenantTransactionMock,
  auditRecordMock,
} = vi.hoisted(() => ({
  getFichaParaImprimirEnTxMock: vi.fn(),
  getLineasParaPreparacionMock: vi.fn(),
  getPreparacionVivaDeFichaMock: vi.fn(),
  listEgresosDeLineasDePreparacionMock: vi.fn(),
  listReservasDePreparacionMock: vi.fn(),
  getPartidasFrescasMock: vi.fn(),
  getBorradoresDeFichaMock: vi.fn(),
  cargarPartidasPorDrogaMock: vi.fn(),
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
    throw new Error("requireSession() unexpectedly called");
  }),
  requireRecentReauth: vi.fn(),
}));

vi.mock("@/modules/elaboracion/application/get-ficha-para-imprimir", () => ({
  getFichaParaImprimirEnTx: getFichaParaImprimirEnTxMock,
}));

vi.mock("@/modules/preparaciones/infrastructure/preparacion-repository", () => ({
  getPreparacionVivaDeFicha: getPreparacionVivaDeFichaMock,
}));

vi.mock("@/modules/preparaciones/infrastructure/borrador-repository", () => ({
  getBorradoresDeFicha: getBorradoresDeFichaMock,
}));

vi.mock("@/modules/preparaciones/infrastructure/confirmacion-repository", () => ({
  getLineasParaPreparacion: getLineasParaPreparacionMock,
  getPartidasFrescas: getPartidasFrescasMock,
  listEgresosDeLineasDePreparacion: listEgresosDeLineasDePreparacionMock,
}));

vi.mock("@/modules/preparaciones/infrastructure/reserva-repository", () => ({
  listReservasDePreparacion: listReservasDePreparacionMock,
}));

vi.mock("@/modules/preparaciones/application/partidas-para-pesar", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/preparaciones/application/partidas-para-pesar")>();
  return {
    ...actual,
    cargarPartidasPorDroga: cargarPartidasPorDrogaMock,
  };
});

const { textoFactorLote, getFichaYPesadaDeTomaEnTx } = await import(
  "@/modules/preparaciones/application/imprimir-ficha-de-toma"
);

function textoPdf(pdf: Buffer): string {
  const textos: string[] = [];
  for (const m of pdf.toString("latin1").matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try {
      const stream = inflateSync(Buffer.from(m[1]!, "latin1")).toString("latin1");
      // Decode PDFKit hex strings inside TJ/Tj arrays, ignoring kerning offsets.
      const decodificado = stream.replace(/<([0-9a-fA-F]+)>/g, (_, hex: string) => Buffer.from(hex, "hex").toString("latin1"));
      textos.push(decodificado);
    } catch {
      // Non-Flate stream
    }
  }
  return textos.join("\n");
}

const FICHA_BASE: FichaParaImprimir = {
  id: "ficha-1",
  version: 1,
  generadaEn: new Date("2026-11-25T10:00:00Z"),
  generadaPorNombre: "Operador Laboratorio",
  itemDescripcion: "Cápsulas Vitamina D3",
  formaFarmaceutica: "CAPSULA",
  cantidadUnidades: 30,
  cantidadTotal: null,
  unidadTotalSimbolo: null,
  recetaNumeroInterno: "42",
  pacienteNombre: "Juan",
  pacienteApellido: "Pérez",
  medicoNombre: "Ana",
  medicoApellido: "López",
  medicoMatricula: "MN-98765",
  tenantRazonSocial: "Farmacia San Jorge S.A.",
  tenantNombreFantasia: "Farmacia San Jorge",
  tenantCuit: "30-12345678-9",
  tenantDomicilio: "Av. San Martín 123",
  tenantMatriculaFarmacia: "F-1234",
  lineas: [
    {
      drogaNombre: "Vitamina D3",
      cantidadTeorica: "500000",
      excesoAplicado: "0",
      cantidadAPesar: "500000",
      unidadSimbolo: "U.I.",
      esEnraseManual: false,
      orden: 1,
      prescripcion: "500.000 U.I.",
    },
    {
      drogaNombre: "Droga Manual",
      cantidadTeorica: "100",
      excesoAplicado: "0",
      cantidadAPesar: "100",
      unidadSimbolo: "mg",
      esEnraseManual: false,
      orden: 2,
      prescripcion: "100 mg",
    },
  ],
  insumos: [],
};

describe("textoFactorLote", () => {
  it("formats actividad as U.I./g, potencia < 100 as %, and returns null at 100 % or undeclared", () => {
    expect(textoFactorLote(null, "100000")).toBe("100.000 U.I./g");
    expect(textoFactorLote("100", "40000")).toBe("40.000 U.I./g");
    expect(textoFactorLote("98", null)).toBe("98 %");
    expect(textoFactorLote("98.5", undefined)).toBe("98,5 %");
    expect(textoFactorLote("100", null)).toBeNull();
    expect(textoFactorLote("100.00", undefined)).toBeNull();
    expect(textoFactorLote(null, null)).toBeNull();
    expect(textoFactorLote(undefined, undefined)).toBeNull();
  });
});

describe("buildFichaTecnicaPdf with PesadaImprimir", () => {
  it("renders lot rows and 'Cantidad manual' when pesada is provided, and renders as before without one", async () => {
    const pdfSinPesada = await buildFichaTecnicaPdf(FICHA_BASE);
    const textoSinPesada = textoPdf(pdfSinPesada);
    expect(textoSinPesada).not.toContain("Lote A-1");
    expect(textoSinPesada).not.toContain("Cantidad manual");

    const pesada = new Map<number, PesadaDeLineaImprimir>([
      [
        1,
        {
          tipo: "LOTES",
          lotes: [
            { lote: "A-1", cantidad: "3", unidadSimbolo: "g", factor: "100.000 U.I./g" },
            { lote: "B-2", cantidad: "5", unidadSimbolo: "g", factor: "40.000 U.I./g" },
          ],
        },
      ],
      [2, { tipo: "MANUAL", cantidad: null, unidadSimbolo: "g" }],
    ]);

    const pdfConPesada = await buildFichaTecnicaPdf(FICHA_BASE, pesada);
    const textoConPesada = textoPdf(pdfConPesada).replace(/\]\s*TJ|\[\s*|<\s*|>\s*|\s+\d+\s+/g, (m) => (m.includes("TJ") ? "\n" : ""));

    expect(textoConPesada).toContain("Lote A-1 (100.000 U.I./g)");
    expect(textoConPesada).toContain("Lote B-2 (40.000 U.I./g)");
    expect(textoConPesada).toContain("(500.000 U.I.)");
    expect(textoConPesada).toContain("Cantidad manual");
    expect(textoConPesada).toContain("______ g");
  });
});

const TX = { __fakeTx: true } as never;
const TENANT = "11111111-1111-4111-8111-111111111111";
const FICHA_ID = "22222222-2222-4222-8222-222222222222";
const PREP_ID = "33333333-3333-4333-8333-333333333333";

const UNIDAD_GRAMO = { id: "u-g", codigo: "GRAMO", simbolo: "g", tipoMagnitud: "MASA", factorABase: "1" };
const UNIDAD_KG = { id: "u-kg", codigo: "KILOGRAMO", simbolo: "kg", tipoMagnitud: "MASA", factorABase: "1000" };

function makeEnraseLinea(overrides: Partial<LineaParaPantalla> = {}): LineaParaPantalla {
  return {
    id: "linea-enrase",
    drogaId: "droga-excipiente",
    drogaNombre: "Vaselina sólida",
    cantidadAPesar: null,
    unidadMedidaId: UNIDAD_GRAMO.id,
    unidadSimbolo: UNIDAD_GRAMO.simbolo,
    unidad: UNIDAD_GRAMO,
    unidadStock: UNIDAD_KG,
    esEnraseManual: true,
    cantidadPrescripta: null,
    orden: 3,
    seDosificaEnUi: false,
    ...overrides,
  };
}

describe("getFichaYPesadaDeTomaEnTx -- enrase manual", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getFichaParaImprimirEnTxMock.mockResolvedValue(FICHA_BASE);
    getPartidasFrescasMock.mockResolvedValue([]);
    cargarPartidasPorDrogaMock.mockResolvedValue({ jornada: "2026-12-01", diasAlerta: 30, porDroga: new Map() });
  });

  it("uses decimal sum of egresos and unidadStock.simbolo for CONFIRMADA, or null when no egresos exist", async () => {
    const enraseConEgresos = makeEnraseLinea({ id: "enrase-1", orden: 1 });
    const enraseSinEgresos = makeEnraseLinea({ id: "enrase-2", orden: 2 });
    getLineasParaPreparacionMock.mockResolvedValue([enraseConEgresos, enraseSinEgresos]);
    getPreparacionVivaDeFichaMock.mockResolvedValue({ id: PREP_ID, estado: "CONFIRMADA" });
    listEgresosDeLineasDePreparacionMock.mockResolvedValue([
      {
        lineaPesajeId: "enrase-1",
        lote: "L-1",
        cantidad: "12.5",
        unidadSimbolo: "kg",
        potenciaAplicada: "90",
        actividadAplicada: null,
        equivalenciaManual: false,
      },
      {
        lineaPesajeId: "enrase-1",
        lote: "L-2",
        cantidad: "7.5",
        unidadSimbolo: "kg",
        potenciaAplicada: "95",
        actividadAplicada: null,
        equivalenciaManual: false,
      },
    ]);

    const { pesada } = await getFichaYPesadaDeTomaEnTx(TX, TENANT, FICHA_ID);

    expect(pesada.get(1)).toEqual({ tipo: "MANUAL", cantidad: "20", unidadSimbolo: "kg", etiqueta: "Enrase" });
    expect(pesada.get(2)).toEqual({ tipo: "MANUAL", cantidad: null, unidadSimbolo: "kg", etiqueta: "Enrase" });
  });

  it("uses decimal sum of reservas and unidadStock.simbolo for INICIADA with reservas, or null when none", async () => {
    const enraseConReservas = makeEnraseLinea({ id: "enrase-1", orden: 1 });
    const enraseSinReservas = makeEnraseLinea({ id: "enrase-2", orden: 2 });
    getLineasParaPreparacionMock.mockResolvedValue([enraseConReservas, enraseSinReservas]);
    getPreparacionVivaDeFichaMock.mockResolvedValue({ id: PREP_ID, estado: "INICIADA" });
    listReservasDePreparacionMock.mockResolvedValue([
      { lineaPesajeId: "enrase-1", partidaId: "p-1", cantidad: "12.5", equivalenciaManual: false, cantidadManual: null },
      { lineaPesajeId: "enrase-1", partidaId: "p-2", cantidad: "7.5", equivalenciaManual: false, cantidadManual: null },
    ]);
    getPartidasFrescasMock.mockResolvedValue([
      { id: "p-1", lote: "L-1", potenciaDeclarada: "85", actividadDeclarada: null },
      { id: "p-2", lote: "L-2", potenciaDeclarada: "90", actividadDeclarada: null },
    ]);

    const { pesada } = await getFichaYPesadaDeTomaEnTx(TX, TENANT, FICHA_ID);

    expect(pesada.get(1)).toEqual({ tipo: "MANUAL", cantidad: "20", unidadSimbolo: "kg", etiqueta: "Enrase" });
    expect(pesada.get(2)).toEqual({ tipo: "MANUAL", cantidad: null, unidadSimbolo: "kg", etiqueta: "Enrase" });
  });

  it("uses borrador cantidadManual and linea.unidadSimbolo when there is no preparacion, or null when no borrador", async () => {
    const enraseConBorrador = makeEnraseLinea({ id: "enrase-1", orden: 1, unidadSimbolo: "g" });
    const enraseSinBorrador = makeEnraseLinea({ id: "enrase-2", orden: 2, unidadSimbolo: "ml" });
    getLineasParaPreparacionMock.mockResolvedValue([enraseConBorrador, enraseSinBorrador]);
    getPreparacionVivaDeFichaMock.mockResolvedValue(null);
    getBorradoresDeFichaMock.mockResolvedValue(
      new Map([["enrase-1", { partidaIds: ["p-1"], cantidadManual: "45.5" }]]),
    );

    const { pesada } = await getFichaYPesadaDeTomaEnTx(TX, TENANT, FICHA_ID);

    expect(pesada.get(1)).toEqual({ tipo: "MANUAL", cantidad: "45.5", unidadSimbolo: "g", etiqueta: "Enrase" });
    expect(pesada.get(2)).toEqual({ tipo: "MANUAL", cantidad: null, unidadSimbolo: "ml", etiqueta: "Enrase" });
  });

  it("never treats an enrase linea as a pesable linea (no LOTES entry even with cantidadAPesar and factor)", async () => {
    const enrase = makeEnraseLinea({
      id: "enrase-1",
      orden: 1,
      cantidadAPesar: "100",
      esEnraseManual: true,
    });
    getLineasParaPreparacionMock.mockResolvedValue([enrase]);
    getPreparacionVivaDeFichaMock.mockResolvedValue(null);
    getBorradoresDeFichaMock.mockResolvedValue(new Map());
    cargarPartidasPorDrogaMock.mockResolvedValue({
      jornada: "2026-12-01",
      diasAlerta: 30,
      porDroga: new Map([
        [
          "droga-excipiente",
          {
            consumo: [
              {
                id: "p-1",
                lote: "L-1",
                cantidadDisponible: "500",
                fechaVencimiento: "2028-01-01",
                fechaApertura: null,
                potenciaDeclarada: "80",
                actividadDeclarada: null,
              },
            ],
            vencidas: [],
          },
        ],
      ]),
    });

    const { pesada } = await getFichaYPesadaDeTomaEnTx(TX, TENANT, FICHA_ID);

    expect(pesada.get(1)).toEqual({ tipo: "MANUAL", cantidad: null, unidadSimbolo: "g", etiqueta: "Enrase" });
    expect(pesada.get(1)?.tipo).not.toBe("LOTES");
    expect(cargarPartidasPorDrogaMock).toHaveBeenCalledWith(TX, TENANT, []);
  });
});
