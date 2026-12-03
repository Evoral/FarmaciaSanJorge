# Rollback: Per-farmacia operador verification methods

Spec: `openspec/specs/cuentas-de-sector/spec.md`.

- Schema: `fsj.metodo_verificacion_habilitado (tenant_id, metodo)`, migration
  `20261203150000_0142_metodo_verificacion_habilitado`, down script
  `prisma/rollbacks/20261203150000_0142_metodo_verificacion_habilitado.down.sql` (drops the table).
- Order:
  1. Revert the code commits first (domain, application, infrastructure, UI, seed) so nothing reads or writes `fsj.metodo_verificacion_habilitado`.
  2. Apply `prisma/rollbacks/20261203150000_0142_metodo_verificacion_habilitado.down.sql` as a **new forward migration**.
- What is lost: which optional verification methods each farmacia had switched on.
- What is NOT lost: the PIN (always enabled, never stored in this table), enrolled credentials in `fsj.credencial_operador`, and all existing audit rows.
