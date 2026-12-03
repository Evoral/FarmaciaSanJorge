# Propuesta — Guía para agentes por capas

> **Estado:** propuesta aprobada para planificar (User decision 2026-12-03). No implementada.

## Por qué

`AGENTS.md` (161 líneas, ~3k tokens) no es un problema de tamaño sino de mezcla: cada tarea recibe las ~40 reglas
con el mismo peso, aunque solo usa unas pocas. Mezcla tres tipos de información que conviene entregar por canales
distintos: invariantes (valen siempre), reglas de un área (DB, UI) y procedimientos (pasos).

Además, una regla que se creía forzada no lo está: en `eslint.config.mjs` el bloque `modules/**/*.ts` redefine
`no-restricted-imports` después del bloque de `domain/`, y en flat config la última definición reemplaza a la anterior.
Un archivo de `modules/*/domain/` que importa Prisma o `next/headers` pasa el lint (verificado 2026-12-03). Hoy no hay
violaciones, pero porque los agentes leen `AGENTS.md`, no porque algo lo impida.

Y la reutilización depende de un catálogo que no existe: `shared/ui/` tiene 43 archivos sin índice, y `shared/labels`,
`shared/validation`, `shared/time` y `shared/errors` no se mencionan en ningún lado.

## Qué hace

Reparte la guía en tres canales, cada uno con lo que mejor entrega:

1. **`AGENTS.md` núcleo (~80 líneas):** invariantes, comandos, tabla de enrutamiento ("si tocás X, cargá la skill Y")
   y cómo trabajar.
2. **Skills del proyecto (`fsj-*`):** reglas de área y procedimientos, cargadas solo cuando la tarea las necesita.
3. **Chequeos automáticos (ESLint, tests, scripts):** todo lo verificable, que no depende de la atención del agente.

## Decisiones del usuario (2026-12-03)

1. **Sin `AGENTS.md` anidados.** Cada herramienta los lee distinto (Claude Code no los lee) y la regla de un área
   importa al diseñar, no solo al editar dentro de su carpeta.
2. **Una regla cara de romper no vive solo en una skill.** Las skills se cargan por coincidencia de descripción o por
   la tabla de enrutamiento; los invariantes quedan en `AGENTS.md` y, si se pueden verificar, en lint o tests.
3. **Fuente única de skills en `.agents/skills/`**, copiadas a `.claude/skills/` por script, con un chequeo que falla
   si las copias difieren. El CLI `skills` ya instala las de terceros en ambas carpetas; las propias siguen el mismo
   esquema.
4. **Cada skill separa núcleo genérico de lo propio del proyecto:** el `SKILL.md` tiene reglas y pasos reutilizables;
   `references/` tiene lo específico (catálogo, reglas SQL de `fsj`). Reciclar en otro proyecto es copiar la skill y
   reescribir sus referencias.
5. **Las reglas de forma de trabajar del usuario** (aplicar migraciones, verificar la UI, worktrees, estado del gate
   de CI) quedan fuera: cambian seguido y son personales, no de diseño.

## Fuera de alcance

- Patrones de diseño nuevos (se discuten aparte).
- Cambios de comportamiento de la app.

## Riesgo

Bajo: no toca código de runtime. El arreglo de ESLint puede revelar violaciones nuevas; hoy no hay (verificado con
`rg` sobre `modules/*/domain`).
