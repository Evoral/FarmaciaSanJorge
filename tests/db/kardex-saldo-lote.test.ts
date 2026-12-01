/**
 * The kardex "Saldo del lote" is a running sum of signed movements (`TIPOS_MOVIMIENTO_QUE_SUMAN`). It is only right
 * while that list matches fsj.movimiento_stock_aplicar(), which is what moves partida.cantidad_disponible.
 *
 * Opt-in: `FSJ_DB_TESTS=yes npm run test:db`.
 */
import { describe, it, expect } from "vitest";
import { TIPOS_MOVIMIENTO_QUE_SUMAN } from "@/modules/stock/domain/movimiento";
import { dbTestSkipReason } from "./env";
import { asOwner, inRollbackTx } from "./helpers";
import { crearPartidaConIngreso, createSistemaUser, createUserWithRole, designarDt, insertDroga, insertProveedor, insertTenant, insertUnidad } from "./fixtures";

const SUMA_CON_SIGNO = `sum(CASE WHEN m.tipo::text = ANY($1::text[]) THEN m.cantidad ELSE -m.cantidad END)`;

describe.skipIf(dbTestSkipReason() !== null)("Kardex saldo del lote", () => {
  it("the running balance follows each movement and ends at cantidad_disponible", async () => {
    await asOwner((client) =>
      inRollbackTx(client, async (tx) => {
        const tenantId = await insertTenant(tx, "kardex-saldo");
        const sistema = await createSistemaUser(tx, tenantId);
        const unidadId = await insertUnidad(tx, "kardex-saldo");
        const drogaId = await insertDroga(tx, tenantId, unidadId);
        const proveedorId = await insertProveedor(tx, tenantId);
        const partidaId = await crearPartidaConIngreso(tx, { tenantId, drogaId, proveedorId, registradoPorId: sistema, cantidadInicial: 100 });
        const dtId = await createUserWithRole(tx, tenantId, "DIRECTOR_TECNICO", sistema, "kardex-dt", "ACTIVO");
        await designarDt(tx, tenantId, dtId, sistema);
        await tx.query(
          `INSERT INTO fsj.movimiento_stock (tenant_id, partida_id, tipo, cantidad, motivo_ajuste, autorizado_por_id, registrado_por_id, registrado_en)
           VALUES ($1, $2, 'AJUSTE', 30, 'DIFERENCIA_ARQUEO', $3, $3, now() + interval '1 second')`,
          [tenantId, partidaId, dtId],
        );

        const saldos = await tx.query<{ tipo: string; saldo: string }>(
          `SELECT m.tipo::text AS tipo,
                  (${SUMA_CON_SIGNO} OVER (ORDER BY m.registrado_en, m.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW))::text AS saldo
           FROM fsj.movimiento_stock m
           WHERE m.tenant_id = $2 AND m.partida_id = $3
           ORDER BY m.registrado_en, m.id`,
          [[...TIPOS_MOVIMIENTO_QUE_SUMAN], tenantId, partidaId],
        );
        expect(saldos.rows.map((r) => [r.tipo, Number(r.saldo)])).toEqual([
          ["INGRESO_COMPRA", 100],
          ["AJUSTE", 70],
        ]);

        const partida = await tx.query<{ cantidad_disponible: string }>(`SELECT cantidad_disponible::text FROM fsj.partida WHERE id = $1`, [partidaId]);
        expect(Number(partida.rows[0]!.cantidad_disponible)).toBe(70);
      }),
    );
  });

  it("every partida's signed movements add up to its cantidad_disponible", async () => {
    await asOwner(async (client) => {
      const descuadradas = await client.query<{ id: string }>(
        `SELECT p.id
         FROM fsj.partida p
         LEFT JOIN fsj.movimiento_stock m ON m.tenant_id = p.tenant_id AND m.partida_id = p.id
         GROUP BY p.id, p.cantidad_disponible
         HAVING coalesce(${SUMA_CON_SIGNO}, 0) <> p.cantidad_disponible`,
        [[...TIPOS_MOVIMIENTO_QUE_SUMAN]],
      );
      expect(descuadradas.rows).toEqual([]);
    });
  });
});
