# Design — guia-agentes-por-capas

Proposal: `proposal.md`. No delta specs: this changes agent tooling, not business rules.

## 1. `AGENTS.md` core (~80 lines)

| Section | Content |
|---|---|
| Next.js block | Unchanged (re-added by `next dev`) |
| Stack | One paragraph |
| Commands | Current table |
| Invariants (~13 lines) | Layers and dependency direction; `app/` only through `application/`; `defineCommand`/`defineQuery`; **only the owner module writes its tables** (see §1.1); `decimal.js`; migration + `.down.sql`; `DIRECT_URL`; no destructive DB commands; language; comments explain why; files under 500 lines; edit offers what the alta offers; `conOperador` |
| Routing | "Before touching X, load skill Y" table |
| How to work | Change-size table; don't run tests unless asked |
| Keeping this file useful | Current rule (add only after a repeated mistake) |

Moves out: SQL detail, UI detail, the refactor procedure, the module-structure detail.

### 1.1 Rule: only the owner module writes its tables

Measured 2026-12-03: 33 writes to 12 tables come from modules that don't own them. The boundary rule ("never import
another module's `infrastructure/`") had no in-transaction alternative, so agents copied code instead: the failed-password
lockout on `usuario` exists in 5 versions that already diverged (`ultimoAcceso`). Fixes: change
`operaciones-en-transaccion`.

- `AGENTS.md` invariant (one line): "A table is written only by its owner module. Another module that needs that write
  inside its own transaction calls the owner's in-transaction operation; never copy it."
- `fsj-use-case` skill: an in-transaction operation lives in the owner's `application/en-tx/<operacion>.ts`, takes the
  open `tx` as first argument, opens no transaction and does not re-authorize (the caller's `defineCommand` already
  did). It is the only cross-module write path. Checklist item: "does this flow write a table of another module?".
- Check: a script lists writes per table and module (Prisma calls and literal SQL) and fails on a new non-owner
  writer; owners and accepted exceptions in one map.

## 2. Project skills

Single source in `.agents/skills/fsj-*/`; `scripts/sync-skills.ts` copies them to `.claude/skills/`; `npm run lint`
fails when the copies differ.

```
.agents/skills/
├── fsj-db-migration/
│   ├── SKILL.md                 steps + final checklist
│   └── references/reglas-sql.md SECURITY DEFINER, RLS ENABLE+FORCE, FK indexes, crear_tenant_interno seeds,
│                                TN001 / tenant_id_o_null, REVOKE from fsj_app, rollbacks
├── fsj-use-case/
│   ├── SKILL.md                 defineCommand pipeline, permisos, audit, conOperador, auth rejection floor
│   └── references/infraestructura.md  <flujo>-repository vs <pantalla>-queries, cross-module through application/
├── fsj-ui-screen/
│   ├── SKILL.md                 use-form-submit, field-errors, dialog remount, edit mirrors create, search only
│   │                            filters, container queries, 375px, agregarYEnfocar, FilterDrawer
│   └── references/catalogo.md   one line per primitive: shared/ui, shared/format, labels, validation, time, errors
├── fsj-permiso/
│   └── SKILL.md                 every piece of a new permiso: PERMISO_CATALOGO, fsj.permiso migration, PIN lists,
│                                tests that enumerate the catalog, role editor
├── fsj-openspec-change/
│   └── SKILL.md                 the repo's change flow (proposal, delta specs, design, tasks, archive,
│                                specs:validate), so every agent has it, not only personal SDD skills
└── fsj-refactor-split/
    └── SKILL.md                 short: move only, no barrels, one commit per split, keep the name with most content
```

Selection rule: a skill is a recurring, multi-file procedure whose rules lint cannot check. Reference-only material
is a doc; checkable rules are checks. Left out: new module (covered by `fsj-use-case` + `modules/README.md`),
deploy/prod migrations (the user runs them), Dependabot (`docs/dependencies.md`).

Each `SKILL.md`:

- `description` with concrete triggers (paths and task kinds), e.g. "Use when creating or editing
  prisma/migrations, SQL functions, RLS policies or grants".
- Rules, one line each.
- A final checklist the agent walks before finishing.
- Long detail in `references/`, read on demand.

Generic core in `SKILL.md`, project specifics in `references/`, so another project copies the skill and rewrites
only its references.

`docs/module-structure.md` keeps the plan/status table and links the skill for the procedure. `docs/architecture.md`
stays as the human rationale; skills link it instead of restating it.

## 3. Automatic checks

| Rule | Mechanism | Status |
|---|---|---|
| `domain/` purity | Fix block order in `eslint.config.mjs`: domain patterns must be merged into the last block that sets `no-restricted-imports` for `modules/*/domain/**` | Bug, verified |
| Transaction guard in module UI | Widen `modules/**/*.ts` to `modules/**/*.{ts,tsx}` | Gap |
| Skill copies identical | `scripts/sync-skills.ts --check` in `lint` | New |
| Forms through `use-form-submit` | Restrict `useActionState` outside `shared/ui` | Candidate: check current usage first |
| Viewport breakpoints in module UI | Warn on `md:`/`lg:`/`xl:` in `modules/*/ui` class strings | Candidate: measure false positives first |
| RLS and FK indexes | `tests/db/catalogo-guardas.test.ts` | Exists |

## 4. Reuse in another project

| Copy as is | Rewrite per project |
|---|---|
| `AGENTS.md` skeleton (sections, routing, maintenance rule) | Invariants list |
| `fsj-refactor-split` | Primitive catalog |
| `fsj-ui-screen` core | SQL rules (Postgres/RLS specific) |
| `shared/usecase.ts`, `use-form-submit`, `field-errors`, `enfocar-al-agregar` | Domain vocabulary |
| ESLint boundary shape, `sync-skills.ts` | Routing table |

Rename the `fsj-` prefix in the new project. Alternative if reuse becomes frequent: publish the generic core as its
own skills repo installed with the `skills` CLI (cost: one more repo to maintain).
