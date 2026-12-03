---
name: fsj-use-case
description: Use when creating or editing module use cases in modules/*/application/, in-transaction operations in application/en-tx/, infrastructure repositories/queries, or Server Actions in app/.
---

# Use Cases, Domain & Infrastructure

## Rules

- Keep `domain/` pure: no Prisma client, no `shared/db`, no Next, no `infrastructure/` (type-only imports of `@/generated/prisma/enums` are allowed).
- Define every use case with `defineCommand` or `defineQuery` (`shared/usecase.ts`), which enforces `requireSession -> authorize -> zod -> withTenantTransaction -> audit`.
- Never open `withTenantTransaction` directly in `application/` or `ui/`; `defineCommand` writes the audit record in the same transaction.
- Use `decimal.js` (`shared/decimal`) for all money and quantity arithmetic, never JS `number`.
- **Owner-writes rule:** a table is written only by its owner module.
- Put cross-module in-transaction writes in the owner's `application/en-tx/<operacion>.ts`: take open `tx` as first argument, open no transaction, and do not re-authorize (caller's `defineCommand` already did).
- Wrap Server Actions for `PERMISOS_CON_PIN_CONFIGURABLES` or `PERMISOS_CON_PIN_SIEMPRE` in `conOperador` (`shared/auth/operador-context.ts`) and read the acting user only from `session.usuario` (`openspec/specs/cuentas-de-sector/spec.md`).
- Keep public auth rejection responses uniform in shape and timing (`AUTH_POLICY.loginFallidoMinimoMs`).
- Read [references/infraestructura.md](references/infraestructura.md) when organizing `infrastructure/` or reading across modules.

## Steps

1. Put pure business rules and state transitions in `modules/<modulo>/domain/`.
2. Create the use case in `modules/<modulo>/application/<accion>.ts` using `defineCommand` / `defineQuery`, zod schema, permission check, and audit metadata.
3. If another module needs a write inside its own transaction, expose `modules/<owner>/application/en-tx/<operacion>.ts` taking `tx` first.
4. Put DB writes and in-tx reads/locks in `infrastructure/<flujo>-repository.ts`, and screen read models in `infrastructure/<pantalla>-queries.ts`.
5. Expose thin Server Actions in `app/` (or `modules/<modulo>/ui/actions.ts`) calling `application/` use cases, wrapped in `conOperador` if PIN-gated.

## Final Checklist

- [ ] `domain/` has no Prisma runtime, `shared/db`, Next, or `infrastructure/` imports.
- [ ] Use case uses `defineCommand` / `defineQuery` with permission and `audit` (or explicit `{ skip: true, reason }`).
- [ ] Does this flow write a table of another module? If yes, it calls the owner's `application/en-tx/<operacion>.ts` (never copies the write).
- [ ] Cross-module reads go through the owner's `application/`, never its `infrastructure/`.
- [ ] PIN-gated Server Actions wrap their body in `conOperador`.
- [ ] `npm run lint` (including `check-owner-writes`) passes.
