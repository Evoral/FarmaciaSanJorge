# Infrastructure & Cross-Module Boundaries

Reference for `modules/<modulo>/infrastructure/` and `application/en-tx/`. Rationale: `docs/architecture.md` and `docs/module-structure.md`.

## File Split in `infrastructure/`

- **`<flujo>-repository.ts`**: writes for one flow plus the locks and in-transaction reads it requires (e.g. lock, re-read fresh rows, write stay together).
- **`<pantalla>-queries.ts`**: read models for screens and listings; no locks, no writes. Long raw SQL and filter builders live here.
- **`<algo>-mapper.ts`**: Prisma payload to module type, when shared by multiple queries.
- **`<algo>-sql.ts`**: SQL fragments or `where` builders shared by multiple queries.
- Pure functions with no I/O belong in `domain/`, not `infrastructure/`.
- Never create a catch-all repository file; keep files under 500 lines (`eslint` `max-lines`).

## Cross-Module Access

- **Reads:** a module imports only its own `infrastructure/`; data owned by another module comes through that module's `application/`.
- **Writes in transaction:** live in `<owner>/application/en-tx/<operacion>.ts`.
  - Signature: `(tx: Prisma.TransactionClient, ...args)` — `tx` is always the first argument.
  - Opens no transaction (`withTenantTransaction` is owned by the caller's `defineCommand`).
  - Does not re-authorize (the caller's `defineCommand` already authorized the action).
  - Enforced by `scripts/check-owner-writes.ts` and `scripts/owner-writes.json` during `npm run lint`.

## Related Docs

- Auth, sessions, permissions: `shared/auth/README.md`
- Auditing: `shared/audit/README.md`
- Module map: `modules/README.md`
