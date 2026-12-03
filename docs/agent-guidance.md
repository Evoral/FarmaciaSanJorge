# Agent guidance: how rules reach coding agents

How this repo tells agents (Claude, Codex, Copilot, Cursor...) what to do, why it is split the way it is, how to add a
rule, and what to copy into another project. Decision record: `openspec/changes/archive/2026-12-03-guia-agentes-por-capas/`.

## The problem it solves

Length was never the issue (the old `AGENTS.md` was ~3k tokens). Mixing was: every task received ~40 rules with the
same weight, although it used a few. An agent follows a handful of relevant rules better than forty mixed ones. And a
rule written only in prose depends on the agent's attention; one rule we believed enforced (pure `domain/`) was not.

## Three channels, each for one kind of rule

| Kind of rule | Example | Channel | Reaches the agent |
|---|---|---|---|
| Invariant: holds for every task | layers, `defineCommand`, decimal.js, owner writes | `AGENTS.md` (one line each) | Always: every tool loads it |
| Area rule or procedure | RLS and `SECURITY DEFINER`, forms, adding a permiso | Skill `.agents/skills/fsj-*` | On demand: by its `description` or the routing table |
| Checkable rule | domain imports, transactions, owner writes, skill copies | ESLint / test / script in `npm run lint` | Always, without depending on attention |

A rule that is expensive to break never lives only in a skill: it is an invariant, and if it can be checked, a check.

### `AGENTS.md`

Core only: stack, commands, invariants, the routing table ("before touching X, load skill Y") and how to work.
`CLAUDE.md` just imports it. No nested `AGENTS.md`: each tool reads them differently (Claude Code doesn't) and an area
rule matters while designing, not only while editing inside that folder.

### Skills

| Skill | Covers |
|---|---|
| `fsj-use-case` | `defineCommand`, in-transaction operations (`application/en-tx/`), repository vs queries, `conOperador` |
| `fsj-ui-screen` | forms, dialogs, container queries, 375px, focus on add, filters + `references/catalogo.md` |
| `fsj-db-migration` | migration + rollback, RLS, grants, `SECURITY DEFINER`, tenant seeds (`references/reglas-sql.md`) |
| `fsj-permiso` | every piece of a new permiso |
| `fsj-openspec-change` | proposal, delta specs, design, tasks, archive |
| `fsj-refactor-split` | splitting a file over 500 lines |

Each `SKILL.md` has a `description` with concrete triggers (paths and task kinds), one-line rules and a final checklist.
The generic part lives in `SKILL.md`; project specifics live in `references/`.

Single source: `.agents/skills/fsj-*` (Codex reads it). `scripts/sync-skills.ts` copies it to `.claude/skills/`
(Claude Code reads that); `npm run lint` fails if the copies differ. Third-party skills are managed by the `skills` CLI
(`skills-lock.json`) and are not touched by the script.

### Checks (`npm run lint`)

- `eslint.config.mjs`: `domain/` purity (type-only imports of schema enums allowed), `app/` never imports
  `infrastructure/`, nobody opens a tenant transaction outside `defineCommand`/`defineQuery`, `max-lines` (warning).
- `scripts/sync-skills.ts --check`: skill copies in sync.
- `scripts/check-owner-writes.ts` + `scripts/owner-writes.json`: a table is written only by its owner module.
  `owners` maps every written table to its modules; `allowlist` holds the legacy cross-module writes
  (`openspec/changes/operaciones-en-transaccion/`), each with a reason. A new cross-module write fails.
- `scripts/check-owner-reads.ts` + `scripts/owner-reads.json`: a module reads only its own tables, plus the shared
  catalogs listed in `reference`. Today's cross reads are a per-file `baseline` that only shrinks: a new one fails,
  and a removed one fails until `npx tsx scripts/check-owner-reads.ts --update` locks it. `--dump` lists them by module
  pair. Prisma `include`/`select` of a related table is not detected.
- `scripts/check-module-deps.ts` + `scripts/module-deps.json`: no module imports another module's `infrastructure/`
  (alias or relative path); every cross-module import is declared in `dependencias`; no new pair of modules imports
  each other beyond `ciclosAceptados`. `--update` regenerates `dependencias` and only drops resolved cycles.
- `tests/db/catalogo-guardas.test.ts` (opt-in DB tests): RLS on every table, indexes on every FK.

## How to add a rule

1. **Is it a repeated mistake or a decision that would surprise a newcomer?** If not, don't add it.
2. **Can a machine check it?** Add the check first (ESLint rule, test or script wired into `npm run lint`), then a
   one-line mention where agents look. Prove it with a throwaway file that must fail.
3. **Does it hold for every task?** One line in `AGENTS.md` → Invariants. Keep the file under ~80 lines; if it grows,
   something there belongs in a skill.
4. **Does it apply to one area or describe steps?** Add it to the matching skill in `.agents/skills/fsj-*`: a rule
   line, plus a checklist item if it must be verified before finishing. Long detail goes in `references/`.
   Then run `npx tsx scripts/sync-skills.ts`.
5. **New area with no skill?** Create `.agents/skills/fsj-<area>/SKILL.md` (frontmatter `name` and `description` with
   triggers), add a row to the routing table in `AGENTS.md`, sync.
6. **Is it only how the user likes to work** (who applies migrations, who checks the UI)? It is personal: it goes in
   the agent's own memory, not in the repo.
7. A rule that changes business behavior also updates `openspec/specs/<feature>/spec.md` in the same commit.

New table: add it to `owners` in `scripts/owner-writes.json`. Accepted legacy cross-module write: add it to
`allowlist` with a reason that points to the change that will remove it. New shared catalog: add it to `reference`
in `scripts/owner-reads.json` with a reason; keep that list short, every entry couples all modules to its columns.

## What to take to another project

| Copy as is | Rewrite for the new project |
|---|---|
| The `AGENTS.md` skeleton: sections, routing table, "Keeping this file useful" | The invariants |
| `fsj-refactor-split`, and the generic `SKILL.md` of `fsj-ui-screen` and `fsj-use-case` | Every `references/` file (catalog, infrastructure, SQL rules) |
| `scripts/sync-skills.ts`, `scripts/check-owner-writes.ts`, `scripts/check-owner-reads.ts`, `scripts/check-module-deps.ts`, `scripts/lib/` | `scripts/owner-writes.json`, `scripts/owner-reads.json`, `scripts/module-deps.json` |
| The shape of the ESLint boundary blocks (and the flat-config override lesson below) | Paths and module names in those blocks |
| `shared/usecase.ts` (the pipeline), `use-form-submit`, `field-errors`, `enfocar-al-agregar` | Domain vocabulary |
| This document | `fsj-db-migration` if the database is not Postgres with RLS |

Rename the `fsj-` prefix (and `PREFIX` in `sync-skills.ts`). If reuse becomes frequent, publish the generic skills as
their own repo and install them with the `skills` CLI; the cost is one more repo to maintain.

### Lessons worth carrying

- **Flat config replaces, it doesn't merge.** A later block that sets the same rule for the same file drops the
  earlier options. Give each block every pattern for its files, or use a different rule name
  (`@typescript-eslint/no-restricted-imports`) for the block that must not be overridden.
- **A boundary rule needs a legal path.** "Don't touch another module's tables" without an in-transaction API made
  agents copy code (the password lockout existed in five diverging versions). Ship the rule with its alternative.
- **Measure before restricting.** A lint rule with many legitimate exceptions (viewport breakpoints on fixed panels)
  becomes noise; count and sample first.
