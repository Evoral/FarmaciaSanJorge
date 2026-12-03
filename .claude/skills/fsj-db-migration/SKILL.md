---
name: fsj-db-migration
description: Use when creating or editing prisma/schema.prisma, prisma/migrations/*, prisma/rollbacks/*, SQL functions, triggers, RLS policies, grants, or per-tenant seeds.
---

# Database Migrations & SQL

## Rules

- Never edit an already-applied migration, not even its comments (Prisma checksums them).
- Pair every new migration in `prisma/migrations/` with `prisma/rollbacks/<migration>.down.sql` and `docs/rollbacks/<feature>.md`.
- Write triggers, RLS policies, and grants as hand-written SQL in the migration.
- Enable and force RLS (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`) plus a policy on every new tenant table.
- Index every new foreign key on `(tenant_id, fk)` except actor FKs to `usuario`.
- Put new per-tenant seeds in the tenant-provisioning SQL function, never in TypeScript seed scripts alone.
- Never run destructive DB commands (`prisma migrate reset`, `supabase db reset`, `supabase stop --no-backup`).
- Read [references/reglas-sql.md](references/reglas-sql.md) before writing any SQL function, policy, grant, or trigger.

## Steps

1. Check `openspec/` (spec/change) and `prisma/schema.prisma` for the target schema change.
2. Generate or create the migration directory under `prisma/migrations/<timestamp>_<name>/migration.sql`.
3. Add hand-written SQL for RLS, policies, FK indexes, functions, triggers, and `REVOKE ... FROM fsj_app` grants as needed (see [references/reglas-sql.md](references/reglas-sql.md)).
4. Write the matching `prisma/rollbacks/<migration>.down.sql` and document the rollback in `docs/rollbacks/<feature>.md`.
5. Run `npm run db:generate` if `prisma/schema.prisma` changed.

## Final Checklist

- [ ] Migration has a matching `prisma/rollbacks/<migration>.down.sql` and `docs/rollbacks/<feature>.md`.
- [ ] Every new table has RLS `ENABLE` + `FORCE` and a tenant policy.
- [ ] Every new FK has an index on `(tenant_id, fk)` (or an explicit documented exception in `tests/db/catalogo-guardas.test.ts`).
- [ ] Every `SECURITY DEFINER` function sets `search_path`, validates `p_tenant_id`, and revokes `EXECUTE` from `PUBLIC` (and `fsj_app` if internal).
- [ ] Any new per-tenant seed updates `fsj.crear_tenant_interno`, not `scripts/create-tenant.ts`.
- [ ] No applied migration was modified.
