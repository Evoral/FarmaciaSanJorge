import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Architecture boundary rules (plan §8 / docs/architecture.md).
//
// `modules/*/domain/**` must stay pure: no I/O, no Prisma, no Next, no
// reaching into another module's (or its own module's) infrastructure
// layer. `app/**` must talk to a module only through its `application/`
// use cases, never straight into `infrastructure/`.
//
// Both relative and `@/`-aliased forms of an import are covered, since
// nothing stops a file from using either.
const domainBoundaryPatterns = [
  {
    group: ["@prisma/client", "@/generated/prisma", "@/generated/prisma/*", "**/generated/prisma/**"],
    message: "modules/*/domain must not import the Prisma client. Domain code is pure (no I/O). Put DB access in the module's infrastructure/ layer.",
  },
  {
    group: ["@/shared/db", "@/shared/db/*", "**/shared/db/**"],
    message: "modules/*/domain must not import shared/db. Domain code is pure (no I/O). Put DB access in the module's infrastructure/ layer.",
  },
  {
    group: ["next", "next/*"],
    message: "modules/*/domain must not import Next.js. Domain code is framework-agnostic.",
  },
  {
    group: ["@/modules/*/infrastructure", "@/modules/*/infrastructure/*", "**/modules/*/infrastructure/**"],
    message: "modules/*/domain must not import any module's infrastructure/ layer (including its own). Domain code has no I/O.",
  },
];

const appBoundaryPatterns = [
  {
    group: ["@/modules/*/infrastructure", "@/modules/*/infrastructure/*", "**/modules/*/infrastructure/**"],
    message: "app/** must not import a module's infrastructure/ layer directly. Go through the module's application/ use cases instead.",
  },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["modules/*/domain/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: domainBoundaryPatterns }],
    },
  },
  {
    files: ["app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: appBoundaryPatterns }],
    },
  },
  // Warn, not error: the existing large files are split one module at a time (docs/module-structure.md).
  {
    files: ["app/**/*.{ts,tsx}", "modules/**/*.{ts,tsx}", "shared/**/*.{ts,tsx}"],
    rules: {
      "max-lines": ["warn", { max: 500, skipBlankLines: true, skipComments: true }],
    },
  },
  // Plain help content (one data array, no logic): splitting it would only scatter the guide.
  {
    files: ["modules/ayuda/domain/guia-entradas.ts"],
    rules: { "max-lines": "off" },
  },
  // The use-case pipeline (requireSession -> authorize -> zod -> tx -> audit)
  // is only a guarantee if nothing else opens a tenant transaction. Business
  // code must go through shared/usecase.ts; modules/auth is exempt because
  // login and session validation legitimately run BEFORE a session exists.
  {
    files: ["app/**/*.{ts,tsx}", "modules/**/*.ts"],
    // modules/auth/**: login/session validation legitimately runs BEFORE a
    // session exists. modules/archivo/application/actualizar-plazos.ts:
    // FASE 12 point 12.2's daily job (app/api/jobs/plazos-archivo) has the
    // SAME structural exemption -- it has no authenticated session either
    // (it iterates every tenant itself, protected by a shared secret
    // instead of a session cookie), so its ONE job-runner function
    // (`runActualizarPlazosJob`) is the only place in modules/archivo
    // allowed to open withPlatformTransaction/withTenantTransaction
    // directly. Every OTHER export in that same file (`actualizarPlazos`,
    // the DT's session-driven "Actualizar plazos" button) still goes
    // through defineCommand normally.
    // modules/entregas/application/vencer-retiros.ts: the daily "retiro
    // vencido" job (app/api/jobs/retiros-vencidos, openspec/specs/retiro-vencido/spec.md
    // RV2) is the same case -- no session, secret-protected, iterates every
    // tenant -- and this file only exports that one job runner
    // (`runVencerRetirosJob`).
    // modules/plataforma/application/define-plataforma.ts: the superadmin pipeline (no tenant, no permisos; every
    // platform SQL function re-validates the session and audits itself -- openspec/specs/plataforma/spec.md).
    ignores: [
      "modules/auth/**",
      "modules/archivo/application/actualizar-plazos.ts",
      "modules/entregas/application/vencer-retiros.ts",
      "modules/plataforma/application/define-plataforma.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            ...appBoundaryPatterns,
            {
              group: ["@/shared/db/transaction", "**/shared/db/transaction"],
              message:
                "Do not open tenant transactions directly: define the operation with defineCommand/defineQuery (shared/usecase.ts) so session, authorization, validation and audit always run.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated Prisma client -- not hand-written, not our style rules.
    "generated/**",
  ]),
]);

export default eslintConfig;
