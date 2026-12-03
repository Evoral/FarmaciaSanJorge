-- Rollback of 20261203120000_0141_credencial_operador. Apply as a NEW forward migration, AFTER deploying the code that
-- no longer reads fsj.credencial_operador (docs/rollbacks/verificacion-huella.md).
--
-- What is lost: every enrolled code of an optional verification method (the huellas): the empleados must enrol again
-- if the feature is brought back. What is NOT lost: the PIN (fsj.usuario.pin_hash) and every audit row already written.

DROP TABLE IF EXISTS fsj.credencial_operador;
