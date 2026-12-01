/**
 * M3-discipline unit tests for FASE 8's write commands: lock BEFORE any
 * fresh read that a decision depends on (same discipline as
 * tests/unit/stock-m3-lock-order.test.ts). Also covers: `confirmarPreparacion`
 * maps a raw DB invariant error to a CLEAR SPANISH message (point 8.3's own
 * requirement), never the raw driver text. Mocked repository/tx, no DB --
 * tests/db covers the real SQL/trigger shape.
 *
 * Contract of openspec/specs/reserva-stock-preparacion/spec.md (R1, R19, R23): the partidas are chosen by the system (the
 * client sends no partidaIds), the order of every preparación command is preparación -> receta -> partidas, and a
 * preparación holding a reserva is refused by the plain descartar / confirmar commands.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthenticatedSession } from "@/shared/auth/session";
import { DomainError, NotFoundError } from "@/shared/errors";
import type { EstadoPreparacion, EstadoReceta } from "@/generated/prisma/enums";

vi.mock("@/shared/audit", () => ({
  record: vi.fn(async () => undefined),
  TipoAccion: new Proxy({}, { get: (_t, prop) => String(prop) }),
}));

const withTenantTransactionMock = vi.fn(async (tenantId: string, fn: (tx: unknown) => unknown) => fn({ __fakeTx: true, tenantId }));
vi.mock("@/shared/db/transaction", () => ({
  withTenantTransaction: (...args: [string, (tx: unknown) => unknown]) => withTenantTransactionMock(...args),
}));

vi.mock("@/shared/auth/session", () => ({
  requireSession: vi.fn(async () => {
    throw new Error("requireSession() unexpectedly called -- inject a session via execute(input, { session })");
  }),
  requireRecentReauth: vi.fn(),
}));

vi.mock("@/modules/elaboracion/application/estado-ficha", () => ({
  evaluarFichaDeItemEnTx: vi.fn(async () => ({ vigente: true })),
}));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const FICHA_ID = "22222222-2222-4222-a222-222222222222";
const PREPARACION_ID = "33333333-3333-4333-a333-333333333333";
const LINEA_ID = "44444444-4444-4444-a444-444444444444";
const PARTIDA_ID = "55555555-5555-4555-a555-555555555555";
const USUARIO_ID = "66666666-6666-4666-a666-666666666666";

function fakeSession(permiso: string): AuthenticatedSession {
  return {
    usuario: { id: USUARIO_ID, email: "u@example.com", nombre: "N", apellido: "A" },
    tenantId: TENANT_ID,
    sesionId: "s1",
    permisos: new Set([permiso]) as AuthenticatedSession["permisos"],
    reautenticadaEn: new Date(),
  };
}

const callOrder: string[] = [];

// ------------------------------------------------------------------------
// Shared mock surface for modules/preparaciones/infrastructure/* repositories
// ------------------------------------------------------------------------
const lockFichaTecnicaParaIniciarMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("lockFicha");
  return true;
});
const getFichaParaIniciarMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("readFicha");
  return { id: FICHA_ID, version: 1, itemRecetaId: "item-1", recetaId: "receta-1", recetaNumeroInterno: "1", recetaEstado: "PENDIENTE_PREPARACION" as const };
});
const getPreparacionActivaDeFichaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return null;
});
const insertPreparacionMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return { id: PREPARACION_ID };
});
const lockRecetaParaTransicionMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("lockReceta");
  return true;
});
const getTomaDeRecetaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("readToma");
  return { id: "receta-1", numeroInterno: "1", estado: "PENDIENTE_PREPARACION" as EstadoReceta, tomadaPorId: USUARIO_ID, tomadaPorNombre: "A, N", tomadaEn: new Date(), zonaHoraria: "America/Argentina/Buenos_Aires" };
});
const lockItemRecetaParaReservaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("lockItem");
  return true;
});
const getPreparacionVivaDeItemMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return null;
});
const listReservasDePreparacionMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("listReservas");
  return [] as unknown[];
});
const getUltimaFichaDeItemMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return { id: FICHA_ID, version: 1 };
});
const getRecetaEstadoMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return "PENDIENTE_PREPARACION" as EstadoReceta;
});
const updateRecetaEstadoMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return undefined;
});
const todosLosItemsConfirmadosMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return false;
});

const lockPreparacionParaAccionMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("lockPreparacion");
  return true;
});
const getPreparacionParaAccionMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("readPreparacion");
  return { id: PREPARACION_ID, fichaTecnicaId: FICHA_ID, itemRecetaId: "item-1", estado: "INICIADA" as EstadoPreparacion };
});
const updatePreparacionDescartadaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return undefined;
});
const updatePreparacionConfirmadaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return undefined;
});

const jornadaActualTenantMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return "2026-06-15";
});
const getMesesVencimientoPreparadoMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return 3;
});
const existeCierreParaJornadaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return false;
});
const getLineasParaPreparacionMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return [
    { id: LINEA_ID, drogaId: "droga-1", drogaNombre: "Droga X", cantidadAPesar: "10", unidadMedidaId: "u1", unidadSimbolo: "g", unidad: { factorABase: "1", tipoMagnitud: "MASA" }, unidadStock: { id: "u1", simbolo: "g", factorABase: "1", tipoMagnitud: "MASA" }, esEnraseManual: false, cantidadPrescripta: null, orden: 0 },
  ];
});
const listPartidasElegiblesDrogaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return [{ id: PARTIDA_ID, lote: "L1", cantidadDisponible: "100", fechaVencimiento: "2099-12-31", fechaApertura: null }];
});
const lockPartidasParaConfirmacionMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("lockPartidas");
  return [PARTIDA_ID];
});
const getPartidasFrescasMock = vi.fn(async (...args: unknown[]) => {
  void args;
  callOrder.push("readPartidasFrescas");
  return [{ id: PARTIDA_ID, drogaId: "droga-1", lote: "L1", cantidadDisponible: "100", fechaVencimiento: "2099-12-31", fechaApertura: null }];
});
const insertEgresoPreparacionMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return { id: "mov-1" };
});
const getDrogaTipoControlMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return { tipoControl: "NINGUNO", nombre: "Droga X", unidadBaseId: "u1" };
});
const getFechaActivacionContralorMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return null;
});
const insertAsientoRecetarioMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return { id: "asiento-1", numeroCorrelativo: "1" };
});
const insertAsientoContralorEgresoMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return { id: "contralor-1" };
});
const listItemIdsDeRecetaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return ["item-1"] as string[];
});
const listPreparacionesVivasDeItemsMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return [{ id: PREPARACION_ID, itemRecetaId: "item-1", estado: "INICIADA", etiquetaId: null }] as { id: string; itemRecetaId: string; estado: string; etiquetaId: string | null }[];
});
const getAsientoSistemaDeRecetaMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return null as { numeroCorrelativo: string } | null;
});
const getRecetaContextoAsientoMock = vi.fn(async (...args: unknown[]) => {
  void args;
  return {
    recetaId: "receta-1",
    pacienteNombre: "Juan",
    pacienteApellido: "Pérez",
    medicoNombre: "Ana",
    medicoApellido: "Gómez",
    medicoMatricula: "MAT-1",
  };
});

vi.mock("@/modules/preparaciones/infrastructure/preparacion-repository", () => ({
  lockFichaTecnicaParaIniciar: (...args: unknown[]) => lockFichaTecnicaParaIniciarMock(...args),
  getFichaParaIniciar: (...args: unknown[]) => getFichaParaIniciarMock(...args),
  getPreparacionActivaDeFicha: (...args: unknown[]) => getPreparacionActivaDeFichaMock(...args),
  insertPreparacion: (...args: unknown[]) => insertPreparacionMock(...args),
  lockRecetaParaTransicion: (...args: unknown[]) => lockRecetaParaTransicionMock(...args),
  getTomaDeReceta: (...args: unknown[]) => getTomaDeRecetaMock(...args),
  setTomaDeReceta: vi.fn(async () => undefined),
  lockItemRecetaParaReserva: (...args: unknown[]) => lockItemRecetaParaReservaMock(...args),
  getPreparacionVivaDeItem: (...args: unknown[]) => getPreparacionVivaDeItemMock(...args),
  getUltimaFichaDeItem: (...args: unknown[]) => getUltimaFichaDeItemMock(...args),
  getRecetaEstado: (...args: unknown[]) => getRecetaEstadoMock(...args),
  updateRecetaEstado: (...args: unknown[]) => updateRecetaEstadoMock(...args),
  todosLosItemsConfirmados: (...args: unknown[]) => todosLosItemsConfirmadosMock(...args),
  lockPreparacionParaAccion: (...args: unknown[]) => lockPreparacionParaAccionMock(...args),
  getPreparacionParaAccion: (...args: unknown[]) => getPreparacionParaAccionMock(...args),
  updatePreparacionDescartada: (...args: unknown[]) => updatePreparacionDescartadaMock(...args),
  jornadaActualTenant: (...args: unknown[]) => jornadaActualTenantMock(...args),
  getMesesVencimientoPreparado: (...args: unknown[]) => getMesesVencimientoPreparadoMock(...args),
  listItemIdsDeReceta: (...args: unknown[]) => listItemIdsDeRecetaMock(...args),
  listPreparacionesVivasDeItems: (...args: unknown[]) => listPreparacionesVivasDeItemsMock(...args),
}));

vi.mock("@/modules/preparaciones/infrastructure/confirmacion-repository", () => ({
  updatePreparacionConfirmada: (...args: unknown[]) => updatePreparacionConfirmadaMock(...args),
  existeCierreParaJornada: (...args: unknown[]) => existeCierreParaJornadaMock(...args),
  getLineasParaPreparacion: (...args: unknown[]) => getLineasParaPreparacionMock(...args),
  listPartidasElegiblesDroga: (...args: unknown[]) => listPartidasElegiblesDrogaMock(...args),
  lockPartidasParaConfirmacion: (...args: unknown[]) => lockPartidasParaConfirmacionMock(...args),
  getPartidasFrescas: (...args: unknown[]) => getPartidasFrescasMock(...args),
  insertEgresoPreparacion: (...args: unknown[]) => insertEgresoPreparacionMock(...args),
  getDrogaTipoControl: (...args: unknown[]) => getDrogaTipoControlMock(...args),
  // Pesada real (migration 0088): the repository's own defaults.
  getParametrosPesadaReal: vi.fn(async () => ({ precisionBalanza: "0.001", toleranciaPorcentaje: "5" })),
  insertPesadaReal: vi.fn(async () => undefined),
}));

vi.mock("@/modules/preparaciones/infrastructure/reserva-repository", () => ({
  listReservasDePreparacion: (...args: unknown[]) => listReservasDePreparacionMock(...args),
  deleteReservasDePreparacion: vi.fn(async () => 0),
}));

vi.mock("@/modules/preparaciones/infrastructure/asiento-repository", () => ({
  getFechaActivacionContralor: (...args: unknown[]) => getFechaActivacionContralorMock(...args),
  insertAsientoRecetario: (...args: unknown[]) => insertAsientoRecetarioMock(...args),
  insertAsientoContralorEgreso: (...args: unknown[]) => insertAsientoContralorEgresoMock(...args),
  getRecetaContextoAsiento: (...args: unknown[]) => getRecetaContextoAsientoMock(...args),
  getAsientoSistemaDeReceta: (...args: unknown[]) => getAsientoSistemaDeRecetaMock(...args),
  // The fórmula de la prescripción: the ítem as prescribed plus the excipiente used (migration 0083).
  getItemPrescriptoDePreparacion: vi.fn(async () => ({
    formaFarmaceutica: "CAPSULA",
    cantidadUnidades: 60,
    fraccionDosisPorUnidad: "1",
    cantidadTotal: null,
    unidadTotalSimbolo: null,
    componentes: [{ drogaNombre: "Droga X", cantidad: "10", unidadSimbolo: "mg", modoExpresion: "POR_DOSIS", esPrincipioActivo: true }],
    excipiente: "Ludipress",
  })),
}));

vi.mock("@/modules/preparaciones/infrastructure/insumos-repository", () => ({
  // No structured excipiente (migration 0092): the confirmation consumes no excipiente stock.
  getExcipienteDePreparacion: vi.fn(async () => null),
  // No material / insumos adicionales (migration 0110).
  listInsumosDePreparacion: vi.fn(async () => []),
}));

const { iniciarPreparacionCommand } = await import("@/modules/preparaciones/application/iniciar-preparacion");
const { descartarPreparacionCommand } = await import("@/modules/preparaciones/application/descartar-preparacion");
const { confirmarPreparacionCommand } = await import("@/modules/preparaciones/application/confirmar-preparacion");

beforeEach(() => {
  callOrder.length = 0;
  vi.clearAllMocks();
  lockFichaTecnicaParaIniciarMock.mockImplementation(async () => {
    callOrder.push("lockFicha");
    return true;
  });
  getFichaParaIniciarMock.mockImplementation(async () => {
    callOrder.push("readFicha");
    return { id: FICHA_ID, version: 1, itemRecetaId: "item-1", recetaId: "receta-1", recetaNumeroInterno: "1", recetaEstado: "PENDIENTE_PREPARACION" as const };
  });
  getPreparacionActivaDeFichaMock.mockResolvedValue(null);
  getPreparacionVivaDeItemMock.mockResolvedValue(null);
  insertPreparacionMock.mockResolvedValue({ id: PREPARACION_ID });
  lockRecetaParaTransicionMock.mockImplementation(async () => {
    callOrder.push("lockReceta");
    return true;
  });
  getTomaDeRecetaMock.mockImplementation(async () => {
    callOrder.push("readToma");
    return { id: "receta-1", numeroInterno: "1", estado: "PENDIENTE_PREPARACION" as EstadoReceta, tomadaPorId: USUARIO_ID, tomadaPorNombre: "A, N", tomadaEn: new Date(), zonaHoraria: "America/Argentina/Buenos_Aires" };
  });
  lockItemRecetaParaReservaMock.mockImplementation(async () => {
    callOrder.push("lockItem");
    return true;
  });
  listReservasDePreparacionMock.mockImplementation(async () => {
    callOrder.push("listReservas");
    return [];
  });
  getUltimaFichaDeItemMock.mockResolvedValue({ id: FICHA_ID, version: 1 });
  getRecetaEstadoMock.mockResolvedValue("PENDIENTE_PREPARACION" as EstadoReceta);
  updateRecetaEstadoMock.mockResolvedValue(undefined);
  todosLosItemsConfirmadosMock.mockResolvedValue(false);

  lockPreparacionParaAccionMock.mockImplementation(async () => {
    callOrder.push("lockPreparacion");
    return true;
  });
  getPreparacionParaAccionMock.mockImplementation(async () => {
    callOrder.push("readPreparacion");
    return { id: PREPARACION_ID, fichaTecnicaId: FICHA_ID, itemRecetaId: "item-1", estado: "INICIADA" as const };
  });
  updatePreparacionDescartadaMock.mockResolvedValue(undefined);
  updatePreparacionConfirmadaMock.mockResolvedValue(undefined);

  jornadaActualTenantMock.mockResolvedValue("2026-06-15");
  getMesesVencimientoPreparadoMock.mockResolvedValue(3);
  existeCierreParaJornadaMock.mockResolvedValue(false);
  getLineasParaPreparacionMock.mockResolvedValue([
    { id: LINEA_ID, drogaId: "droga-1", drogaNombre: "Droga X", cantidadAPesar: "10", unidadMedidaId: "u1", unidadSimbolo: "g", unidad: { factorABase: "1", tipoMagnitud: "MASA" }, unidadStock: { id: "u1", simbolo: "g", factorABase: "1", tipoMagnitud: "MASA" }, esEnraseManual: false, cantidadPrescripta: null, orden: 0 },
  ]);
  listPartidasElegiblesDrogaMock.mockResolvedValue([{ id: PARTIDA_ID, lote: "L1", cantidadDisponible: "100", fechaVencimiento: "2099-12-31", fechaApertura: null }]);
  lockPartidasParaConfirmacionMock.mockImplementation(async () => {
    callOrder.push("lockPartidas");
    return [PARTIDA_ID];
  });
  getPartidasFrescasMock.mockImplementation(async () => {
    callOrder.push("readPartidasFrescas");
    return [{ id: PARTIDA_ID, drogaId: "droga-1", lote: "L1", cantidadDisponible: "100", fechaVencimiento: "2099-12-31", fechaApertura: null }];
  });
  insertEgresoPreparacionMock.mockResolvedValue({ id: "mov-1" });
  getDrogaTipoControlMock.mockResolvedValue({ tipoControl: "NINGUNO", nombre: "Droga X", unidadBaseId: "u1" });
  getFechaActivacionContralorMock.mockResolvedValue(null);
  insertAsientoRecetarioMock.mockResolvedValue({ id: "asiento-1", numeroCorrelativo: "1" });
  insertAsientoContralorEgresoMock.mockResolvedValue({ id: "contralor-1" });
  listItemIdsDeRecetaMock.mockResolvedValue(["item-1"]);
  listPreparacionesVivasDeItemsMock.mockResolvedValue([{ id: PREPARACION_ID, itemRecetaId: "item-1", estado: "INICIADA", etiquetaId: null }]);
  getAsientoSistemaDeRecetaMock.mockResolvedValue(null);
  getRecetaContextoAsientoMock.mockResolvedValue({
    recetaId: "receta-1",
    pacienteNombre: "Juan",
    pacienteApellido: "Pérez",
    medicoNombre: "Ana",
    medicoApellido: "Gómez",
    medicoMatricula: "MAT-1",
  });
});

describe("iniciar-preparacion: lock BEFORE reading the ficha's current state", () => {
  it("locks the ficha, then reads it", async () => {
    await iniciarPreparacionCommand.execute({ fichaTecnicaId: FICHA_ID }, { session: fakeSession("preparaciones.iniciar") });
    expect(callOrder.slice(0, 2)).toEqual(["lockFicha", "readFicha"]);
  });

  it("locks the receta BEFORE re-reading its estado/toma, then locks the ítem (R23)", async () => {
    await iniciarPreparacionCommand.execute({ fichaTecnicaId: FICHA_ID }, { session: fakeSession("preparaciones.iniciar") });
    expect(callOrder).toEqual(["lockFicha", "readFicha", "lockReceta", "readToma", "lockItem"]);
  });

  it("404s when the locked receta does not exist -- never reads its toma nor inserts afterward", async () => {
    lockRecetaParaTransicionMock.mockImplementationOnce(async () => {
      callOrder.push("lockReceta");
      return false;
    });
    let caught: unknown;
    try {
      await iniciarPreparacionCommand.execute({ fichaTecnicaId: FICHA_ID }, { session: fakeSession("preparaciones.iniciar") });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(getTomaDeRecetaMock).not.toHaveBeenCalled();
    expect(insertPreparacionMock).not.toHaveBeenCalled();
  });

  it("404s when the locked ficha does not exist -- never reads afterward", async () => {
    lockFichaTecnicaParaIniciarMock.mockImplementationOnce(async () => {
      callOrder.push("lockFicha");
      return false;
    });
    let caught: unknown;
    try {
      await iniciarPreparacionCommand.execute({ fichaTecnicaId: FICHA_ID }, { session: fakeSession("preparaciones.iniciar") });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(getFichaParaIniciarMock).not.toHaveBeenCalled();
  });
});

describe("descartar-preparacion: lock BEFORE reading the preparación's current state", () => {
  it("locks, then reads, then rejects a non-INICIADA preparación", async () => {
    getPreparacionParaAccionMock.mockImplementationOnce(async () => {
      callOrder.push("readPreparacion");
      return { id: PREPARACION_ID, fichaTecnicaId: FICHA_ID, itemRecetaId: "item-1", estado: "CONFIRMADA" as const };
    });
    let caught: unknown;
    try {
      await descartarPreparacionCommand.execute({ preparacionId: PREPARACION_ID, motivo: "Motivo" }, { session: fakeSession("preparaciones.descartar") });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DomainError);
    // The command locks and checks the reservas under that lock; descartarPreparacionEnTx re-locks (same tx) and reads.
    expect(callOrder).toEqual(["lockPreparacion", "listReservas", "lockPreparacion", "readPreparacion"]);
    expect(updatePreparacionDescartadaMock).not.toHaveBeenCalled();
  });

  it("succeeds for an INICIADA preparación", async () => {
    await descartarPreparacionCommand.execute({ preparacionId: PREPARACION_ID, motivo: "Motivo" }, { session: fakeSession("preparaciones.descartar") });
    expect(callOrder).toEqual(["lockPreparacion", "listReservas", "lockPreparacion", "readPreparacion"]);
    expect(updatePreparacionDescartadaMock).toHaveBeenCalledTimes(1);
  });

  it("refuses a preparación that holds a reserva de stock (released only by \"Liberar reserva\"), never reading it", async () => {
    listReservasDePreparacionMock.mockImplementationOnce(async () => {
      callOrder.push("listReservas");
      return [{ lineaPesajeId: LINEA_ID, partidaId: PARTIDA_ID, cantidad: "10", cantidadManual: null, motivoAperturaAdicional: null }];
    });
    let caught: unknown;
    try {
      await descartarPreparacionCommand.execute({ preparacionId: PREPARACION_ID, motivo: "Motivo" }, { session: fakeSession("preparaciones.descartar") });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as Error).message).toContain("reservado");
    expect(callOrder).toEqual(["lockPreparacion", "listReservas"]);
    expect(updatePreparacionDescartadaMock).not.toHaveBeenCalled();
  });
});

describe("confirmar-preparacion: lock ordering (preparación, receta, then partidas)", () => {
  it("locks the preparación, reads it, locks the receta, THEN locks every candidate partida, THEN reads their fresh balances", async () => {
    await confirmarPreparacionCommand.execute({ preparacionId: PREPARACION_ID }, { session: fakeSession("preparaciones.confirmar") });
    // The command locks and checks the reservas under that lock, then locks the receta for the D8 rule;
    // confirmarPreparacionEnTx re-locks both (same tx) and reads.
    expect(callOrder).toEqual([
      "lockPreparacion",
      "listReservas",
      "readPreparacion",
      "lockReceta",
      "lockPreparacion",
      "readPreparacion",
      "lockReceta",
      "lockPartidas",
      "readPartidasFrescas",
    ]);
  });

  it("D8: writes ONE por-receta asiento with this preparación (receta id, fórmula without the \"Ítem N: \" label, orden from 1), after confirming it", async () => {
    listItemIdsDeRecetaMock.mockResolvedValueOnce(["item-0", "item-1"]);
    listPreparacionesVivasDeItemsMock.mockResolvedValueOnce([
      { id: "prep-0", itemRecetaId: "item-0", estado: "CONFIRMADA", etiquetaId: "et-0" },
      { id: PREPARACION_ID, itemRecetaId: "item-1", estado: "INICIADA", etiquetaId: null },
    ]);
    const resultado = await confirmarPreparacionCommand.execute({ preparacionId: PREPARACION_ID }, { session: fakeSession("preparaciones.confirmar") });

    expect(insertAsientoRecetarioMock).toHaveBeenCalledTimes(1);
    const asiento = insertAsientoRecetarioMock.mock.calls[0]![1] as Record<string, unknown>;
    expect(asiento).toMatchObject({
      recetaId: "receta-1",
      preparaciones: [{ preparacionId: PREPARACION_ID, orden: 1 }],
      pacienteTexto: "Pérez, Juan",
      formulaTexto: "Droga X 10 mg; Ludipress c.s.p. — 60 Cápsulas",
      detalles: [{ lineaPesajeId: LINEA_ID, descripcion: "Droga X", cantidad: "10", unidadTexto: "g", orden: 1 }],
    });
    expect(asiento).not.toHaveProperty("preparacionId");
    expect(updatePreparacionConfirmadaMock.mock.invocationCallOrder[0]!).toBeLessThan(insertAsientoRecetarioMock.mock.invocationCallOrder[0]!);
    expect(resultado).toMatchObject({ id: PREPARACION_ID, asientoId: "asiento-1", numeroCorrelativo: "1" });
  });

  it("D8: refuses while another ítem of the receta is not CONFIRMADA, before touching partidas", async () => {
    listItemIdsDeRecetaMock.mockResolvedValueOnce(["item-1", "item-2"]);
    let caught: unknown;
    try {
      await confirmarPreparacionCommand.execute({ preparacionId: PREPARACION_ID }, { session: fakeSession("preparaciones.confirmar") });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as Error).message).toBe("Esta receta tiene varios ítems: se registran juntos en el libro desde la toma (Imprimir etiquetas).");
    expect(lockPartidasParaConfirmacionMock).not.toHaveBeenCalled();
    expect(insertAsientoRecetarioMock).not.toHaveBeenCalled();
  });

  it("D8: refuses when the receta already has its por-receta asiento (INV-L24 pre-check)", async () => {
    getAsientoSistemaDeRecetaMock.mockResolvedValueOnce({ numeroCorrelativo: "12" });
    await expect(confirmarPreparacionCommand.execute({ preparacionId: PREPARACION_ID }, { session: fakeSession("preparaciones.confirmar") })).rejects.toThrow(
      "asiento Nº 12",
    );
    expect(insertAsientoRecetarioMock).not.toHaveBeenCalled();
  });

  it("refuses a preparación that holds a reserva de stock (confirmed only by \"Imprimir etiquetas\"), before touching partidas", async () => {
    listReservasDePreparacionMock.mockImplementationOnce(async () => {
      callOrder.push("listReservas");
      return [{ lineaPesajeId: LINEA_ID, partidaId: PARTIDA_ID, cantidad: "10", cantidadManual: null, motivoAperturaAdicional: null }];
    });
    let caught: unknown;
    try {
      await confirmarPreparacionCommand.execute({ preparacionId: PREPARACION_ID }, { session: fakeSession("preparaciones.confirmar") });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as Error).message).toContain("reservado");
    expect(lockPartidasParaConfirmacionMock).not.toHaveBeenCalled();
  });

  it("preparada_por_id is the SESSION user, never client input (INV-P06)", async () => {
    await confirmarPreparacionCommand.execute(
      { preparacionId: PREPARACION_ID },
      { session: fakeSession("preparaciones.confirmar") },
    );
    expect(updatePreparacionConfirmadaMock).toHaveBeenCalledWith(expect.anything(), TENANT_ID, PREPARACION_ID, USUARIO_ID, expect.any(String), "ESTANDAR");
  });

  it("snapshots fecha_vencimiento = the confirmation's jornada + meses_vencimiento_preparado, in the same UPDATE", async () => {
    // jornada 2026-06-15 (mocked) + 3 months (mocked parameter).
    await confirmarPreparacionCommand.execute(
      { preparacionId: PREPARACION_ID },
      { session: fakeSession("preparaciones.confirmar") },
    );
    expect(updatePreparacionConfirmadaMock).toHaveBeenCalledWith(expect.anything(), TENANT_ID, PREPARACION_ID, USUARIO_ID, "2026-09-15", "ESTANDAR");

    getMesesVencimientoPreparadoMock.mockResolvedValueOnce(6);
    jornadaActualTenantMock.mockResolvedValue("2026-08-31");
    updatePreparacionConfirmadaMock.mockClear();
    await confirmarPreparacionCommand.execute(
      { preparacionId: PREPARACION_ID },
      { session: fakeSession("preparaciones.confirmar") },
    );
    expect(updatePreparacionConfirmadaMock).toHaveBeenCalledWith(expect.anything(), TENANT_ID, PREPARACION_ID, USUARIO_ID, "2027-02-28", "ESTANDAR");
  });

  it("rejects a non-INICIADA preparación with a clear message, before touching partidas", async () => {
    // Read twice: by the command (D8 rule, skipped for a non-INICIADA one) and by confirmarPreparacionEnTx.
    getPreparacionParaAccionMock.mockImplementation(async () => {
      callOrder.push("readPreparacion");
      return { id: PREPARACION_ID, fichaTecnicaId: FICHA_ID, itemRecetaId: "item-1", estado: "CONFIRMADA" as const };
    });
    let caught: unknown;
    try {
      await confirmarPreparacionCommand.execute(
        { preparacionId: PREPARACION_ID },
        { session: fakeSession("preparaciones.confirmar") },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as Error).message).toContain("INICIADA");
    expect(lockPartidasParaConfirmacionMock).not.toHaveBeenCalled();
  });

  it("rejects with a friendly message when today's jornada already has a cierre_diario (INV-C03 pre-check)", async () => {
    existeCierreParaJornadaMock.mockResolvedValueOnce(true);
    let caught: unknown;
    try {
      await confirmarPreparacionCommand.execute(
        { preparacionId: PREPARACION_ID },
        { session: fakeSession("preparaciones.confirmar") },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as Error).message).toMatch(/firmad/i);
    expect(lockPartidasParaConfirmacionMock).not.toHaveBeenCalled();
  });

  it("maps a raw DB invariant error (INV-S10) to a CLEAR SPANISH DomainError, never the raw driver text", async () => {
    insertEgresoPreparacionMock.mockImplementationOnce(async () => {
      throw { code: "P2010", message: "Raw query failed. Code: `P0001`. Message: `INV-S10: cannot register EGRESO_PREPARACION against expired partida`" };
    });
    let caught: unknown;
    try {
      await confirmarPreparacionCommand.execute(
        { preparacionId: PREPARACION_ID },
        { session: fakeSession("preparaciones.confirmar") },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DomainError);
    const message = (caught as Error).message;
    expect(message).not.toContain("cannot register EGRESO_PREPARACION"); // never the raw English trigger text
    expect(message.toLowerCase()).toContain("vencida"); // the Spanish mapping for INV-S10
  });
});

