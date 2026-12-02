-- 0140_consumo_linea_otra_magnitud
--
-- openspec/specs/pesada-real/spec.md, "P7b — Línea en otra magnitud".
-- A línea whose unit can not be converted into the droga's unidad base (prescribed in mL, stock in g: no density)
-- is weighed on the balance: `getLineasParaPreparacion` treats it as an enrase manual línea and registers the
-- physical quantity in the stock unit, with no pesada_real row and no equivalencia_manual. INV-S12 only looked at
-- linea_pesaje.es_enrase_manual, so it called fsj.convertir(mL -> g) and the deferred trigger raised INV-M01 at
-- confirmation, after the reserva had succeeded.
--
-- Change on 0133's body: a línea in another tipo_magnitud than the droga's unidad base is validated like an enrase
-- manual one (positive registered consumption). ACTIVIDAD líneas are excluded: U.I. against a mass stock is
-- converted through each partida's actividad_aplicada, as 0133 already checks.
--
-- Rollback: prisma/rollbacks/0140_consumo_linea_otra_magnitud.down.sql (as a NEW forward migration).

CREATE OR REPLACE FUNCTION fsj.linea_pesaje_validar_consumo(p_tenant_id uuid, p_linea_pesaje_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_manual            boolean;
  v_cantidad          numeric;
  v_unidad_linea      uuid;
  v_magnitud_linea    fsj.tipo_magnitud;
  v_magnitud_stock    fsj.tipo_magnitud;
  v_unidad_stock      uuid;
  v_factor_stock      numeric;
  v_unidad_gramo      uuid;
  v_cantidad_stock    numeric;
  v_real              numeric;
  v_real_stock        numeric;
  v_sum               numeric;
  v_sum_activo        numeric;
  v_sum_ui            numeric;
  v_max_actividad     numeric;
  v_missing_actividad boolean;
  v_any_actividad     boolean;
  v_eq_manual_factor  boolean;
  v_any_eq_manual     boolean;
  v_all_eq_manual     boolean;
  v_mov_count         bigint;
  v_tolerancia        constant numeric := 0.0001;
  v_tolerancia_ui     numeric;
BEGIN
  SELECT l.es_enrase_manual, l.cantidad_a_pesar, l.unidad_medida_id, u.tipo_magnitud, d.unidad_base_id, us.factor_a_base, us.tipo_magnitud
    INTO v_manual, v_cantidad, v_unidad_linea, v_magnitud_linea, v_unidad_stock, v_factor_stock, v_magnitud_stock
  FROM fsj.linea_pesaje l
  JOIN fsj.unidad_medida u ON u.id = l.unidad_medida_id
  JOIN fsj.droga d ON d.tenant_id = l.tenant_id AND d.id = l.droga_id
  JOIN fsj.unidad_medida us ON us.id = d.unidad_base_id
  WHERE l.tenant_id = p_tenant_id AND l.id = p_linea_pesaje_id;

  -- P7b: weighed on the balance in the stock unit, like an enrase manual línea.
  v_manual := v_manual OR (v_magnitud_linea <> 'ACTIVIDAD' AND v_magnitud_linea <> v_magnitud_stock);

  SELECT coalesce(sum(cantidad), 0),
         coalesce(sum(cantidad * coalesce(potencia_aplicada, 100) / 100), 0),
         coalesce(bool_or(actividad_aplicada IS NOT NULL), false),
         coalesce(bool_or(equivalencia_manual AND (potencia_aplicada IS NOT NULL OR actividad_aplicada IS NOT NULL)), false),
         coalesce(bool_or(equivalencia_manual), false),
         coalesce(bool_and(equivalencia_manual), true),
         count(*)
    INTO v_sum, v_sum_activo, v_any_actividad, v_eq_manual_factor, v_any_eq_manual, v_all_eq_manual, v_mov_count
  FROM fsj.movimiento_stock
  WHERE tenant_id = p_tenant_id AND linea_pesaje_id = p_linea_pesaje_id AND tipo = 'EGRESO_PREPARACION';

  IF v_mov_count > 0 AND v_any_eq_manual AND NOT v_all_eq_manual THEN
    RAISE EXCEPTION 'INV-S12: linea_pesaje % cannot mix equivalencia_manual and computed movements', p_linea_pesaje_id
      USING ERRCODE = 'P0001';
  END IF;

  IF v_eq_manual_factor THEN
    RAISE EXCEPTION 'INV-S12: linea_pesaje % equivalencia_manual movements cannot carry potencia_aplicada or actividad_aplicada', p_linea_pesaje_id
      USING ERRCODE = 'P0001';
  END IF;

  IF v_manual OR (v_mov_count > 0 AND v_all_eq_manual) THEN
    IF v_sum <= 0 THEN
      RAISE EXCEPTION 'INV-S12: manual-enrase linea_pesaje % must have a positive registered consumption (found %)', p_linea_pesaje_id, v_sum
        USING ERRCODE = 'P0001';
    END IF;
    RETURN;
  END IF;

  IF v_magnitud_linea <> 'ACTIVIDAD' AND v_any_actividad THEN
    RAISE EXCEPTION 'INV-S12: non-ACTIVIDAD linea_pesaje % cannot consume a movement with actividad_aplicada', p_linea_pesaje_id
      USING ERRCODE = 'P0001';
  END IF;

  SELECT cantidad_real INTO v_real
  FROM fsj.pesada_real
  WHERE tenant_id = p_tenant_id AND linea_pesaje_id = p_linea_pesaje_id;

  IF FOUND THEN
    -- 0088/0133: the PHYSICAL consumption is the real weighing.
    -- For ACTIVIDAD líneas, pesada_real.cantidad_real is already in the droga's unidad base.
    IF v_magnitud_linea = 'ACTIVIDAD' THEN
      v_real_stock := v_real;
    ELSE
      v_real_stock := fsj.convertir(v_real, v_unidad_linea, v_unidad_stock);
    END IF;

    IF abs(v_sum - v_real_stock) >= v_tolerancia THEN
      RAISE EXCEPTION 'INV-S12: linea_pesaje % physical consumption must equal its pesada real % (% in the droga''s unidad base; found %)', p_linea_pesaje_id, v_real, v_real_stock, v_sum
        USING ERRCODE = 'P0001';
    END IF;
  ELSIF v_magnitud_linea = 'ACTIVIDAD' THEN
    SELECT id INTO v_unidad_gramo
    FROM fsj.unidad_medida
    WHERE codigo = 'GRAMO';

    IF v_unidad_gramo IS NULL THEN
      RAISE EXCEPTION 'INV-S12: GRAMO unit not found in fsj.unidad_medida'
        USING ERRCODE = 'P0001';
    END IF;

    SELECT coalesce(sum(
             CASE
               WHEN actividad_aplicada IS NULL THEN 0
               ELSE fsj.convertir(cantidad, v_unidad_stock, v_unidad_gramo) * actividad_aplicada
             END
           ), 0),
           max(actividad_aplicada),
           bool_or(actividad_aplicada IS NULL)
      INTO v_sum_ui, v_max_actividad, v_missing_actividad
    FROM fsj.movimiento_stock
    WHERE tenant_id = p_tenant_id AND linea_pesaje_id = p_linea_pesaje_id AND tipo = 'EGRESO_PREPARACION';

    IF v_missing_actividad THEN
      RAISE EXCEPTION 'INV-S12: linea_pesaje % in ACTIVIDAD requires actividad_aplicada on every EGRESO_PREPARACION movement', p_linea_pesaje_id
        USING ERRCODE = 'P0001';
    END IF;

    v_tolerancia_ui := v_tolerancia * v_factor_stock * coalesce(v_max_actividad, 0);
    IF v_sum_ui < v_cantidad OR (v_sum_ui - v_cantidad) >= v_tolerancia_ui THEN
      RAISE EXCEPTION 'INV-S12: linea_pesaje % active UI consumption must equal cantidad_a_pesar % UI (found % UI, tolerance %)', p_linea_pesaje_id, v_cantidad, v_sum_ui, v_tolerancia_ui
        USING ERRCODE = 'P0001';
    END IF;
  ELSE
    -- 0073 rule, unchanged: movimiento_stock.cantidad is in the droga's unidad base; cantidad_a_pesar in the línea's unit.
    v_cantidad_stock := fsj.convertir(v_cantidad, v_unidad_linea, v_unidad_stock);
    IF v_sum_activo < v_cantidad_stock OR v_sum_activo - v_cantidad_stock >= v_tolerancia THEN
      RAISE EXCEPTION 'INV-S12: linea_pesaje % active consumption must equal cantidad_a_pesar % (% in the droga''s unidad base; found % active, % physical)', p_linea_pesaje_id, v_cantidad, v_cantidad_stock, v_sum_activo, v_sum
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
END;
$$;
