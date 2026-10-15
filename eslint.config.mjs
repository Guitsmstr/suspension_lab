// ESLint flat config — minimal recommended set (E3-S4 T5, R17).
// Covers application + script sources: `src/**/*.ts`, `scripts/**/*.{ts,mjs}`.
// Fail-closed: `pnpm lint` runs with `--max-warnings=0`, so any
// violation fails the gate instead of warn-and-passing.
import eslint from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      ".unit/**",
      ".smoke/**",
      ".smoke-probe/**",
      ".launch/**",
      "node_modules/**",
    ],
  },
  // Base recommended: applies to every linted file (incl. the `.mjs` scripts).
  eslint.configs.recommended,
  // typescript-eslint recommended: applies to `*.ts` via its own `files`.
  ...tseslint.configs.recommended,
  // Explicit R17 coverage boundary (application + script sources).
  {
    files: ["src/**/*.ts", "scripts/**/*.{ts,mjs}"],
  },
  // The `.mjs` scripts run under node but quote browser state inside
  // `page.evaluate` callbacks, so both environments are declared.
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  // `no-regex-spaces` carve-out, one file only: the Layer A scan patterns in
  // `scripts/zero-alloc-scan.ts:62-76` intentionally match two-space indent
  // (`/^  update\(/m`) and that region is frozen byte-identical (D6).
  // Rewriting them as ` {2}` would preserve matching but break the freeze,
  // so the rule stays off here instead of touching the patterns.
  {
    files: ["scripts/zero-alloc-scan.ts"],
    rules: { "no-regex-spaces": "off" },
  },
);
