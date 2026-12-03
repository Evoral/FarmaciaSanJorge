<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Farmacia San Jorge — agent guide

Single source of truth for every coding agent (`CLAUDE.md` only imports this file). Pharmacy compounding management (recetas magistrales, stock, libro recetario, cierres): multi-tenant modular monolith on Next.js 16 (App Router), React 19, Prisma 7 + Postgres (Supabase, schema `fsj`), zod 4, decimal.js, Tailwind 4.

## Commands

| Task | Command |
|---|---|
| Dev server | `npm run dev` |
| Typecheck | `npm run typecheck` |
| Lint (eslint + skill sync + owner writes/reads + module deps) | `npm run lint` |
| Unit tests | `npm test` |
| DB tests (opt-in, `FSJ_DB_TESTS=yes`, rolled-back tx) | `npm run test:db` |
| Regenerate Prisma client | `npm run db:generate` |
| Validate specs | `npm run specs:validate` |

## Invariants

- **Layers:** business logic lives in `modules/<modulo>/{domain,application,infrastructure,ui}`, never `app/`. `domain/` is pure (no Prisma client, `shared/db`, Next, or `infrastructure/`). A module imports only its own `infrastructure/`; another module's data comes through its `application/`.
- **App boundary:** `app/**` reaches a module only through its `application/` use cases.
- **Use cases:** defined via `defineCommand` / `defineQuery` (`shared/usecase.ts`), which guarantee `requireSession → authorize → zod → withTenantTransaction → audit`. Never open a tenant transaction directly.
- **Owner writes:** a table is written only by its owner module. Another module that needs that write inside its own transaction calls the owner's `application/en-tx/<operacion>.ts`; never copy it.
- **Owner reads:** a module reads another module's table only if it is a `reference` table in `scripts/owner-reads.json`; otherwise it asks the owner's `application/` (`en-tx/` inside a transaction). Existing cross reads are a baseline that only shrinks.
- **Module dependencies:** a new cross-module import is declared in `scripts/module-deps.json`; two modules never import each other beyond the listed `ciclosAceptados`.
- **Reuse before writing:** follow the patterns of the nearest existing module and reuse `shared/` (catalog: `.agents/skills/fsj-ui-screen/references/catalogo.md`); a new pattern needs a reason stated in the change.
- **Money & quantities:** use `decimal.js` (`shared/decimal`), never JS `number` arithmetic.
- **Migrations:** every schema change adds a migration in `prisma/migrations/` plus `prisma/rollbacks/<migration>.down.sql`. Applied migrations are never edited, not even comments.
- **Secrets & roles:** `DIRECT_URL` (owner, bypasses RLS) is read only by `scripts/` and `prisma.config.ts`, never runtime code or `shared/env.ts`.
- **No destructive DB commands:** never run `prisma migrate reset`, `supabase db reset`, `supabase stop --no-backup` (`.env.desarrollo` holds local dev data; `.env.prod` is hosted).
- **Language:** business vocabulary in Spanish; code comments and technical docs in English.
- **Comments:** explain why, never what or when (no phase/date/caller narration).
- **File size:** keep files under 500 lines (`eslint` `max-lines`).
- **Edit parity:** edit forms share a component with create and offer the same options unless the spec states otherwise.
- **Shared sessions:** look up every permiso you use or reuse in `PERMISOS_CON_PIN_CONFIGURABLES` / `PERMISOS_CON_PIN_SIEMPRE` (`modules/auth/domain/permisos.ts`); if it is there, the Server Action wraps its body in `conOperador` (`shared/auth/operador-context.ts`); read the acting user only from `session.usuario`.

## Routing

Open the matching skills before planning, not only before editing: a plan made without them is incomplete.

| Before planning or changing... | Open |
|---|---|
| `application/`, `infrastructure/`, or `en-tx/` | Skill `fsj-use-case` |
| `ui/` screens, forms, dialogs, filters, or layout | Skill `fsj-ui-screen` (includes `references/catalogo.md`) |
| `prisma/schema.prisma`, `prisma/migrations/`, SQL, RLS | Skill `fsj-db-migration` (includes `references/reglas-sql.md`) |
| `PERMISO_CATALOGO`, `fsj.permiso`, PIN lists, role editor | Skill `fsj-permiso` |
| Feature or business-rule change (`openspec/`) | Skill `fsj-openspec-change` |
| Splitting a file over 500 lines | Skill `fsj-refactor-split` + `docs/module-structure.md` |
| Any business feature | `openspec/specs/<feature>/spec.md` |
| Unknown module, auth, audit, DB/deploy, Dependabot | `modules/README.md`, `shared/{auth,audit}/README.md`, `docs/{architecture,deploy,dependencies}.md` |

## How to work

Go straight to the fix; don't explore the whole repo. Don't run or edit tests, builds, or browser checks unless asked (CI is the gate); state what you did NOT verify. Never read `docs/plan-implementacion.md` end to end — search it by `M0x`/`DP-xx`/`INV-xx`.

| Change | Do |
|---|---|
| Small fix (1–2 files) | Just fix it. |
| Feature or business-rule change | Read/update `openspec/specs/<feature>/spec.md` first (or `openspec/changes/<change>/` via `fsj-openspec-change`). |
| Schema or multi-module change | OpenSpec + `docs/rollbacks/<feature>.md` + `.down.sql`. Prefer review by another agent/vendor. |

## Keeping this file useful

Add a rule here only when an agent made the same mistake twice or a decision would surprise a newcomer (one line; detail goes in `docs/` or a skill). Where each kind of rule goes and how to add one: `docs/agent-guidance.md`. If something here contradicts the code, say so instead of silently following either.
