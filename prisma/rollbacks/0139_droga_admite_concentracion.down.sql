-- Rollback of 0139_droga_admite_concentracion (apply as a NEW forward migration, after reverting the code).

DROP TRIGGER IF EXISTS trg_partida_validar_concentracion ON fsj.partida;
DROP FUNCTION IF EXISTS fsj.partida_validar_concentracion();

DROP TRIGGER IF EXISTS trg_droga_validar_admite_concentracion ON fsj.droga;
DROP FUNCTION IF EXISTS fsj.droga_validar_admite_concentracion();

REVOKE UPDATE (admite_concentracion) ON fsj.droga FROM fsj_app;
ALTER TABLE fsj.droga DROP COLUMN IF EXISTS admite_concentracion;
