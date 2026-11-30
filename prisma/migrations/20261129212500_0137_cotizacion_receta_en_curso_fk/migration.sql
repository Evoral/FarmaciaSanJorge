-- 0137_cotizacion_receta_en_curso_fk
--
-- Migration 0136's BEFORE INSERT trigger `fsj.cotizacion_assert_receta_en_curso`
-- raised P0001 when `item_receta` was not found for `NEW.tenant_id`. Because
-- BEFORE INSERT triggers fire before foreign key checks, a missing or
-- cross-tenant `item_receta_id` failed with P0001 instead of the composite FK's
-- 23503 (`cotizacion_item_receta_fkey`, INV-T02).
--
-- Existence and tenant ownership are the composite FK's responsibility, not this
-- trigger's: when `NOT FOUND`, return `NEW` and let `cotizacion_item_receta_fkey`
-- reject the row with 23503.
--
-- Rollback: prisma/rollbacks/0137_cotizacion_receta_en_curso_fk.down.sql
-- (as a NEW forward migration).

CREATE OR REPLACE FUNCTION fsj.cotizacion_assert_receta_en_curso()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = fsj, extensions
AS $$
DECLARE
  v_estado fsj.estado_receta;
BEGIN
  SELECT r.estado INTO v_estado
  FROM fsj.item_receta ir
  JOIN fsj.receta r
    ON r.tenant_id = ir.tenant_id
   AND r.id = ir.receta_id
  WHERE ir.tenant_id = NEW.tenant_id
    AND ir.id = NEW.item_receta_id
  FOR SHARE OF r;

  IF NOT FOUND THEN
    -- The composite FK (cotizacion_item_receta_fkey) rejects a missing or
    -- cross-tenant item_receta_id with SQLSTATE 23503 (INV-T02).
    RETURN NEW;
  END IF;

  IF v_estado IN ('ENTREGADA', 'ANULADA', 'RETIRO_VENCIDO') THEN
    RAISE EXCEPTION 'INV-R15: cannot insert cotizacion for item_receta % when receta estado is %', NEW.item_receta_id, v_estado
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;
