# Tasks — guia-agentes-por-capas

Order matters. Design: `design.md`.

## 1. Enforcement first (it protects the moves below)

- [x] 1.1 Fix `eslint.config.mjs` so `modules/*/domain/**` keeps its boundary patterns. The domain block now uses
      `@typescript-eslint/no-restricted-imports` (a separate rule no other block can override). Proven with throwaway
      files: Prisma client, `shared/db`, `next/*` and value imports of enums fail in `domain/`.
      The fix exposed 2 hidden violations (`auditoria/domain/presentacion.ts`, `preparaciones/domain/listado.ts`), both
      `import type` from `@/generated/prisma/enums`. Decision: domain may import schema enums type-only
      (`allowTypeImports`); duplicating `TipoAccion` (25 values) locally would drift.
- [x] 1.2 Widen the transaction-guard block to `modules/**/*.{ts,tsx}` (no `.tsx` was importing a restricted path).
- [x] 1.3 Remove history from the `eslint.config.mjs` comments, keep only the why.
- [ ] 1.4 Owner-writes check (design §1.1) with an explicit allowlist of the 33 writes measured on 2026-12-03, so new
      cross-module writes fail without touching the existing ones. `operaciones-en-transaccion` empties the list later.

## 2. Skills

- [ ] 2.1 `scripts/sync-skills.ts` (copy `.agents/skills/fsj-*` to `.claude/skills/`, `--check` mode) wired into `lint`.
- [ ] 2.2 `fsj-db-migration` (+ `references/reglas-sql.md`).
- [ ] 2.3 `fsj-use-case` (+ `references/infraestructura.md`).
- [ ] 2.4 `fsj-ui-screen` (+ `references/catalogo.md`, built from the real exports of `shared/`).
- [ ] 2.5 `fsj-refactor-split` (short); `docs/module-structure.md` keeps the status table and links it.
- [ ] 2.6 `fsj-permiso`.
- [ ] 2.7 `fsj-openspec-change` (from `openspec/README.md` + `openspec/config.yaml`).

## 3. `AGENTS.md` core

- [ ] 3.1 Rewrite to ~80 lines: invariants, commands, routing table, how to work.
- [ ] 3.2 Check every rule removed from `AGENTS.md` landed in a skill, a doc or a check (no rule lost).

## 4. Candidates (decide after measuring)

- [ ] 4.1 Count `useActionState` uses outside `shared/ui`; restrict it if they are zero or migratable.
- [ ] 4.2 Count `md:`/`lg:`/`xl:` in `modules/*/ui`; add a warning rule if false positives are few.

## 5. Archive

- [ ] 5.1 `typecheck`, `lint`, `test`, `build` pass locally; archive the change.
