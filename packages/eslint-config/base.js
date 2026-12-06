import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import turboPlugin from "eslint-plugin-turbo";
import tseslint from "typescript-eslint";

/**
 * A shared ESLint configuration for the repository.
 *
 * NOTE: eslint-plugin-only-warn was removed on 2026-08-06.
 * It silently converted ALL ESLint errors → warnings, defeating the purpose
 * of any "error"-severity rule including boundaries/element-types.
 * See ARCHITECTURE.md §10 Post-Incident Note + Incident Log for full details.
 *
 * Rules now return their declared severity (error/warn) directly.
 * CI uses `pnpm lint` — no --max-warnings 0 workaround needed.
 *
 * @type {import("eslint").Linter.Config[]}
 * */
export const config = [
  js.configs.recommended,
  eslintConfigPrettier,
  ...tseslint.configs.recommended,
  {
    plugins: {
      turbo: turboPlugin,
    },
    rules: {
      "turbo/no-undeclared-env-vars": "warn",
    },
  },
  {
    ignores: ["dist/**"],
  },
];
