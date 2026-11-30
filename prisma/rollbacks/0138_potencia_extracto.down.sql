-- Rollback of 0138_potencia_extracto (apply as a NEW forward migration, after reverting the code).
-- Fails while any row holds a potencia above 100: correct those partidas (Corregir pureza) first.
-- Past movimiento_stock rows are immutable, so an EGRESO_PREPARACION that applied an extract ratio blocks the rollback.

ALTER TABLE fsj.partida
  DROP CONSTRAINT partida_potencia_declarada_check,
  ADD CONSTRAINT partida_potencia_declarada_check
    CHECK (potencia_declarada IS NULL OR (potencia_declarada > 0 AND potencia_declarada <= 100));

COMMENT ON COLUMN fsj.partida.potencia_declarada IS
  '0058. Declared purity of the lot, in percent (0 < p <= 100). NULL = 100% (no correction). Physical weight to consume = active required x 100 / potencia_declarada. Insert-only for fsj_app (no UPDATE grant).';

ALTER TABLE fsj.movimiento_stock
  DROP CONSTRAINT movimiento_stock_potencia_aplicada_check,
  ADD CONSTRAINT movimiento_stock_potencia_aplicada_check
    CHECK (potencia_aplicada IS NULL OR (potencia_aplicada > 0 AND potencia_aplicada <= 100));

ALTER TABLE fsj.relevamiento_fila
  DROP CONSTRAINT relevamiento_fila_potencia_declarada_check,
  ADD CONSTRAINT relevamiento_fila_potencia_declarada_check
    CHECK (potencia_declarada IS NULL OR (potencia_declarada > 0 AND potencia_declarada <= 100));
