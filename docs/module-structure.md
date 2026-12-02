# Module structure and the large-file refactor

How files inside `modules/<modulo>/` are split, and the plan for bringing the existing large files in line.
The rules in `AGENTS.md` ("File size and structure") are the short version; this is the detail.

## Target structure

`application/` is already one use case per file (`defineCommand` / `defineQuery`). The split below is about the
layers under it and the UI.

### `infrastructure/`: split by flow, reads for screens apart

- **`<flujo>-repository.ts`**: the writes of one flow plus the locks and in-transaction reads they need.
  A command that locks, re-reads fresh rows and writes (e.g. confirming a preparación) keeps those three in one
  file: separating "reads" from "writes" would put the transactional reads on the wrong side.
- **`<pantalla>-queries.ts`**: read models for screens and listings. No locks, no writes. Long raw SQL and
  filter builders live here; they change for UI reasons, not business ones.
- **`<algo>-mapper.ts`**: Prisma payload → module type, when a mapper is shared by several queries.
- **`<algo>-sql.ts`**: SQL fragments or `where` builders shared by several queries.
- A pure function with no I/O does not belong in `infrastructure/`: move it to `domain/`.
- A module imports only its own `infrastructure/`. Data owned by another module goes through that module's
  `application/`.

### `ui/`: split by screen

A screen over ~300 lines becomes a folder named after it:

```
ui/<pantalla>/
├── <pantalla>.tsx          orchestrator: composes, wires actions, no business logic
├── <pantalla>-contexto.tsx shared state when several subcomponents need it
├── use-<algo>.ts           state, autosave queues, action wiring
├── <subcomponente>.tsx     cohesive subcomponents of one part of the screen
└── <pantalla>.utils.ts     presentation helpers only (labels, formatting)
```

Subcomponents are grouped by cohesion (a file may hold several small components of one part of the screen) rather than
one tiny file each. Business calculations (stock shortfalls, quantities to weigh, groupings that decide what gets persisted) go to
`domain/`, where they are pure and unit-testable. Small screens stay as single files in `ui/`, as today.

### Example: `modules/preparaciones/` after its refactor

```
modules/preparaciones/
├── application/                       unchanged
├── domain/
│   ├── asiento-receta.ts              + asientoSistemaDe
│   ├── stock-pesaje.ts                faltanteDeStock, excipienteAPesar, lotesIniciales
│   └── ...
├── infrastructure/
│   ├── preparacion-repository.ts      start, actions, discard, receta transition
│   ├── confirmacion-repository.ts     partidas, egresos, reservas, pesada real
│   ├── asiento-repository.ts          libro recetario + contralor
│   ├── etiqueta-repository.ts
│   ├── borrador-repository.ts         pesada, excipiente, insumos drafts
│   ├── listado-queries.ts             listPreparaciones
│   ├── pendientes-queries.ts          pending recetas, items, componentes
│   ├── en-curso-queries.ts
│   ├── toma-queries.ts                getRecetaDeToma
│   ├── toma-mapper.ts                 fichaDeToma, textoExcipienteUsado
│   ├── filtro-receta-sql.ts           condicionesRecetaSql, whereReceta, wherePestana
│   └── etiqueta-pdf*.ts               unchanged
└── ui/
    ├── pesaje-en-toma/
    │   ├── pesaje-en-toma.tsx
    │   ├── pesaje-contexto.tsx
    │   ├── use-autoguardado-borrador.ts
    │   ├── filas-insumos.tsx
    │   ├── fila-excipiente.tsx
    │   ├── cantidad-real.tsx
    │   └── pesaje.utils.ts
    └── ...
```

## Refactor procedure (one module at a time)

1. Before starting, write the module's target tree (like the example above) and get it approved.
2. Branch `refactor/<modulo>` from `master`. No feature work in that module until the branch is merged.
3. One commit per file split (`refactor(<modulo>): split <archivo>`). A split only **moves** code:
   no renames, no signature changes, no behavior changes. Fixes found on the way go in separate commits
   after the moves, or are noted for later.
4. Update every importer and every `vi.mock(...)` path directly. No barrel file re-exporting the old path:
   it would keep the catch-all surface alive for tests and agents.
5. The file that keeps most of the original content keeps its name, so `git log --follow` keeps the history.
6. Touch another module only when the split requires it (an importer outside the module, a shared type).
7. Before pushing, run locally: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
   Push and merge only when all four pass; then start the next module.
8. A module's `app/` pages may go in a second branch of the same module; the next module starts only after both are merged.

## Plan and status

The list is what `max-lines` flags (blank lines and comments excluded); the counts in parentheses are raw lines.
Files under `app/` move with the module whose screens they render.

| # | Module | Files over 500 lines | Status |
|---|---|---|---|
| 0 | Rules | `AGENTS.md`, this document, ESLint `max-lines` | done |
| 1 | preparaciones | `infrastructure/preparacion-repository.ts` (2553), `ui/pesaje-en-toma.tsx` (1343), `application/confirmar-preparacion.ts` (709), `ui/confirmar-form.tsx` (662), `app/(app)/preparaciones/page.tsx` (672), `app/(app)/preparaciones/recetas/[recetaId]/page.tsx` (574) | done |
| 2 | recetas | `ui/receta-form.tsx` (1410), `infrastructure/receta-repository.ts` (1100), `domain/receta-pdf-parser.ts` (792) | done |
| 3 | stock | `ui/planilla-existencia-inicial.tsx` (1891, verify it in the browser before splitting), `infrastructure/partida-repository.ts` (1500), `ui/importar-factura-form.tsx` (714), `ui/elaborar-lote-form.tsx` (646), `application/importar-planilla-excel.ts` (579), `app/(app)/partidas/[id]/page.tsx` (551) | done |
| 4 | costos-proveedor | `infrastructure/costo-proveedor-repository.ts` (778), `ui/importar-lista-form.tsx` (598) | done |
| 5 | cierres | `infrastructure/cierre-repository.ts` (656) | done |
| 6 | elaboracion | `infrastructure/ficha-repository.ts` (583) | done |
| 7 | ayuda | `domain/guia-entradas.ts` (587): help content, kept whole: one plain data array, exempt from `max-lines` in `eslint.config.mjs` | done |
| 8 | shared/ui | `date-input.tsx` (616) | pending |

Test files, seeds and `generated/` are out of scope.
