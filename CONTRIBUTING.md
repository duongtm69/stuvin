# Contributing to STUVIN / Đóng góp cho STUVIN

Thank you for your interest in contributing to **STUVIN**!  
Cảm ơn bạn đã quan tâm và muốn đóng góp phát triển dự án **STUVIN**!

---

## 1. Local Development Setup (Cài đặt môi trường phát triển)

### Prerequisites / Yêu cầu
- **Node.js** `>= 22.12.0`
- **pnpm** `>= 10.33.0` (`corepack enable`)
- **Docker** (for PostgreSQL 16 and Redis 7)

### Steps / Các bước khởi chạy
```bash
# 1. Install workspace dependencies
pnpm install

# 2. Copy local environment template
cp .env.local.example .env.local
cp apps/web/.env.example apps/web/.env.local

# 3. Start local PostgreSQL (port 5434) & Redis (port 6379)
docker compose -f docker-compose.local.yml up -d

# 4. Bootstrap RLS roles, run migrations, apply FORCE RLS, and seed demo data
pnpm --filter @stuvin/db db:bootstrap:test-roles
pnpm --filter @stuvin/db db:migrate:deploy
pnpm --filter @stuvin/db db:apply:rls
pnpm --filter @stuvin/db db:seed

# 5. Start STUVIN Web (port 4000) and Worker
pnpm dev:web
```

---

## 2. Mandatory Engineering Rules (Quy tắc kỹ thuật bắt buộc)

Before submitting a Pull Request, please follow every rule in [`ARCHITECTURE.md`](./ARCHITECTURE.md) and [`AGENTS.md`](./AGENTS.md):

1. **STUVIN Brand Capitalization (Bắt buộc viết hoa toàn bộ):**
   - Always write **STUVIN** in ALL CAPS in all user-facing UI text, titles, buttons, emails, errors, comments, and documentation. Never use mixed-case or lowercase variants of **STUVIN** in prose.
2. **Strict Tenant Isolation & Row-Level Security (`FORCE RLS`):**
   - Every business model in `packages/db/prisma/schema.prisma` MUST include `organizationId`, `deletedAt`, and `deletedBy` (with financial ledger immutability exceptions documented in `ARCHITECTURE.md`).
   - Always query tenant-scoped data using `withTenantContext(organizationId, ...)` or the tenant-extended Prisma client — never bypass RLS in tenant endpoints.
   - Use permission keys (`requirePermission(userId, orgId, 'class.write')`) rather than raw role checks.
3. **Domain Boundaries & Event Bus (`eslint-plugin-boundaries`):**
   - Domain packages (`packages/class`, `packages/finance`, `packages/payroll`, etc.) MUST NOT directly import services from sibling domain packages. Communicate via `@stuvin/events`.
4. **Immutable Forward-Only Migrations:**
   - **NEVER edit or delete already-applied migration files** in `packages/db/prisma/migrations/` (`001..148+`). Always create a new additive migration and keep RLS policies updated in `packages/db/src/rls/apply-rls.sql`.
5. **Zero Mock Data in Production Paths:**
   - All business endpoints must operate against real PostgreSQL/Prisma and real validation (`zod`), never mocked responses.
6. **Domain Configuration via Environment Variables:**
   - Never hardcode production domains or secrets. Read from `APP_DOMAIN`, `NEXT_PUBLIC_APP_DOMAIN`, `NEXT_PUBLIC_APP_URL`, and `STUVIN_EDITION`.

---

## 3. Pre-PR Quality Checklist (Kiểm tra trước khi tạo PR)

Run the following quality gates sequentially before opening your Pull Request:

```bash
pnpm --filter @stuvin/db db:generate
pnpm check-types:ci
pnpm lint:ci
pnpm test
```

All PRs automatically run `.github/workflows/ci.yml` (TypeScript 39 workspaces, ESLint + domain boundaries, PostgreSQL 16 `verify-rls.sql`, Redis & unit/integration tests).

---

## 4. Contributor License Agreement (CLA)

By opening a Pull Request against **STUVIN**, you agree to the Contributor License Agreement terms in [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md), granting **STUVIN** permission to distribute your contribution under both `AGPL-3.0` and **STUVIN Cloud** commercial terms.
