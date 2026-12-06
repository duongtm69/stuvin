## Summary / Tóm tắt thay đổi

<!-- Describe what this PR changes and why. / Mô tả ngắn gọn thay đổi và lý do. -->

## Domain / Package Affected

- [ ] `apps/web`
- [ ] `apps/admin`
- [ ] `apps/mobile`
- [ ] `services/worker`
- [ ] `packages/db`
- [ ] `packages/*` (specify: )
- [ ] Documentation / Infrastructure

## Mandatory Engineering Checklist

- [ ] **STUVIN Brand Rule:** All user-facing UI text, emails, titles, and documentation write **STUVIN** in ALL CAPS (no mixed-case or lowercase variants).
- [ ] **Tenant Isolation & RLS:** All new/updated queries preserve `organizationId` isolation via `withTenantContext` / tenant-extended Prisma client and `FORCE ROW LEVEL SECURITY`.
- [ ] **Domain Boundaries:** No direct cross-domain service imports; inter-domain communication uses `@stuvin/events`.
- [ ] **Immutable Migrations:** Existing migrations (`001..148+`) were NOT edited; any schema changes use a new forward-only additive migration + `apply-rls.sql` update.
- [ ] **Zero Mock Data:** No hardcoded mock business data or secrets in production code paths.
- [ ] **Verification:** `pnpm check-types:ci`, `pnpm lint:ci`, and relevant `vitest` suites pass locally.

## Contributor License Agreement (CLA)

- [ ] I confirm that my contribution is original and I agree to license it to **STUVIN** under the Contributor License Agreement in [`COMMERCIAL-LICENSE.md`](../COMMERCIAL-LICENSE.md) (`AGPL-3.0` + **STUVIN** Commercial License).
