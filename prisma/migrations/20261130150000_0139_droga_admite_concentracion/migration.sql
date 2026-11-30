-- 0139_droga_admite_concentracion
--
-- A potencia above 100 % (0138) is legitimate only for a dry extract or a lot stronger than a droga registered as a
-- dilution. On any other droga it is a typo that silently cuts the dose (300 instead of 30 weighs a third), so the
-- droga must opt in. Any clase may opt in: the ratio applies to drogas, excipientes and insumos alike.
--
-- Rollback: prisma/rollbacks/0139_droga_admite_concentracion.down.sql
-- (as a NEW forward migration).

ALTER TABLE fsj.droga
  ADD COLUMN IF NOT EXISTS admite_concentracion boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN fsj.droga.admite_concentracion IS
  '0139. When true, its partidas may declare potencia_declarada above 100 (concentration ratio, 300 = 3:1). Cannot be unset while such a partida has cantidad_disponible > 0. Column-level UPDATE grant.';

GRANT UPDATE (admite_concentracion) ON fsj.droga TO fsj_app;

CREATE OR REPLACE FUNCTION fsj.droga_validar_admite_concentracion()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.admite_concentracion AND NOT NEW.admite_concentracion AND EXISTS (
    SELECT 1
    FROM fsj.partida p
    WHERE p.tenant_id = NEW.tenant_id
      AND p.droga_id = NEW.id
      AND p.potencia_declarada > 100
      AND p.cantidad_disponible > 0
  ) THEN
    RAISE EXCEPTION 'droga % cannot unset admite_concentracion while a partida above 100 %% has cantidad_disponible > 0', NEW.id
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_droga_validar_admite_concentracion
  BEFORE UPDATE OF admite_concentracion ON fsj.droga
  FOR EACH ROW EXECUTE FUNCTION fsj.droga_validar_admite_concentracion();

CREATE OR REPLACE FUNCTION fsj.partida_validar_concentracion()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_admite boolean;
BEGIN
  IF NEW.potencia_declarada > 100
     AND (TG_OP = 'INSERT' OR NEW.potencia_declarada IS DISTINCT FROM OLD.potencia_declarada) THEN
    SELECT admite_concentracion INTO v_admite
    FROM fsj.droga
    WHERE tenant_id = NEW.tenant_id AND id = NEW.droga_id;

    IF NOT coalesce(v_admite, false) THEN
      RAISE EXCEPTION 'partida % cannot declare potencia_declarada % above 100 because droga % does not have admite_concentracion',
        NEW.id, NEW.potencia_declarada, NEW.droga_id
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_partida_validar_concentracion
  BEFORE INSERT OR UPDATE OF potencia_declarada ON fsj.partida
  FOR EACH ROW EXECUTE FUNCTION fsj.partida_validar_concentracion();
