# STUVIN — Open-Source Studio Operating System

> **All-in-One Operating System for Yoga, Pilates, Fitness, Dance, Martial Arts & Wellness Studios**  
> **Nền tảng Quản trị & Vận hành Studio Toàn diện (Mã nguồn mở & STUVIN Cloud)**
>
> **[Documentation (`docs.stuvin.com`)](https://docs.stuvin.com)** · **[Open Source Hub](https://stuvin.com/open-source)** · **[STUVIN Cloud (`stuvin.com`)](https://stuvin.com)** · **[Discussions](https://github.com/stuvin-hq/stuvin/discussions)**

[![License: AGPL-3.0 + Commercial](https://img.shields.io/badge/License-AGPLv3%20%2B%20Commercial-4F46E5.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.12.0-339933.svg)](https://nodejs.org/)
[![Next.js 16](https://img.shields.io/badge/Next.js-16.2-000000.svg)](https://nextjs.org/)
[![PostgreSQL 16 + FORCE RLS](https://img.shields.io/badge/PostgreSQL-16%20%2B%20FORCE%20RLS-336791.svg)](https://www.postgresql.org/)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict%20(38%20Workspaces)-3178C6.svg)](https://www.typescriptlang.org/)

---

## Overview / Tổng quan

**STUVIN** is a production-grade, Domain-Driven Design (DDD) Studio Operating System engineered with strict PostgreSQL `FORCE ROW LEVEL SECURITY` (`190+` tenant-scoped tables, `148` Prisma migrations, `256` tables), real-time financial ledgers, background outbox workers (`FOR UPDATE SKIP LOCKED`), and a unified Customer Portal & Native Mobile App.

### Core Capabilities / Tính năng cốt lõi
- **Classes, Private Classes & Schedules:** Recurring schedules, capacity controls, waitlists, instructor substitutions, and roster check-ins.
- **Appointment Boards:** 1-on-1 & private service booking with board-specific timezones, staff/venue availability, and real-time slot quoting.
- **Memberships, Credit Packs & Network Passes:** Recurring memberships, freezes, credit packs, and cross-studio Network Pass lifecycle (`C1–C9`).
- **Tuitions, POS & Financial Ledgers:** Front-desk POS checkout, inventory, gift cards, installment payment plans, refunds, and `KEEP` / `REDUCE` / `CANCEL` tuition obligation reconciliation (`B3` / `D6`).
- **Teacher Payroll & Staff RBAC:** Granular capability-based permissions (`Admin`, `Operator`, `Front Desk`, `Instructor`), timesheets, and payroll calculation.
- **CRM, Marketing & Customer Referrals:** Lead pipelines, intake forms, automated campaigns, loyalty, 2-way Inbox, Community feed, and Customer Referral programs.
- **Multi-Gateway Payments & Notifications:** Stripe, VietQR / SePay, VNPay, PayPal, Polar, Resend, Brevo SMTP, Zalo ZNS, and Firebase Push (FCM).

---

## Choose Your Edition / Lựa chọn phiên bản

| Feature / Tính năng | **STUVIN Community** (Self-Hosted Open Source) | **STUVIN Cloud** ([`https://stuvin.com`](https://stuvin.com)) |
| :--- | :--- | :--- |
| **License / Giấy phép** | `AGPL-3.0` ([`LICENSE`](./LICENSE)) | Commercial Managed SaaS ([`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md)) |
| **Studio Features** | **100% full Studio features unlocked** (Classes, Appointments, POS, Payroll, CRM, Marketing, Referrals, Portal) | **100% full Studio features** |
| **Studio Limit / Số lượng Studio** | **1 Studio** (`STUVIN_EDITION=community`) | **Multi-Studio & Multi-Branch** centralized management |
| **Domain & SSL / Tên miền & Bảo mật** | Direct single-domain routing (no wildcard DNS required) | Instant `your-studio.stuvin.com` + automated Custom Domain SSL (`On-Demand TLS`) |
| **Infrastructure / Hạ tầng** | Self-managed Docker Compose, DB backups, SMTP & gateways | **Zero-Ops:** Managed hosting, daily PITR backups, pre-integrated Email/Payment gateways & auto-updates |
| **Branding / Thương hiệu** | `"Powered by STUVIN"` attribution preserved | White-label / attribution removal available (Pro & Scale plans) |

> **Don't want to manage servers, PostgreSQL backups, SSL, or payment/SMTP infrastructure?**  
> Launch your Studio in seconds on **STUVIN Cloud**: **<https://stuvin.com>**

---

## 1-Command Self-Host Quickstart (`STUVIN Community`)

Run **STUVIN Community Edition** (`1` Studio with `100%` of Studio features unlocked) on your own server or machine:

```bash
# 1. Clone the repository
git clone https://github.com/stuvin-hq/stuvin.git
cd stuvin

# 2. Configure environment variables (IMPORTANT: replace default secrets before exposing publicly)
cp .env.example .env

# 3. Start PostgreSQL 16 (with RLS roles), Redis 7, automatic migrations, STUVIN Web & Worker
docker compose up -d
```

Open **`http://localhost:4000`** — you will be guided directly to create your Admin account and initialize your Studio (no wildcard DNS setup required).

---

## Local Development for Contributors / Cài đặt phát triển

```bash
# 1. Install dependencies (Node.js >= 22.12.0, pnpm >= 10.33.0)
pnpm install

# 2. Copy local environment files
cp .env.local.example .env.local
cp apps/web/.env.example apps/web/.env.local

# 3. Start local Postgres (port 5434) and Redis (port 6379)
docker compose -f docker-compose.local.yml up -d

# 4. Bootstrap RLS roles, run 148 migrations, apply FORCE RLS, and seed sample data
pnpm --filter @stuvin/db db:bootstrap:test-roles
pnpm --filter @stuvin/db db:migrate:deploy
pnpm --filter @stuvin/db db:apply:rls
pnpm --filter @stuvin/db db:seed

# 5. Start STUVIN Web (port 4000)
pnpm dev:web
```

In `community` mode (`STUVIN_EDITION=community`), access your single Studio directly at `http://localhost:4000`.

### Quality Gates / Kiểm tra chất lượng mã nguồn

```bash
pnpm --filter @stuvin/db db:generate   # Generate Prisma Client
pnpm check-types:ci                   # TypeScript strict check across all 38 workspaces
pnpm lint:ci                          # ESLint + DDD domain boundary enforcement
pnpm test                             # Monorepo Vitest unit & contract suites
```

---

## Architecture & Repository Structure / Kiến trúc hệ thống

```text
stuvin/
├── apps/
│   ├── web/                # Next.js 16 — Studio Dashboard, Public Booking, Customer Portal & APIs
│   └── mobile/             # Expo React Native — Customer Mobile App
├── services/
│   └── worker/             # BullMQ & Outbox Background Worker (schedules, payroll, email, recovery)
├── packages/
│   ├── db/                 # Prisma schema (256 tables, 148 migrations), tenant extension & FORCE RLS SQL
│   ├── auth/               # Better Auth, RBAC Permission Engine, Quotas, Edition Resolver
│   ├── events/             # In-process Domain Event Bus
│   ├── finance/            # Financial Ledgers, Tuition Obligations, Stripe/VNPay/PayPal/Polar/VietQR
│   ├── organization/       # Studio Lifecycle, Custom Domains, Network Passes, Subscriptions
│   ├── class/              # Class Schedules, Private Classes, Waitlists, Attendance & Check-in
│   ├── location/           # Locations, Rooms, Appointment Boards & Slot Availability
│   ├── pos/                # POS Orders, Inventory & Gift Cards
│   └── ...                 # 35+ modular DDD packages (payroll, marketing, crm, inbox, media, redis, ui)
├── infrastructure/
│   └── postgres/           # Community RLS role initialization scripts
└── docker-compose.yml   # 1-Command Self-Hosted STUVIN Community stack
```

---

## Documentation & Governance / Tài liệu & Quy chuẩn cộng đồng

- **[STUVIN Docs (`https://docs.stuvin.com`)](https://docs.stuvin.com)** — Self-Hosting Docker guide, Environment Variables, Payment Gateways & API Reference
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — DDD Architecture, Tenant Isolation (`FORCE RLS`), Event Bus & Coding Invariants
- [`CONTRIBUTING.md`](./CONTRIBUTING.md) — Contribution workflow, engineering rules & CLA terms
- [`SECURITY.md`](./SECURITY.md) — Private vulnerability disclosure (`security@stuvin.com`)
- [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) — Community standards
- [`LICENSE`](./LICENSE) & [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) — `AGPL-3.0` Open Source & Commercial SaaS licensing
