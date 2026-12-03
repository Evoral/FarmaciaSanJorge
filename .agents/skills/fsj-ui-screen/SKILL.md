---
name: fsj-ui-screen
description: Use when building or editing UI screens, forms, dialogs, filters, or components in modules/*/ui/ or app/.
---

# UI Screens, Forms & Layout

## Rules

- Use `shared/ui/use-form-submit.ts` on every Server Action form so user input is preserved on error; reset only on success and highlight invalid fields via `shared/ui/field-errors.ts`.
- Unmount `<dialog>` form content on close or bump `key={apertura}` on each open/close so stale action errors do not persist.
- Share one form component between create and edit; offer the same options in both unless a spec explicitly differs.
- Keep list search boxes strictly for filtering (`Combobox` with `enterRunsAction`, `shared/ui/buscador-navegable.tsx`); never open a record or route from a list search input.
- Use container queries (`@container` + `@lg:`/`@3xl:`/`@5xl:`) instead of viewport breakpoints (`md:`/`lg:`/`xl:`) inside `.split-layout`, asides, panels, dialogs, or cards, and ensure 375px works with no horizontal scroll.
- Focus the first field of newly added rows on every "Agregar ..." action using `agregarYEnfocar` + `data-fila` (`shared/ui/enfocar-al-agregar.ts`).
- Reuse `shared/ui/` primitives (including `FilterDrawer`, `FilterPopover`, `FilterForm`), `shared/format/`, `shared/labels/`, `shared/validation/`, `shared/time/`, and `shared/errors/` before creating new helpers.
- Split screens over ~300 lines into `ui/<pantalla>/` (orchestrator, `use-*.ts` hooks, cohesive subcomponents, `*.utils.ts` for presentation only; business calculations belong in `domain/`).
- Check [references/catalogo.md](references/catalogo.md) before writing any new UI component, formatter, label map, or validator.

## Steps

1. Check [references/catalogo.md](references/catalogo.md) for existing primitives, formatters, labels, and validators.
2. Put any business calculation in `modules/<modulo>/domain/`, keeping `*.utils.ts` presentation-only.
3. Wire forms with `useFormSubmit` and `useFieldErrors`; wrap PIN-gated Server Actions in `conOperador`.
4. Verify layout with `@container` queries (no `auto` grid track starving `minmax(0, ...fr)`) and 375px width.

## Final Checklist

- [ ] Forms use `use-form-submit.ts` and `field-errors.ts` (no lost input on validation error).
- [ ] Dialog forms reset/remount on open/close (`key={apertura}` or conditional mount).
- [ ] Create and edit share the same component and options unless spec says otherwise.
- [ ] List search inputs only filter; dynamic "Agregar ..." rows call `agregarYEnfocar`.
- [ ] Container queries (`@container`) used inside split layouts/cards/dialogs; works at 375px.
- [ ] Existing `shared/` primitives reused (checked `references/catalogo.md`).
