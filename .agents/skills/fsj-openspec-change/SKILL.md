---
name: fsj-openspec-change
description: Use when proposing, specifying, designing, implementing, or archiving a feature or business-rule change in openspec/.
---

# OpenSpec Change Workflow

Source: `openspec/README.md` and `openspec/config.yaml`.

## Rules

- Put a new feature or multi-module change through `openspec/changes/<change>/` (`proposal.md`, delta `specs/<feature>/spec.md`, `design.md`, `tasks.md`).
- A small fix that changes an existing rule can update `openspec/specs/<feature>/spec.md` directly in the same commit.
- Record user decisions with date (`User decision (YYYY-MM-DD)`), scope, and explicit out-of-scope in `proposal.md`.
- Keep one capability per feature folder at `openspec/specs/<feature>/spec.md` and preserve rule IDs (`R7`, `V3`, etc.) in requirement names.
- Never drop an existing rule silently; move removed rules under `REMOVED` with their reason.
- List migration, `prisma/rollbacks/<migration>.down.sql`, and `docs/rollbacks/<feature>.md` in `tasks.md` for any schema change.
- Validate specs with `npm run specs:validate` before archiving.

## Steps

1. **Propose:** create `openspec/changes/<change>/proposal.md` with why, scope, out-of-scope, and dated user decisions.
2. **Specify & design:** write delta specs (`ADDED` / `MODIFIED` / `REMOVED` in `specs/<feature>/spec.md`), `design.md`, and `tasks.md`.
3. **Apply:** implement each task and tick off `tasks.md` as work completes.
4. **Archive:** run `npm run specs:validate`, merge deltas into `openspec/specs/<feature>/spec.md`, and move the change to `openspec/changes/archive/YYYY-MM-DD-<change>/`.

## Final Checklist

- [ ] `proposal.md` records scope, out-of-scope, and dated user decisions.
- [ ] Delta specs preserve rule IDs and place any dropped rules under `REMOVED` with reason.
- [ ] `tasks.md` is ticked off and schema changes list rollback artifacts.
- [ ] `npm run specs:validate` passes before archiving.
