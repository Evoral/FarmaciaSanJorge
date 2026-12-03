---
name: fsj-refactor-split
description: Use when splitting a file over 500 lines (eslint max-lines) or refactoring a module's file structure under modules/ or app/.
---

# Large-File Split Procedure

Plan and per-module status live in `docs/module-structure.md`.

## Rules

- Keep every split as a pure **move**: no renames, no signature changes, no behavior changes.
- Make one commit per file split (`refactor(<modulo>): split <archivo>`), with fixes in separate commits after the moves.
- Update every importer and `vi.mock(...)` path directly; never leave a barrel file re-exporting the old path.
- Keep the original filename on the file that retains most of the content so `git log --follow` preserves history.
- Split `infrastructure/` by flow (`<flujo>-repository.ts` vs `<pantalla>-queries.ts`) and `ui/` over ~300 lines by screen (`ui/<pantalla>/`).

## Final Checklist

- [ ] Split commit contains only code moves (no behavior/signature changes).
- [ ] No barrel re-exports were added; all importers and `vi.mock(...)` paths were updated directly.
- [ ] File retaining most content kept the original name.
- [ ] All resulting files are under 500 lines (`npm run lint`).
