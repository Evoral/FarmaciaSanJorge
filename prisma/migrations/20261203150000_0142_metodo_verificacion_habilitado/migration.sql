-- 0142_metodo_verificacion_habilitado
--
-- Which OPTIONAL operador verification methods a farmacia has switched on (openspec/specs/cuentas-de-sector/spec.md).
-- fsj.metodo_verificacion_habilitado (tenant_id, metodo) is a presence set, matching fsj.accion_con_pin (0077):
-- a row means "this farmacia accepts this optional method in the operador dialog".
--
--   * The PIN is NOT stored: it is always on (`siempreHabilitado`), and the CHECK forbids storing `'PIN'`.
--   * `metodo` is not an enum: the app validates it against the catalog, so adding a method needs no ALTER TYPE.
--   * No seed, no backfill, and no `fsj.crear_tenant_interno` change: every new farmacia starts with PIN only.
--   * fsj_app: SELECT/INSERT (default privileges, 0000) + DELETE. The set is replaced by delete + insert; no UPDATE.
--     RLS ENABLE + FORCE + policy through `fsj.setup_tenant_table`.
--
-- Rollback: prisma/rollbacks/20261203150000_0142_metodo_verificacion_habilitado.down.sql, as a NEW forward migration,
-- AFTER deploying the code that no longer reads the table (docs/rollbacks/verificacion-metodos.md).

CREATE TABLE IF NOT EXISTS fsj.metodo_verificacion_habilitado (
  tenant_id uuid NOT NULL REFERENCES fsj.tenant (id),
  metodo    text NOT NULL,
  PRIMARY KEY (tenant_id, metodo),
  CONSTRAINT metodo_verificacion_habilitado_metodo_check CHECK (metodo ~ '^[A-Z][A-Z_]{1,29}$' AND metodo <> 'PIN')
);

COMMENT ON TABLE fsj.metodo_verificacion_habilitado IS
  '0142. A row = this farmacia accepts this optional verification method when an empleado identifies themselves in a cuenta de sector. The PIN is always on and never stored. fsj_app: SELECT/INSERT/DELETE, no UPDATE.';

SELECT fsj.setup_tenant_table('fsj.metodo_verificacion_habilitado');

GRANT DELETE ON fsj.metodo_verificacion_habilitado TO fsj_app;
REVOKE UPDATE ON fsj.metodo_verificacion_habilitado FROM fsj_app;
