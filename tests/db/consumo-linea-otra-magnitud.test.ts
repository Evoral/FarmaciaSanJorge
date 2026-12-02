/**
 * DB tests for migration 0140 (0140_consumo_linea_otra_magnitud).
 *
 * Verifies that fsj.linea_pesaje_validar_consumo validates a línea whose unit's
 * tipo_magnitud differs from its droga's stock unit (e.g. prescribed in mL,
 * stock in g: P7b in openspec/specs/pesada-real/spec.md) like an enrase manual
 * one:
 *   1. A positive EGRESO_PREPARACION in the stock unit passes the deferred
 *      constraint trigger (SET CONSTRAINTS ALL IMMEDIATE).
 *   2. The same línea with no consumption is refused with INV-S12 (positive
 *      consumption required), not INV-M01.
 *   3. Regressions:
 *      - A línea of the same magnitud with no pesada_real still has to match
 *        cantidad_a_pesar (0073 rule).
 *      - A línea of the same magnitud with a pesada_real still has to match
 *        its physical weighing (0088 rule).
 *      - A línea in U.I. of a droga stocked in g is not P7b: its active U.I.
 *        still has to match cantidad_a_pesar (0133 rule).
 */
import type { Client } from "pg";
import { describe, it, expect } from "vitest";
import { dbTestSkipReason } from "./env";
import {
  asOwner,
  inRollbackTx,
  inSavepoint,
  expectInvariantViolation,
} from "./helpers";
import {
  insertTenant,
  createSistemaUser,
  insertProveedor,
  insertUnidad,
  insertDroga,
  insertPaciente,
  insertMedico,
  insertReceta,
  insertItemReceta,
  insertComponente,
  insertFicha,
  insertLinea,
  crearPartidaConIngreso,
} from "./fixtures";

interface FixtureBase {
  tenantId: string;
  sistema: string;
  proveedorId: string;
  unidadG: string;
  unidadMl: string;
}

async function setupBase(tx: Client, suffix: string): Promise<FixtureBase> {
  const tenantId = await insertTenant(tx, suffix);
  const sistema = await createSistemaUser(tx, tenantId);
  const proveedorId = await insertProveedor(tx, tenantId);

  const gRes = await tx.query<{ id: string }>("SELECT id FROM fsj.unidad_medida WHERE codigo = 'GRAMO'");
  const mlRes = await tx.query<{ id: string }>("SELECT id FROM fsj.unidad_medida WHERE codigo = 'MILILITRO'");
  const unidadG = gRes.rows[0]?.id ?? (await insertUnidad(tx, `g-${suffix}`, "MASA", 1));
  const unidadMl = mlRes.rows[0]?.id ?? (await insertUnidad(tx, `ml-${suffix}`, "VOLUMEN", 1));

  return { tenantId, sistema, proveedorId, unidadG, unidadMl };
}

interface PreparacionFixture {
  drogaId: string;
  partidaId: string;
  fichaTecnicaId: string;
  lineaPesajeId: string;
  preparacionId: string;
}

async function createPreparacionConLinea(
  tx: Client,
  base: FixtureBase,
  opts: {
    unidadDrogaId: string;
    unidadLineaId: string;
    cantidadTeorica?: number | null;
    cantidadAPesar?: number | null;
    esEnraseManual?: boolean;
    stockInicial?: number;
  },
): Promise<PreparacionFixture> {
  const drogaId = await insertDroga(tx, base.tenantId, opts.unidadDrogaId);
  const partidaId = await crearPartidaConIngreso(tx, {
    tenantId: base.tenantId,
    drogaId,
    proveedorId: base.proveedorId,
    registradoPorId: base.sistema,
    cantidadInicial: opts.stockInicial ?? 500,
  });

  const pacienteId = await insertPaciente(tx, base.tenantId);
  const medicoId = await insertMedico(tx, base.tenantId);
  const recetaId = await insertReceta(tx, {
    tenantId: base.tenantId,
    pacienteId,
    medicoId,
    registradaPorId: base.sistema,
  });
  const itemRecetaId = await insertItemReceta(tx, {
    tenantId: base.tenantId,
    recetaId,
    formaFarmaceutica: "CREMA",
  });
  await insertComponente(tx, {
    tenantId: base.tenantId,
    itemRecetaId,
    drogaId,
    unidadMedidaId: opts.unidadLineaId,
    modoExpresion: "TOTAL",
    cantidad: opts.cantidadTeorica ?? 2.3,
  });
  const fichaTecnicaId = await insertFicha(tx, {
    tenantId: base.tenantId,
    itemRecetaId,
    generadaPorId: base.sistema,
  });
  const lineaPesajeId = await insertLinea(tx, {
    tenantId: base.tenantId,
    fichaTecnicaId,
    drogaId,
    unidadMedidaId: opts.unidadLineaId,
    cantidadTeorica: opts.cantidadTeorica ?? 2.3,
    cantidadAPesar: opts.cantidadAPesar ?? 2.3,
    esEnraseManual: opts.esEnraseManual ?? false,
    orden: 0,
  });

  const prepRes = await tx.query<{ id: string }>(
    `INSERT INTO fsj.preparacion (tenant_id, ficha_tecnica_id, iniciada_por_id) VALUES ($1, $2, $3) RETURNING id`,
    [base.tenantId, fichaTecnicaId, base.sistema],
  );
  const preparacionId = prepRes.rows[0].id;

  return { drogaId, partidaId, fichaTecnicaId, lineaPesajeId, preparacionId };
}

