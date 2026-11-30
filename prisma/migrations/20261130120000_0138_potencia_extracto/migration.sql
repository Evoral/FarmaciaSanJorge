-- 0138_potencia_extracto
--
-- A dry extract's drug-to-extract ratio is stored as its lot's potencia: a 3:1
-- extract is 300 % (1 g of extract = 3 g of the prescribed droga), so the
-- physical weight is active x 100 / 300. The ceiling of 1000 % (10:1) covers the
-- standard magistral extracts and still rejects a mistyped value.
--
-- Rollback: prisma/rollbacks/0138_potencia_extracto.down.sql
-- (as a NEW forward migration).

ALTER TABLE fsj.partida
  DROP CONSTRAINT partida_potencia_declarada_check,
  ADD CONSTRAINT partida_potencia_declarada_check
    CHECK (potencia_declarada IS NULL OR (potencia_declarada > 0 AND potencia_declarada <= 1000));

COMMENT ON COLUMN fsj.partida.potencia_declarada IS
  '0058/0138. Declared purity of the lot, in percent (0 < p <= 1000). Above 100 it is an extract ratio (300 = 3:1). NULL = 100% (no correction). Physical weight to consume = active required x 100 / potencia_declarada.';

ALTER TABLE fsj.movimiento_stock
  DROP CONSTRAINT movimiento_stock_potencia_aplicada_check,
  ADD CONSTRAINT movimiento_stock_potencia_aplicada_check
    CHECK (potencia_aplicada IS NULL OR (potencia_aplicada > 0 AND potencia_aplicada <= 1000));

ALTER TABLE fsj.relevamiento_fila
  DROP CONSTRAINT relevamiento_fila_potencia_declarada_check,
  ADD CONSTRAINT relevamiento_fila_potencia_declarada_check
    CHECK (potencia_declarada IS NULL OR (potencia_declarada > 0 AND potencia_declarada <= 1000));
