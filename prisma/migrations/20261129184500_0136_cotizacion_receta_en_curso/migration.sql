-- 0136_cotizacion_receta_en_curso
--
-- Blocks inserting a new fsj.cotizacion row once the item's receta is no longer
-- in progress (ENTREGADA, ANULADA, RETIRO_VENCIDO), matching
-- `esRecetaEnCurso` in modules/recetas/domain/receta.ts.
--
-- Once a receta is delivered, annulled or its pickup expired, recalculating a
-- cotización would replace the vigente price shown in the Pago box, /entregas
-- and the patient trayectoria. Automatic generation on create/edit only runs
-- while PENDIENTE_PREPARACION.
--
-- Trigger name `trg_cotizacion_receta_en_curso` sorts alphabetically before
-- `trg_cotizacion_zz_inv_u07_insert` (migration 0032), so the receta-state
-- invariant is checked before the actor-active check.
--
-- The SELECT locks the receta row with `FOR SHARE OF r` so an insert waits for
-- any concurrent state transition (e.g. entrega) and re-reads the committed estado.
--
-- Rollback: prisma/rollbacks/0136_cotizacion_receta_en_curso.down.sql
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
    RAISE EXCEPTION 'INV-R15: item_receta % not found for tenant %', NEW.item_receta_id, NEW.tenant_id
      USING ERRCODE = 'P0001';
  END IF;

  IF v_estado IN ('ENTREGADA', 'ANULADA', 'RETIRO_VENCIDO') THEN
    RAISE EXCEPTION 'INV-R15: cannot insert cotizacion for item_receta % when receta estado is %', NEW.item_receta_id, v_estado
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION fsj.cotizacion_assert_receta_en_curso() IS
  'INV-R15: rejects inserting a cotizacion when the item''s receta is no longer in progress (ENTREGADA, ANULADA, RETIRO_VENCIDO). Mirrors esRecetaEnCurso.';

CREATE TRIGGER trg_cotizacion_receta_en_curso
  BEFORE INSERT ON fsj.cotizacion
  FOR EACH ROW EXECUTE FUNCTION fsj.cotizacion_assert_receta_en_curso();