describe.skipIf(dbTestSkipReason() !== null)("0140_consumo_linea_otra_magnitud (fsj.linea_pesaje_validar_consumo)", () => {
  it("accepts a positive stock-unit (g) consumption for a non-manual línea in mL (P7b, 0140)", async () => {
    await asOwner((client) =>
      inRollbackTx(client, async (tx) => {
        const base = await setupBase(tx, "p7b-pos");
        const { partidaId, lineaPesajeId, preparacionId } = await createPreparacionConLinea(tx, base, {
          unidadDrogaId: base.unidadG,
          unidadLineaId: base.unidadMl,
          cantidadTeorica: 2.3,
          cantidadAPesar: 2.3,
          esEnraseManual: false,
        });

        // Positive EGRESO_PREPARACION in stock unit (g)
        await tx.query(
          `INSERT INTO fsj.movimiento_stock
             (tenant_id, partida_id, tipo, cantidad, preparacion_id, linea_pesaje_id, registrado_por_id)
           VALUES ($1, $2, 'EGRESO_PREPARACION', 2.1, $3, $4, $5)`,
          [base.tenantId, partidaId, preparacionId, lineaPesajeId, base.sistema],
        );

        // Deferred constraint trigger must pass
        await tx.query("SET CONSTRAINTS ALL IMMEDIATE");

        // Direct invocation must also succeed
        await tx.query("SELECT fsj.linea_pesaje_validar_consumo($1, $2)", [base.tenantId, lineaPesajeId]);
      }),
    );
  });

  it("refuses a línea in mL of a droga stocked in g with no consumption: INV-S12, not INV-M01 (0140)", async () => {
    await asOwner((client) =>
      inRollbackTx(client, async (tx) => {
        const base = await setupBase(tx, "p7b-zero");
        const { lineaPesajeId } = await createPreparacionConLinea(tx, base, {
          unidadDrogaId: base.unidadG,
          unidadLineaId: base.unidadMl,
          cantidadTeorica: 2.3,
          cantidadAPesar: 2.3,
          esEnraseManual: false,
        });

        // No consumption registered for lineaPesajeId.
        // Validating consumption must reject with INV-S12 (manual enrase positive consumption required),
        // and NOT with INV-M01 (which was caused by fsj.convertir across different tipo_magnitud).
        await expectInvariantViolation(
          tx,
          () => tx.query("SELECT fsj.linea_pesaje_validar_consumo($1, $2)", [base.tenantId, lineaPesajeId]),
          "INV-S12",
        );

        let caughtMessage = "";
        await inSavepoint(tx, async () => {
          try {
            await tx.query("SELECT fsj.linea_pesaje_validar_consumo($1, $2)", [base.tenantId, lineaPesajeId]);
          } catch (e) {
            caughtMessage = (e as Error).message;
          }
        });
        expect(caughtMessage).toContain("INV-S12");
        expect(caughtMessage).toContain("must have a positive registered consumption");
        expect(caughtMessage).not.toContain("INV-M01");
      }),
    );
  });

  it("regression: a línea of the same magnitud with no pesada_real still has to match cantidad_a_pesar (0073 rule)", async () => {
    await asOwner((client) =>
      inRollbackTx(client, async (tx) => {
        const base = await setupBase(tx, "reg-0073");
        const { partidaId, lineaPesajeId, preparacionId } = await createPreparacionConLinea(tx, base, {
          unidadDrogaId: base.unidadG,
          unidadLineaId: base.unidadG,
          cantidadTeorica: 10,
          cantidadAPesar: 10,
          esEnraseManual: false,
        });

        // 1. Mismatched consumption: 8 g instead of 10 g
        await tx.query(
          `INSERT INTO fsj.movimiento_stock
             (tenant_id, partida_id, tipo, cantidad, preparacion_id, linea_pesaje_id, registrado_por_id)
           VALUES ($1, $2, 'EGRESO_PREPARACION', 8, $3, $4, $5)`,
          [base.tenantId, partidaId, preparacionId, lineaPesajeId, base.sistema],
        );

        // Deferred trigger must reject with INV-S12
        await expectInvariantViolation(tx, () => tx.query("SET CONSTRAINTS ALL IMMEDIATE"), "INV-S12");

        // Direct validation also rejects with INV-S12
        await expectInvariantViolation(
          tx,
          () => tx.query("SELECT fsj.linea_pesaje_validar_consumo($1, $2)", [base.tenantId, lineaPesajeId]),
          "INV-S12",
        );

        // 2. Add the remaining 2 g so total active consumption = 10 g = cantidad_a_pesar
        await tx.query(
          `INSERT INTO fsj.movimiento_stock
             (tenant_id, partida_id, tipo, cantidad, preparacion_id, linea_pesaje_id, registrado_por_id)
           VALUES ($1, $2, 'EGRESO_PREPARACION', 2, $3, $4, $5)`,
          [base.tenantId, partidaId, preparacionId, lineaPesajeId, base.sistema],
        );

        // Satisfies 0073 rule: passes
        await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
        await tx.query("SELECT fsj.linea_pesaje_validar_consumo($1, $2)", [base.tenantId, lineaPesajeId]);
      }),
    );
  });

  it("regression: a línea of the same magnitud with pesada_real still has to match its real weighing (0088 rule)", async () => {
    await asOwner((client) =>
      inRollbackTx(client, async (tx) => {
        const base = await setupBase(tx, "reg-0088");
        const { partidaId, lineaPesajeId, preparacionId } = await createPreparacionConLinea(tx, base, {
          unidadDrogaId: base.unidadG,
          unidadLineaId: base.unidadG,
          cantidadTeorica: 10,
          cantidadAPesar: 10,
          esEnraseManual: false,
        });

        // Insert pesada_real with cantidad_real = 10.05 (within margen 0.1 of cantidad_esperada 10)
        await tx.query(
          `INSERT INTO fsj.pesada_real
             (tenant_id, preparacion_id, linea_pesaje_id, cantidad_esperada, cantidad_real, margen, registrado_por_id)
           VALUES ($1, $2, $3, 10, 10.05, 0.1, $4)`,
          [base.tenantId, preparacionId, lineaPesajeId, base.sistema],
        );

        // 1. Consumption matching cantidad_a_pesar (10) instead of pesada_real (10.05)
        await tx.query(
          `INSERT INTO fsj.movimiento_stock
             (tenant_id, partida_id, tipo, cantidad, preparacion_id, linea_pesaje_id, registrado_por_id)
           VALUES ($1, $2, 'EGRESO_PREPARACION', 10, $3, $4, $5)`,
          [base.tenantId, partidaId, preparacionId, lineaPesajeId, base.sistema],
        );

        // Deferred trigger must reject with INV-S12
        await expectInvariantViolation(tx, () => tx.query("SET CONSTRAINTS ALL IMMEDIATE"), "INV-S12");

        // Direct validation also rejects with INV-S12
        await expectInvariantViolation(
          tx,
          () => tx.query("SELECT fsj.linea_pesaje_validar_consumo($1, $2)", [base.tenantId, lineaPesajeId]),
          "INV-S12",
        );

        // 2. Add the delta (0.05) so that total physical consumption = 10.05 = cantidad_real
        await tx.query(
          `INSERT INTO fsj.movimiento_stock
             (tenant_id, partida_id, tipo, cantidad, preparacion_id, linea_pesaje_id, registrado_por_id)
           VALUES ($1, $2, 'EGRESO_PREPARACION', 0.05, $3, $4, $5)`,
          [base.tenantId, partidaId, preparacionId, lineaPesajeId, base.sistema],
        );

        // Satisfies 0088 rule: passes
        await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
        await tx.query("SELECT fsj.linea_pesaje_validar_consumo($1, $2)", [base.tenantId, lineaPesajeId]);
      }),
    );
  });

  it("regression: a línea in U.I. of a droga stocked in g is not P7b and still has to match its active U.I. (0133 rule)", async () => {
    await asOwner((client) =>
      inRollbackTx(client, async (tx) => {
        const base = await setupBase(tx, "reg-ui");
        const uiRes = await tx.query<{ id: string }>("SELECT id FROM fsj.unidad_medida WHERE codigo = 'UNIDAD_INTERNACIONAL'");
        const unidadUi = uiRes.rows[0]!.id;

        const drogaId = (
          await tx.query<{ id: string }>(
            `INSERT INTO fsj.droga (tenant_id, nombre, unidad_base_id, clase, se_dosifica_en_ui)
             VALUES ($1, 'Vitamina E', $2, 'DROGA', true)
             RETURNING id`,
            [base.tenantId, base.unidadG],
          )
        ).rows[0]!.id;
        const partidaId = (
          await tx.query<{ id: string }>(
            `INSERT INTO fsj.partida
               (tenant_id, droga_id, proveedor_id, lote, costo_unitario, cantidad_inicial, fecha_vencimiento, actividad_declarada)
             VALUES ($1, $2, $3, 'L-UI', 10, 50, '2099-12-31', 100000)
             RETURNING id`,
            [base.tenantId, drogaId, base.proveedorId],
          )
        ).rows[0]!.id;
        await tx.query(
          `INSERT INTO fsj.movimiento_stock (tenant_id, partida_id, tipo, cantidad, registrado_por_id)
           VALUES ($1, $2, 'INGRESO_COMPRA', 50, $3)`,
          [base.tenantId, partidaId, base.sistema],
        );

        const pacienteId = await insertPaciente(tx, base.tenantId);
        const medicoId = await insertMedico(tx, base.tenantId);
        const recetaId = await insertReceta(tx, { tenantId: base.tenantId, pacienteId, medicoId, registradaPorId: base.sistema });
        const itemRecetaId = await insertItemReceta(tx, { tenantId: base.tenantId, recetaId });
        await insertComponente(tx, {
          tenantId: base.tenantId,
          itemRecetaId,
          drogaId,
          unidadMedidaId: unidadUi,
          modoExpresion: "TOTAL",
          cantidad: 500000,
        });
        const fichaTecnicaId = await insertFicha(tx, { tenantId: base.tenantId, itemRecetaId, generadaPorId: base.sistema });
        const lineaPesajeId = await insertLinea(tx, {
          tenantId: base.tenantId,
          fichaTecnicaId,
          drogaId,
          unidadMedidaId: unidadUi,
          cantidadAPesar: 500000,
          orden: 0,
        });
        const preparacionId = (
          await tx.query<{ id: string }>(
            `INSERT INTO fsj.preparacion (tenant_id, ficha_tecnica_id, iniciada_por_id) VALUES ($1, $2, $3) RETURNING id`,
            [base.tenantId, fichaTecnicaId, base.sistema],
          )
        ).rows[0]!.id;

        // 2 g @ 100.000 U.I./g = 200.000 U.I., short of 500.000: a P7b línea would pass on any positive consumption.
        await tx.query(
          `INSERT INTO fsj.movimiento_stock
             (tenant_id, partida_id, tipo, cantidad, preparacion_id, linea_pesaje_id, actividad_aplicada, registrado_por_id)
           VALUES ($1, $2, 'EGRESO_PREPARACION', 2, $3, $4, 100000, $5)`,
          [base.tenantId, partidaId, preparacionId, lineaPesajeId, base.sistema],
        );
        await expectInvariantViolation(
          tx,
          () => tx.query("SELECT fsj.linea_pesaje_validar_consumo($1, $2)", [base.tenantId, lineaPesajeId]),
          "INV-S12",
        );

        // 3 g more: 500.000 U.I. active, passes.
        await tx.query(
          `INSERT INTO fsj.movimiento_stock
             (tenant_id, partida_id, tipo, cantidad, preparacion_id, linea_pesaje_id, actividad_aplicada, registrado_por_id)
           VALUES ($1, $2, 'EGRESO_PREPARACION', 3, $3, $4, 100000, $5)`,
          [base.tenantId, partidaId, preparacionId, lineaPesajeId, base.sistema],
        );
        await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
        await tx.query("SELECT fsj.linea_pesaje_validar_consumo($1, $2)", [base.tenantId, lineaPesajeId]);
      }),
    );
  });
});
