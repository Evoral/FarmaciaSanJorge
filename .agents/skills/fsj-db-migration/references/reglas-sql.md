# Project SQL Rules (`fsj` schema)

Reference for `prisma/migrations/` in Farmacia San Jorge. Rationale: `docs/architecture.md`.

## RLS & Cross-Tenant Reads

- Every new `fsj` table gets `ALTER TABLE fsj.<t> ENABLE ROW LEVEL SECURITY;`, `ALTER TABLE fsj.<t> FORCE ROW LEVEL SECURITY;`, and a `CREATE POLICY` scoped to `fsj.current_tenant_id()`.
- Cross-tenant reads go through a `SECURITY DEFINER` function returning only the columns it needs (pattern: migration `0119`).
- `tests/db/catalogo-guardas.test.ts` checks RLS and `(tenant_id, fk)` index coverage across all `fsj` tables; only add an exception there after inspecting the actual queries.

## `SECURITY DEFINER` & Grants

- Always declare `SET search_path = fsj, extensions`.
- If the routine accepts `p_tenant_id`, reject first when `p_tenant_id IS DISTINCT FROM fsj.current_tenant_id()`.
- **Exception:** `fsj.plataforma_*` (superadmin, no tenant) accept `p_tenant_id` without that check; they derive the actor from the session token hash first (`fsj.plataforma_actor`, migration `0124`).
- Never grant `EXECUTE` to `PUBLIC`.
- New `fsj` routines reach `fsj_app` via default privileges, so explicitly `REVOKE ALL ON FUNCTION ... FROM fsj_app` for any routine the runtime app must not call (migration `0101`).

## Tenant Context in Triggers

- `fsj.current_tenant_id()` raises `TN001` when no tenant is set.
- A trigger that asks "is there a tenant?" must call `fsj.tenant_id_o_null()` instead (migration `0122`).

## Per-Tenant Seeds

- A new per-tenant seed (parámetro, default row, `accion_con_pin`, etc.) goes in `fsj.crear_tenant_interno` (a migration that replaces it, pattern: migration `0125`), never in `scripts/create-tenant.ts`.
- Both `scripts/create-tenant.ts` and `/plataforma` alta call `fsj.crear_tenant_interno`.

## Applying Migrations

- Local dev DB (`.env.desarrollo`): `npm run db:local:start` (`docs/local-db.md`).
- Hosted DB (`.env.prod`): follow `docs/deploy.md` §4 (`DOTENV_CONFIG_PATH`) verbatim; never improvise.
- `DIRECT_URL` (owner, bypasses RLS) is read only by `scripts/` and `prisma.config.ts`, never by runtime code or `shared/env.ts`.
