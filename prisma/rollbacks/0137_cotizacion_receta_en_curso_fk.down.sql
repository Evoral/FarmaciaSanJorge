-- Rollback of 0137_cotizacion_receta_en_curso_fk (apply as a NEW forward migration, after reverting the code).
-- Restores 0136's function body.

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
