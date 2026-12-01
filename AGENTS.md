<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Farmacia San Jorge — agent guide

Single source of truth for every coding agent (Claude, Codex, Copilot, Cursor...).
`CLAUDE.md` only imports this file. Vendor memories and personal configs are
NOT shared between agents: any rule that matters for this repo belongs here.

Pharmacy compounding management (recetas magistrales, stock, libro recetario,
cierres): a multi-tenant modular monolith on Next.js 16 (App Router), React 19,
Prisma 7 + Postgres (Supabase, schema `fsj`), zod 4, decimal.js, Tailwind 4.

## Commands

| Task | Command |
|---|---|
| Dev server | `npm run dev` |
| Typecheck | `npm run typecheck` |
| Lint (includes architecture boundaries) | `npm run lint` |
| Unit tests | `npm test` |
| DB tests (opt-in, `FSJ_DB_TESTS=yes`, real DB inside rolled-back tx) | `npm run test:db` |
| Regenerate Prisma client | `npm run db:generate` |
| Validate specs | `npm run specs:validate` |

Migrating the second database (`.env.prod`): exact command in `docs/deploy.md` §4
(`DOTENV_CONFIG_PATH`); quote it verbatim, don't improvise one.

CI (`.github/workflows/ci.yml`) runs typecheck → lint → test → build.
`.env.desarrollo` is a local Supabase Postgres in Docker (dev + DB tests, `npm run db:local:start`,
`docs/local-db.md`); `.env.prod` is hosted. Never run `prisma migrate reset`, `supabase db reset`,
`supabase stop --no-backup` or any destructive DB command: the local DB holds the user's dev data.

## Architecture (non-negotiable)

- Business logic lives in `modules/<modulo>/{domain,application,infrastructure,ui}`,
  never in `app/`. `app/` is routing plus thin Server Actions. Module map:
  `modules/README.md`.
- `domain/` is pure: no Prisma, no `shared/db`, no Next, no `infrastructure/`.
- `app/**` reaches a module only through its `application/` use cases.
- Every use case is defined with `defineCommand` / `defineQuery`
  (`shared/usecase.ts`): `requireSession → authorize → zod → withTenantTransaction → audit`.
  Never open a tenant transaction directly; the audit record is written inside
  the same transaction.
- Money and quantities use `decimal.js` (`shared/decimal`), never JS `number` arithmetic.
- Schema changes: new migration in `prisma/migrations/` (triggers, RLS and grants
  are hand-written SQL) plus its `prisma/rollbacks/<migration>.down.sql`.
- `SECURITY DEFINER` functions bypass RLS: always `SET search_path = fsj, extensions`;
  if they take `p_tenant_id`, refuse it first when `IS DISTINCT FROM fsj.current_tenant_id()`.
  Never grant EXECUTE to PUBLIC; new `fsj` routines reach `fsj_app` by default privileges,
  so `REVOKE ... FROM fsj_app` the ones the app must not call (migration 0101).
  Exception: `fsj.plataforma_*` (superadmin, no tenant) take `p_tenant_id` without that check; they derive the actor
  from the session token hash first (`fsj.plataforma_actor`, 0124).
- A new per-tenant seed (parámetro, default row) goes in `fsj.crear_tenant_interno` (a migration that replaces it,
  0125), never in `scripts/create-tenant.ts`: the script and the `/plataforma` alta both call that one function.
- Every new `fsj` table gets RLS `ENABLE` + `FORCE` and a policy. A read across tenants goes
  through a `SECURITY DEFINER` function returning only the columns it needs (0119).
- Every new FK gets an index on `(tenant_id, fk)`, except actor FKs to `usuario`.
  `tests/db/catalogo-guardas.test.ts` checks both rules; add an exception there only after reading the queries.
- `fsj.current_tenant_id()` raises `TN001` when no tenant is set. A trigger that asks
  "is there a tenant?" uses `fsj.tenant_id_o_null()` (0122).
- Every rejection of a public auth endpoint returns the same response and takes the same time
  (`AUTH_POLICY.loginFallidoMinimoMs`); don't add work to a rejection path without checking that floor.
- `DIRECT_URL` (owner, bypasses RLS) is never read by runtime code nor added to
  `shared/env.ts`; only `scripts/` and `prisma.config.ts` read it.

The ESLint config enforces most of these rules. Full rationale: `docs/architecture.md`.

## Conventions

- **Language**: business vocabulary in Spanish (modules, identifiers such as
  `calcularPrecioFinal`, UI copy). Code comments and technical docs in English.
- **Comments explain why, never what or when.** Write one only for what the code cannot say: a hidden constraint,
  a security/transaction reason, a business rule's source, a spec link. No history (phases, dates, `DP-`/`M0x`,
  "reverted"), no caller lists, no restated AGENTS.md rules, no narration of the next line. Applied migrations are
  never edited, not even their comments (Prisma checksums them).
- **Forms keep user input on error.** Every Server Action form uses
  `shared/ui/use-form-submit.ts` (React 19 otherwise resets the form on every
  submit). Only reset on success; on error mark the offending field
  (`shared/ui/field-errors.ts`). Losing a long pharmacy form to one bad field is a bug.
