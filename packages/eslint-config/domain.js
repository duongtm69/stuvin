/**
 * domain.js — ESLint config for domain packages
 *
 * Enforces domain boundary rules using eslint-plugin-boundaries.
 * Domain packages CANNOT import from each other directly.
 * All cross-domain communication must go through:
 *   - packages/events (Event Bus)
 *   - packages/db (data layer)
 *   - packages/auth (permission engine)
 *
 * This config runs in CI and BLOCKS merge if boundaries are violated.
 * See ARCHITECTURE.md Section 4 for the rationale.
 */

import boundaries from "eslint-plugin-boundaries"
import { config as baseConfig } from "./base.js"

/** @type {import("eslint").Linter.Config[]} */
export const config = [
  ...baseConfig,
  {
    plugins: {
      boundaries,
    },
    settings: {
      // eslint-import-resolver-typescript resolves @stuvin/* → packages/*/
      // Bắt buộc để boundaries/element-types rule biết import '@stuvin/class'
      // thuộc element type nào (class-domain) để enforce cross-domain bans.
      "import/resolver": {
        typescript: {
          project: [
            "packages/*/tsconfig.json",
            "apps/*/tsconfig.json",
            "services/*/tsconfig.json",
          ],
        },
      },
      "boundaries/elements": [
        // Infrastructure packages — can be imported by anyone
        { type: "infrastructure", pattern: "packages/db/**" },
        { type: "infrastructure", pattern: "packages/auth/**" },
        { type: "infrastructure", pattern: "packages/events/**" },
        { type: "infrastructure", pattern: "packages/queue/**" },
        { type: "infrastructure", pattern: "packages/ui/**" },
        { type: "infrastructure", pattern: "packages/config/**" },
        { type: "infrastructure", pattern: "packages/api-client/**" },
        { type: "infrastructure", pattern: "packages/crypto/**" },

        // Infra-adjacent organization packages — NOT domain templates
        { type: "org-infra", pattern: "packages/organization/**" },
        { type: "org-infra", pattern: "packages/identity/**" },
        { type: "org-infra", pattern: "packages/audit/**" },

        // Business domain packages — CANNOT import each other
        { type: "domain", pattern: "packages/student/**" },
        { type: "domain", pattern: "packages/teacher/**" },
        // class-domain: separate type — has approved exception to import teacher's public API
        { type: "class-domain", pattern: "packages/class/**" },
        // attendance-domain: separate type — has approved exception to import class's public API
        // (isSessionValid, isStudentEnrolled — 2 public contracts defined in ARCHITECTURE.md § 12)
        { type: "attendance-domain", pattern: "packages/attendance/**" },
        { type: "domain", pattern: "packages/payroll/**" },
        { type: "finance-domain", pattern: "packages/finance/**" },
        { type: "domain", pattern: "packages/notification/**" },
        { type: "domain", pattern: "packages/loyalty/**" },
        { type: "domain", pattern: "packages/search/**" },
        { type: "analytics-domain", pattern: "packages/analytics/**" },
        { type: "domain", pattern: "packages/ai/**" },

        // Apps
        { type: "app", pattern: "apps/web/**" },
        { type: "app", pattern: "apps/mobile/**" },
        { type: "app", pattern: "services/worker/**" },
      ],
    },
    rules: {
      // Domain packages cannot import other domain packages
      // They can only import infrastructure packages
      "boundaries/element-types": [
        "error",
        {
          default: "disallow",
          rules: [
            // Infrastructure: can import other infrastructure
            {
              from: "infrastructure",
              allow: ["infrastructure"],
            },
            // Org-infra: can import infrastructure only
            {
              from: "org-infra",
              allow: ["infrastructure"],
            },
            // class-domain: approved boundary exception — can import teacher's public API.
            // isTeacherAssignable() is a synchronous validation needed at class creation time.
            // See ARCHITECTURE.md § 10 (Guardrails) and § 12 (Business Rules).
            // NOTE: The convention that only the package entry-point (@stuvin/teacher) is
            // imported (not internal files) is enforced by package.json exports + TypeScript
            // module resolution, not by eslint-plugin-boundaries.
            {
              from: "class-domain",
              allow: ["infrastructure", "org-infra", "domain", "finance-domain"],
            },
            // attendance-domain: approved boundary exception — can import class's public API.
            // isSessionValid() + isStudentEnrolled() are synchronous validations needed before
            // recording attendance. See ARCHITECTURE.md § 12 (Cross-domain contracts).
            // Deep imports blocked by @stuvin/class package.json exports field.
            {
              from: "attendance-domain",
              allow: ["infrastructure", "org-infra", "class-domain"],
            },
            // All other domains: infrastructure + org-infra only — NO cross-domain imports
            {
              from: "domain",
              allow: ["infrastructure", "org-infra"],
            },
            {
              from: "finance-domain",
              allow: ["infrastructure", "org-infra"],
            },
            {
              from: "analytics-domain",
              allow: ["infrastructure", "org-infra", "finance-domain"],
            },
            // Apps: can import everything
            {
              from: "app",
              allow: ["infrastructure", "org-infra", "domain", "finance-domain", "analytics-domain", "class-domain", "attendance-domain", "app"],
            },
          ],
        },
      ],
    },
  },
]
