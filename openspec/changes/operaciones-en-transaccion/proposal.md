# Propuesta — Operaciones en transacción del módulo dueño

> **Estado:** propuesta aprobada para planificar (User decision 2026-12-03). No implementada.

## Por qué

Los comandos (`defineCommand`) abren su propia transacción, así que un módulo no puede pedirle a otro que escriba
dentro de la transacción que ya tiene abierta. Resultado medido el 2026-12-03: 33 escrituras en 12 tablas salen de
módulos que no son sus dueños.

El caso más grave es de seguridad: el bloqueo por contraseña fallida sobre `usuario` existe en `auth` y en cuatro
copias (`archivo`, `cierres`, `libro`, `stock`). Una de ellas lo dice explícitamente: *"a local copy (not an import) per
the module-boundary rule"*. Las copias ya divergieron: `cierres` y `archivo` actualizan `ultimoAcceso`, `stock` y
`libro` no.

## Qué hace

Cada módulo dueño expone **operaciones en transacción** en `application/en-tx/`: reciben el `tx` abierto, no abren
transacción y no vuelven a autorizar (ya lo hizo el `defineCommand` de quien llama). Los demás módulos dejan de
escribir tablas ajenas y llaman a esas operaciones.

## Decisiones del usuario (2026-12-03)

1. Primero se previene: el chequeo de "solo el dueño escribe" entra con una allowlist de los 33 casos actuales
   (`guia-agentes-por-capas` tarea 1.4). De los arreglos, ahora solo el bloqueo por contraseña (sección 1 de
   `tasks.md`); el resto (secciones 2 a 6) queda postergado para no tocar flujos que hoy funcionan.
2. La regla queda en `AGENTS.md` y en la skill `fsj-use-case` (change `guia-agentes-por-capas`, design §1.1).
3. Sin eventos de dominio por ahora: la llamada explícita alcanza mientras un hecho no dispare reacciones en tres o más
   módulos.

## Fuera de alcance

- Cambios de comportamiento: cada arreglo solo mueve la escritura a su dueño, salvo la unificación del bloqueo
  (decisión abierta en `tasks.md` 1.1).
- Funciones `SECURITY DEFINER` de la DB.

## Riesgo

Medio: toca flujos con transacciones y bloqueos de fila. Cada caso en su propio commit, con sus tests.
