-- Rollback of 20261203150000_0142_metodo_verificacion_habilitado. Apply as a NEW forward migration, AFTER deploying
-- the code that no longer reads fsj.metodo_verificacion_habilitado (docs/rollbacks/verificacion-metodos.md).
--
-- What is lost: which optional verification methods each farmacia had switched on. What is NOT lost: the PIN (never
-- stored here), enrolled credentials in fsj.credencial_operador, and all audit rows.

DROP TABLE IF EXISTS fsj.metodo_verificacion_habilitado;
