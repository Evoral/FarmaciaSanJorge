# Rollback: HUELLA operador verification method

Spec: `openspec/specs/cuentas-de-sector/spec.md`.

- Schema: `fsj.credencial_operador (tenant_id, usuario_id, metodo, hash, creado_en, actualizado_en)`, migration
  `20261203120000_0141_credencial_operador`, down script
  `prisma/rollbacks/20261203120000_0141_credencial_operador.down.sql` (drops the table).
- Order:
  1. Revert the code commits first (domain, application, infrastructure, UI, seed) so nothing reads or writes `fsj.credencial_operador`.
  2. Apply `prisma/rollbacks/20261203120000_0141_credencial_operador.down.sql` as a **new forward migration**.
- What is lost: every enrolled `HUELLA` credential; empleados must enroll again if the feature is restored.
- What is NOT lost: `fsj.usuario.pin_hash` and all existing audit rows.
