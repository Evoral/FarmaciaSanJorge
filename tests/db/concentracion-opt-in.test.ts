/**
 * DB tests for migration 0139 (`droga.admite_concentracion`, requires 0138):
 *   - `trg_partida_validar_concentracion` (INSERT and UPDATE OF potencia_declarada > 100)
 *   - `trg_droga_validar_admite_concentracion` (refuses unsetting while partida > 100 % has stock > 0)
 *
 * Opt-in: `FSJ_DB_TESTS=yes npm run test:db`.
 */
import { describe, it, expect } from "vitest";
import { dbTestSkipReason } from "./env";
import { asOwner, expectInvariantViolation, inRollbackTx } from "./helpers";
import { createSistemaUser, insertProveedor, insertTenant, insertUnidad } from "./fixtures";

describe.skipIf(dbTestSkipReason() !== null)("Concentración > 100 % opt-in (0139)", () => {
  it("trg_partida_validar_concentracion refuses potencia_declarada > 100 on INSERT and UPDATE without admite_concentracion, and allows with it", async () => {
    await asOwner((client) =>
      inRollbackTx(client, async (tx) => {
        const tenantId = await insertTenant(tx, "Concentracion Partida");
        const unidadGramo = await insertUnidad(tx, "g", "MASA", 1);
        const proveedorId = await insertProveedor(tx, tenantId);

        const drogaSinFlagRes = await tx.query<{ id: string }>(
          `INSERT INTO fsj.droga (tenant_id, nombre, unidad_base_id, clase)
           VALUES ($1, 'Droga Común', $2, 'DROGA')
           RETURNING id`,
          [tenantId, unidadGramo],
        );
        const drogaSinFlag = drogaSinFlagRes.rows[0]!.id;

        // INSERT > 100 without flag -> P0001
        await expectInvariantViolation(
          tx,
          () =>
            tx.query(
              `INSERT INTO fsj.partida
                 (tenant_id, droga_id, proveedor_id, lote, costo_unitario, cantidad_inicial, fecha_vencimiento, potencia_declarada)
               VALUES ($1, $2, $3, 'L-NO-1', 100, 10, '2099-12-31', 300)`,
              [tenantId, drogaSinFlag, proveedorId],
            ),
          "admite_concentracion",
        );

        // INSERT <= 100 without flag succeeds
        const partidaRes = await tx.query<{ id: string }>(
          `INSERT INTO fsj.partida
             (tenant_id, droga_id, proveedor_id, lote, costo_unitario, cantidad_inicial, fecha_vencimiento, potencia_declarada)
           VALUES ($1, $2, $3, 'L-OK-1', 100, 10, '2099-12-31', 100)
           RETURNING id`,
          [tenantId, drogaSinFlag, proveedorId],
        );
        const partidaId = partidaRes.rows[0]!.id;

        // UPDATE OF potencia_declarada > 100 without flag -> P0001
        await expectInvariantViolation(
          tx,
          () =>
            tx.query(
              `UPDATE fsj.partida SET potencia_declarada = 300 WHERE tenant_id = $1 AND id = $2`,
              [tenantId, partidaId],
            ),
          "admite_concentracion",
        );

        // Any clase (e.g., EXCIPIENTE) with admite_concentracion = true allows > 100 on INSERT and UPDATE
        const drogaConFlagRes = await tx.query<{ id: string }>(
          `INSERT INTO fsj.droga (tenant_id, nombre, unidad_base_id, clase, admite_concentracion)
           VALUES ($1, 'Extracto Base', $2, 'EXCIPIENTE', true)
           RETURNING id`,
          [tenantId, unidadGramo],
        );
        const drogaConFlag = drogaConFlagRes.rows[0]!.id;

        const partidaExtRes = await tx.query<{ id: string; potencia_declarada: string }>(
          `INSERT INTO fsj.partida
             (tenant_id, droga_id, proveedor_id, lote, costo_unitario, cantidad_inicial, fecha_vencimiento, potencia_declarada)
           VALUES ($1, $2, $3, 'L-EXT-1', 100, 10, '2099-12-31', 300)
           RETURNING id, potencia_declarada::text`,
          [tenantId, drogaConFlag, proveedorId],
        );
        expect(Number(partidaExtRes.rows[0]!.potencia_declarada)).toBe(300);

        await tx.query(
          `UPDATE fsj.partida SET potencia_declarada = 500 WHERE tenant_id = $1 AND id = $2`,
          [tenantId, partidaExtRes.rows[0]!.id],
        );
      }),
    );
  });

  it("trg_droga_validar_admite_concentracion refuses unsetting while a partida > 100 % has cantidad_disponible > 0, and allows when 0", async () => {
    await asOwner((client) =>
      inRollbackTx(client, async (tx) => {
        const tenantId = await insertTenant(tx, "Concentracion Unset");
        const sistema = await createSistemaUser(tx, tenantId);
        const unidadGramo = await insertUnidad(tx, "g", "MASA", 1);
        const proveedorId = await insertProveedor(tx, tenantId);

        const drogaRes = await tx.query<{ id: string }>(
          `INSERT INTO fsj.droga (tenant_id, nombre, unidad_base_id, clase, admite_concentracion)
           VALUES ($1, 'Valeriana Extracto', $2, 'DROGA', true)
           RETURNING id`,
          [tenantId, unidadGramo],
        );
        const drogaId = drogaRes.rows[0]!.id;

        // Partida > 100 % with cantidad_disponible = 0 (before ingreso) does not block unsetting
        const partidaRes = await tx.query<{ id: string }>(
          `INSERT INTO fsj.partida
             (tenant_id, droga_id, proveedor_id, lote, costo_unitario, cantidad_inicial, fecha_vencimiento, potencia_declarada)
           VALUES ($1, $2, $3, 'L-VAL-1', 100, 10, '2099-12-31', 300)
           RETURNING id`,
          [tenantId, drogaId, proveedorId],
        );
        const partidaId = partidaRes.rows[0]!.id;

        await tx.query(
          `UPDATE fsj.droga SET admite_concentracion = false WHERE tenant_id = $1 AND id = $2`,
          [tenantId, drogaId],
        );

        // Re-enable and add stock > 0 via INGRESO_COMPRA
        await tx.query(
          `UPDATE fsj.droga SET admite_concentracion = true WHERE tenant_id = $1 AND id = $2`,
          [tenantId, drogaId],
        );
        await tx.query(
          `INSERT INTO fsj.movimiento_stock
             (tenant_id, partida_id, tipo, cantidad, registrado_por_id)
           VALUES ($1, $2, 'INGRESO_COMPRA', 10, $3)`,
          [tenantId, partidaId, sistema],
        );

        // Now unsetting admite_concentracion must be refused -> P0001
        await expectInvariantViolation(
          tx,
          () =>
            tx.query(
              `UPDATE fsj.droga SET admite_concentracion = false WHERE tenant_id = $1 AND id = $2`,
              [tenantId, drogaId],
            ),
          "cantidad_disponible > 0",
        );
      }),
    );
  });
});