- **A native `<dialog>` stays mounted when closed.** A form inside it keeps its last action state (errors) unless
  the dialog unmounts its content on close or remounts the form with `key={apertura}` bumped on each opening/closing.
- **Edit offers what the alta offers.** A create form and its edit form share one
  component; an option added to one (e.g. "Pagada", the live price) appears in both
  unless the spec states why not. Don't gate options by `mode !== "editar"` by default.
- **A list's search box only filters.** Enter, the last row or a suggestion filter the list; it never opens a
  record or another page (`Combobox` with `enterRunsAction`, `shared/ui/buscador-navegable.tsx`). Records open from the list.
- **Layouts respond to their container, not the viewport.** Inside a `.split-layout` column, aside, panel, dialog or card, use
  `@container` + `@lg:`/`@3xl:`/`@5xl:` (not `md:`/`lg:`/`xl:`): at a 1366px screen the main column is ~600px. An `auto`
  grid track next to `minmax(0,…fr)` ones collapses them to zero unless the container query guarantees the room.
  Everything must work at 375px with no horizontal scroll.
- **Adding something leaves the cursor in it.** Every "Agregar ..." button focuses the first field of what it added
  (`agregarYEnfocar` + `data-fila`, `shared/ui/enfocar-al-agregar.ts`): the user types right away, never clicks the new field first.
- Reuse `shared/ui/` primitives (forms, filters, dialogs, pagination, toasts)
  and `shared/format/` before writing new ones.
- **Shared sessions (cuentas de sector).** A Server Action that runs an acción
  listed in `PERMISOS_CON_PIN_CONFIGURABLES` or `PERMISOS_CON_PIN_SIEMPRE` wraps its body in `conOperador`
  (`shared/auth/operador-context.ts`); never read the acting user from anywhere
  but `session.usuario`. Spec: `openspec/specs/cuentas-de-sector/spec.md`.
- Follow the patterns of the nearest existing module; don't introduce new ones
  without a reason stated in the change.

## File size and structure

Detail, refactor procedure and per-module status: `docs/module-structure.md`.

- **Files stay under 500 lines** (ESLint `max-lines` warns). Don't grow a file past it; split it in its own
  `refactor:` commit that only moves code (no renames, signature or behavior changes), with no barrel re-exports.
- **`infrastructure/` splits by flow.** `<flujo>-repository.ts`: a flow's writes with their locks and in-transaction
  reads. `<pantalla>-queries.ts`: read models for screens and listings, no locks or writes. Never a catch-all file.
- **`ui/` splits by screen.** Over ~300 lines a screen becomes a folder: orchestrator, `use-*.ts` hooks, cohesive
  subcomponents per file. Business calculations go to `domain/`; `*.utils.ts` is presentation only.
- A module imports only its own `infrastructure/`; another module's data comes through its `application/`.

## How to work

- **Go straight to the fix.** Locate the cause with targeted searches, make the
  minimal change that fits existing patterns. Don't explore the whole repo.
- **Don't run or edit tests, builds or browser checks unless the task asks for it.**
  CI is the gate. When you finish, state what you did NOT verify.
- **Read only what the task needs.** Use the index below; never read
  `docs/plan-implementacion.md` end to end (950 lines, historical) — search it
  for the specific `M0x` / `DP-xx` / `INV-xx` reference instead.

### By change size

| Change | Do |
|---|---|
| Small fix (1–2 files) | Just fix it. |
| Feature or business-rule change | Read/update `openspec/specs/<feature>/spec.md` first. A new feature goes through `openspec/changes/<change>/` (workflow: `openspec/README.md`). If the implementation changes a rule, update the spec in the same commit. |
| Schema change or multi-module change | Spec + `docs/rollbacks/<feature>.md` + `.down.sql`. Prefer a review by a different agent/vendor than the one that implemented it. |

### Keeping this file useful

- Add a rule here only when an agent made the same mistake twice, or when a
  decision would surprise a newcomer. One line per rule.
- Keep it short: this file is loaded on every task. Detail goes in `docs/`.
- If you find something here that contradicts the code, say so; don't silently follow either.

## Where to find things

| Before touching... | Read |
|---|---|
| Any business feature | `openspec/specs/<feature>/spec.md` (most specs link the code they govern) |
| A module you don't know | `modules/README.md` (module map) |
| Splitting a large file, the refactor plan | `docs/module-structure.md` |
| Auth, sessions, permissions | `shared/auth/README.md` |
| Auditing | `shared/audit/README.md` |
| DB roles, RLS, tenancy, Supabase setup | `docs/architecture.md`, `README.md` |
| Deploy | `docs/deploy.md` |
| Dependency updates (Dependabot) | `docs/dependencies.md` |
| Reverting a shipped feature | `docs/rollbacks/<feature>.md` |
| Original plan (modules `M00`–`M16`, invariants `INV-*`, pending decisions `DP-*`) | `docs/plan-implementacion.md` — search, don't read |
| Ideas and changes not yet archived | `openspec/changes/<change>/` — not a source of truth until archived |
