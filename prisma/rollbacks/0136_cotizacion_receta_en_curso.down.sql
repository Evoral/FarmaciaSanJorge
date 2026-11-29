-- Rollback of 0136_cotizacion_receta_en_curso (apply as a NEW forward migration, after reverting the code).

DROP TRIGGER IF EXISTS trg_cotizacion_receta_en_curso ON fsj.cotizacion;
DROP FUNCTION IF EXISTS fsj.cotizacion_assert_receta_en_curso();
