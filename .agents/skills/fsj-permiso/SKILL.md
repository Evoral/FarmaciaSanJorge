---
name: fsj-permiso
description: Use when adding, renaming, or removing a permiso in modules/auth/domain/permisos.ts, fsj.permiso, PIN-gated actions, or role assignment UI.
---

# Adding or Changing a Permiso

## Rules

- Define every permiso and its category (`operativo`, `consulta`, `gestion`, `sistema`) in `PERMISO_CATALOGO` (`modules/auth/domain/permisos.ts`).
- Keep `fsj.permiso` in sync with `PERMISO_CATALOGO` via a new migration (plus `.down.sql` and rollback doc); `tests/db/auth-permisos.test.ts` asserts exact parity.
- Classify `operativo` permisos carefully: `ADMINISTRADOR` never holds `operativo` permisos implicitly.
- If the action can require an empleado PIN in a cuenta de sector, add it to `PERMISOS_CON_PIN_CONFIGURABLES` (and `PERMISOS_CON_PIN_POR_DEFECTO` + `fsj.crear_tenant_interno` if enabled by default) or `PERMISOS_CON_PIN_SIEMPRE`.
- Update role-assignment UI/help (`modules/usuarios/domain/ayuda-permisos.ts`) for any non-`sistema` permiso.
- Update tests that enumerate the catalog (`tests/unit/auth-permisos.test.ts`, `tests/unit/usuarios-roles.test.ts`, `tests/db/auth-permisos.test.ts`, `tests/unit/cuentas-de-sector-verificar-operador.test.ts`).

## Steps

1. Add the permiso key and category to `PERMISO_CATALOGO` in `modules/auth/domain/permisos.ts`.
2. Add it to `PERMISOS_CON_PIN_CONFIGURABLES` / `PERMISOS_CON_PIN_POR_DEFECTO` / `PERMISOS_CON_PIN_SIEMPRE` if it is a PIN-gated sector-account action, and wrap its Server Action in `conOperador`.
3. Create a migration inserting/updating `fsj.permiso` (and `fsj.crear_tenant_interno` if `PERMISOS_CON_PIN_POR_DEFECTO` changed) with its `.down.sql`.
4. Add its help description in `modules/usuarios/domain/ayuda-permisos.ts` if assignable to roles.
5. Update authorization matrix and catalog-parity tests.

## Final Checklist

- [ ] `PERMISO_CATALOGO` and `fsj.permiso` migration match in code and category.
- [ ] PIN lists (`PERMISOS_CON_PIN_*`) and `conOperador` wrapper match if sector-account PIN applies.
- [ ] `modules/usuarios/domain/ayuda-permisos.ts` covers the new permiso (unless `sistema`).
- [ ] `tests/db/auth-permisos.test.ts`, `tests/unit/usuarios-roles.test.ts`, and `tests/unit/cuentas-de-sector-verificar-operador.test.ts` stay consistent.
