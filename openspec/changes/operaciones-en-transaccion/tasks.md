# Tasks — operaciones-en-transaccion

One commit per case. Each case: create the owner's `application/en-tx/<operacion>.ts` (takes `tx` first, opens no
transaction, no re-authorization), switch the callers, delete the non-owner write, update `vi.mock` paths.
Measured 2026-12-03 (Prisma calls + literal SQL; dynamic table names and SQL functions not covered).

## 1. Failed-password lockout on `usuario` (security, first)

- [x] 1.0 Only login updates `ultimoAcceso` (User decision 2026-12-03): it is the "Último acceso" column of the user
      list, and re-entering a password to sign opens no session. `cierres` and `archivo` stop setting it.
- [x] 1.1 One operation in the owner module (`auth`, next to `recordLoginFailure`/`recordLoginSuccess`).
- [x] 1.2 Remove the copies:
  - `modules/archivo/infrastructure/archivo-repository.ts:78,88`
  - `modules/cierres/infrastructure/password-firma-repository.ts:25,35`
  - `modules/libro/infrastructure/co-firma-repository.ts:69,79`
  - `modules/stock/infrastructure/co-firma-repository.ts:82,93`
- [x] 1.3 Check `auth` vs `usuarios`: both write `usuario`; state which one owns what.
  - `auth` owns authentication runtime state and self-service credentials (`intentosFallidos`, `bloqueadoHasta`, `ultimoAcceso`, `pinIntentosFallidos`, `pinBloqueado`, `pinActualizadoEn`, self-service `passwordHash`/`debeCambiarPassword`/`pinHash` updates).
  - `usuarios` owns user identity, profile, lifecycle, and admin credential resets (creating rows, `nombre`, `apellido`, `email`, `dni`, `numeroMatricula`, `estado`/`fechaBaja`/`motivoBaja`, admin `restablecerPasswordTemporal` and `limpiarPin`).

> Sections 2–6 are deferred (User decision 2026-12-03): they stay in the owner-writes allowlist until each one is
> scheduled. Only section 1 is in scope now.

## 2. `receta` state transitions (owner: `recetas`)

- [ ] 2.1 `modules/entregas/infrastructure/entrega-repository.ts:76,81,86,185,253`
- [ ] 2.2 `modules/entregas/infrastructure/retiro-vencido-repository.ts:46`
- [ ] 2.3 `modules/preparaciones/infrastructure/preparacion-repository.ts:190,267,278`
- [ ] 2.4 `modules/archivo/infrastructure/archivo-repository.ts:254`
- [ ] 2.5 `modules/libro/infrastructure/receta-coupling-repository.ts:118`
- [ ] 2.6 The operations validate with `modules/recetas/domain/receta.ts` transitions; the DB trigger stays the backstop.

## 3. Synonyms `droga_alias` (owner: `drogas`)

- [ ] 3.1 `modules/costos-proveedor/infrastructure/lista-repository.ts:84`
- [ ] 3.2 `modules/recetas/infrastructure/importacion-repository.ts:197`
- [ ] 3.3 `modules/stock/infrastructure/factura-compra-repository.ts:96`

## 4. Asientos (owner: `libro`)

- [ ] 4.1 `asiento_recetario`: `modules/preparaciones/infrastructure/asiento-repository.ts:140`
- [ ] 4.2 `asiento_contralor`: `modules/preparaciones/infrastructure/asiento-repository.ts:180`,
      `modules/stock/infrastructure/ingreso-repository.ts:161`

## 5. Drafts (decide owner first: `preparaciones` or `elaboracion`)

- [ ] 5.1 `pesada_borrador`, `insumo_borrador`, `excipiente_borrador`:
      `modules/elaboracion/infrastructure/ficha-repository.ts:214,224,242` vs
      `modules/preparaciones/infrastructure/borrador-repository.ts`

## 6. Smaller cases

- [ ] 6.1 `medico` / `paciente` from `recetas` import: `modules/recetas/infrastructure/importacion-repository.ts:93,111,149`
- [ ] 6.2 `movimiento_stock`: `modules/preparaciones/infrastructure/confirmacion-repository.ts:266` (owner `stock`)
- [ ] 6.3 `tenant`: `modules/stock/infrastructure/existencia-inicial-repository.ts:53` (owner `farmacia`)

## 7. Close

- [ ] 7.1 Re-run the measurement: zero non-owner writes outside the accepted exceptions.
- [ ] 7.2 Enable the owner-writes check (`guia-agentes-por-capas` task 1.4).
- [ ] 7.3 `typecheck`, `lint`, `test`, `build` pass locally; archive.
