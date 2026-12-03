import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Architecture boundaries (docs/architecture.md). Both relative and `@/` forms of an import are covered.
//
// Flat config replaces a rule's options when a later block matching the same file sets it again, so each block
// that sets no-restricted-imports carries every pattern that applies to its files. The domain block uses the
// typescript-eslint variant (a separate rule, so no other block can override it; it also allows type-only imports).
const domainBoundaryPatterns = [
  {
    group: [
      "@prisma/client",
      "@/generated/prisma",
      "@/generated/prisma/*",
      "**/generated/prisma/**",
      "!@/generated/prisma/enums",
      "!**/generated/prisma/enums",
    ],
    message: "modules/*/domain must not import the Prisma client. Domain code is pure (no I/O). Put DB access in the module's infrastructure/ layer.",
  },
  // Schema enums are the domain's vocabulary; a type-only import is erased at compile time.
  {
    group: ["@/generated/prisma/enums", "**/generated/prisma/enums"],
    allowTypeImports: true,
    message: "modules/*/domain may import schema enums only with `import type`.",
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
  // The use-case pipeline (requireSession -> authorize -> zod -> tx -> audit) is only a guarantee if nothing else
  // opens a tenant transaction. Exempt, because they run without a session by design: login and session validation
  // (modules/auth), the secret-protected daily jobs that iterate every tenant (only their job runner opens a
  // transaction; the session-driven exports of those files still use defineCommand), and the superadmin pipeline,
  // whose platform SQL functions re-validate the session and audit themselves (openspec/specs/plataforma/spec.md).
  {
    files: ["app/**/*.{ts,tsx}", "modules/**/*.{ts,tsx}"],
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
  {
    files: ["modules/*/domain/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": ["error", { patterns: domainBoundaryPatterns }],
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
