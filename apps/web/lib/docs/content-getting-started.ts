import type { DocPageDefinition } from './types'

export const GETTING_STARTED_DOCS: DocPageDefinition[] = [
  {
    slug: '',
    groupId: 'getting-started',
    order: 1,
    githubEditPath: 'README.md',
    vi: {
      title: 'Tài liệu STUVIN',
      sidebarTitle: 'Giới thiệu',
      description:
        'Hướng dẫn toàn diện về STUVIN — Hệ điều hành quản trị Studio mã nguồn mở (AGPL-3.0) và nền tảng STUVIN Cloud cho Yoga, Pilates, Fitness, Dance & Wellness.',
      badge: 'STUVIN Docs',
      sections: [
        {
          id: 'overview',
          heading: 'STUVIN là gì?',
          blocks: [
            {
              type: 'paragraph',
              text: 'STUVIN là nền tảng quản trị & vận hành Studio toàn diện xây dựng theo kiến trúc Domain-Driven Design (DDD), cô lập dữ liệu nghiêm ngặt bằng PostgreSQL 16 FORCE ROW LEVEL SECURITY, sổ cái tài chính thời gian thực, hàng đợi nền BullMQ Outbox, Customer Portal và ứng dụng di động Expo React Native.',
            },
            {
              type: 'cards',
              items: [
                {
                  title: 'Self-Host bằng Docker (2 phút)',
                  description: 'Khởi chạy STUVIN Community Edition đầy đủ cho 1 Studio bằng 1 lệnh docker compose up -d.',
                  href: 'self-hosting/docker',
                },
                {
                  title: 'STUVIN Community vs. Cloud',
                  description: 'So sánh chi tiết giới hạn Studio, hạ tầng, SSL, backup và quyền nhãn hiệu.',
                  href: 'editions',
                },
                {
                  title: 'Kiến trúc hệ thống & FORCE RLS',
                  description: 'Tìm hiểu monorepo 39 workspaces, Event Bus và cơ chế bảo vệ dữ liệu tầng PostgreSQL.',
                  href: 'architecture',
                },
                {
                  title: 'Cài đặt phát triển Local',
                  description: 'Thiết lập Node.js 22, pnpm 10, migration Prisma và bộ test tự động để đóng góp PR.',
                  href: 'developers/local-setup',
                },
              ],
            },
          ],
        },
        {
          id: 'core-modules',
          heading: 'Các phân hệ nghiệp vụ cốt lõi',
          blocks: [
            {
              type: 'list',
              items: [
                'Lớp học, Lớp riêng & Lịch tập: Lịch lặp tự động, giới hạn sức chứa, danh sách chờ (Waitlist), đổi giáo viên và điểm danh QR.',
                'Appointment Boards: Đặt lịch dịch vụ 1-1 theo múi giờ riêng của từng bảng lịch, kiểm tra khả dụng phòng & huấn luyện viên.',
                'Hội viên, Gói tín chỉ & Network Pass: Thẻ hội viên định kỳ, bảo lưu (Freeze), gói buổi và thẻ liên chi nhánh (C1–C9).',
                'Học phí, POS & Sổ cái tài chính: Bán lẻ tại quầy, tồn kho, thẻ quà tặng, kế hoạch trả góp và hoàn tiền chuẩn xác.',
                'Lương HLV & Phân quyền RBAC: Phân quyền theo capability (Admin, Operator, Front Desk, Instructor), chấm công và tính hoa hồng.',
                'CRM, Marketing & Cổng thanh toán: Stripe, SePay/VietQR, VNPay, PayPal, Polar, Resend, Brevo SMTP, Zalo ZNS và FCM Push.',
              ],
            },
          ],
        },
      ],
    },
    en: {
      title: 'STUVIN Documentation',
      sidebarTitle: 'Introduction',
      description:
        'Complete technical documentation for STUVIN — the Open-Source Studio Operating System (AGPL-3.0) and STUVIN Cloud for Yoga, Pilates, Fitness, Dance & Wellness studios.',
      badge: 'STUVIN Docs',
      sections: [
        {
          id: 'overview',
          heading: 'What is STUVIN?',
          blocks: [
            {
              type: 'paragraph',
              text: 'STUVIN is a production-grade, Domain-Driven Design (DDD) Studio Operating System built with PostgreSQL 16 FORCE ROW LEVEL SECURITY, real-time financial ledgers, transactional BullMQ outbox workers, a Customer Portal, and an Expo React Native mobile app.',
            },
            {
              type: 'cards',
              items: [
                {
                  title: 'Docker Self-Host Quickstart',
                  description: 'Launch a complete STUVIN Community Edition stack for 1 Studio in one docker compose up -d command.',
                  href: 'self-hosting/docker',
                },
                {
                  title: 'Community vs. STUVIN Cloud',
                  description: 'Compare single-studio self-hosting with managed Multi-Studio SaaS, On-Demand TLS, and PITR backups.',
                  href: 'editions',
                },
                {
                  title: 'System Architecture & FORCE RLS',
                  description: 'Explore the 39-workspace TypeScript monorepo, Domain Event Bus, and database-enforced tenant isolation.',
                  href: 'architecture',
                },
                {
                  title: 'Local Contributor Setup',
                  description: 'Run STUVIN locally with Node.js 22, pnpm 10, Prisma migrations, and automated quality gates.',
                  href: 'developers/local-setup',
                },
              ],
            },
          ],
        },
        {
          id: 'core-modules',
          heading: 'Core Operational Modules',
          blocks: [
            {
              type: 'list',
              items: [
                'Classes, Private Classes & Schedules: Recurring schedules, capacity caps, automated waitlists, substitutions, and QR check-in.',
                'Appointment Boards: 1-on-1 private booking with board-specific timezones, venue/staff availability, and real-time slot quoting.',
                'Memberships, Credit Packs & Network Passes: Recurring memberships, freezes, credit packs, and cross-studio Network Passes (C1–C9).',
                'Tuitions, POS & Financial Ledgers: Front-desk retail POS, inventory, gift cards, installment plans, and immutable refunds.',
                'Instructor Payroll & Granular RBAC: Capability-based permissions (Admin, Operator, Front Desk, Instructor), timesheets, and payroll.',
                'Multi-Gateway Payments & Notifications: Stripe, VietQR / SePay, VNPay, PayPal, Polar, Resend, Brevo SMTP, Zalo ZNS, and Firebase Push.',
              ],
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'editions',
    groupId: 'getting-started',
    order: 2,
    githubEditPath: 'COMMERCIAL-LICENSE.md',
    vi: {
      title: 'STUVIN Community vs. STUVIN Cloud',
      sidebarTitle: 'Các phiên bản',
      description:
        'Hiểu rõ sự khác biệt giữa phiên bản mã nguồn mở tự vận hành (STUVIN Community Edition) và dịch vụ SaaS quản trị trọn gói (STUVIN Cloud).',
      sections: [
        {
          id: 'comparison',
          heading: 'Bảng so sánh chi tiết',
          blocks: [
            {
              type: 'table',
              headers: ['Hạng mục', 'STUVIN Community (Self-Hosted)', 'STUVIN Cloud (Managed SaaS)'],
              rows: [
                ['Giấy phép', 'AGPL-3.0 (Mã nguồn mở)', 'Commercial Managed SaaS'],
                ['Tính năng Studio', '100% tính năng quản trị Studio', '100% tính năng theo gói Free / Starter / Pro / Scale'],
                ['Số lượng Studio', '1 Studio (STUVIN_EDITION=community)', 'Đa Studio & Đa chi nhánh tập trung'],
                ['Tên miền & SSL', 'Single-domain (tự cấu hình proxy SSL)', 'Tức thì *.stuvin.com + Custom Domain On-Demand TLS'],
                ['Hạ tầng & Backup', 'Tự vận hành Docker, DB backup, SMTP', 'Zero-Ops: Managed VPS, PITR backup hằng ngày, auto-update'],
                ['Thương hiệu', 'Giữ nguyên "Powered by STUVIN"', 'Gỡ nhãn hoàn toàn (White-label trên Pro & Scale)'],
              ],
            },
            {
              type: 'callout',
              tone: 'tip',
              title: 'Khi nào nên chọn STUVIN Community?',
              text: 'Chọn STUVIN Community nếu bạn có đội ngũ kỹ thuật/IT nội bộ muốn tự kiểm soát 100% máy chủ VPS, tự cấu hình backup PostgreSQL và chỉ vận hành 1 Studio độc lập.',
            },
          ],
        },
        {
          id: 'single-studio-mode',
          heading: 'Chế độ Single-Studio hoạt động như thế nào?',
          blocks: [
            {
              type: 'paragraph',
              text: 'Khi chạy kho mã nguồn công khai với STUVIN_EDITION=community, hệ thống tự động định tuyến tên miền gốc trực tiếp tới Studio duy nhất của bạn mà không cần cấu hình Wildcard DNS (*.domain.com). Toàn bộ entitlement quản trị Studio được mở khóa đầy đủ ngay từ đầu.',
            },
            {
              type: 'callout',
              tone: 'info',
              title: 'Nâng cấp lên STUVIN Cloud bất kỳ lúc nào',
              text: 'Vì STUVIN Community và STUVIN Cloud dùng chung schema PostgreSQL & Prisma, bạn có thể xuất/nhập dữ liệu khi muốn chuyển sang hạ tầng Zero-Ops hoặc mở rộng chuỗi đa chi nhánh.',
            },
          ],
        },
      ],
    },
    en: {
      title: 'STUVIN Community vs. STUVIN Cloud',
      sidebarTitle: 'Editions',
      description:
        'Understand the exact boundaries between self-hosted STUVIN Community Edition (AGPL-3.0) and fully managed STUVIN Cloud.',
      sections: [
        {
          id: 'comparison',
          heading: 'Edition Comparison',
          blocks: [
            {
              type: 'table',
              headers: ['Capability', 'STUVIN Community (Self-Hosted)', 'STUVIN Cloud (Managed SaaS)'],
              rows: [
                ['License', 'AGPL-3.0 (Open Source)', 'Commercial Managed SaaS'],
                ['Studio Features', '100% of Studio features unlocked', '100% across Free / Starter / Pro / Scale plans'],
                ['Studio Capacity', '1 Studio (STUVIN_EDITION=community)', 'Multi-Studio & Multi-Branch centralized management'],
                ['Domains & TLS', 'Single-domain (self-managed proxy/TLS)', 'Instant *.stuvin.com + automated On-Demand TLS'],
                ['Infrastructure', 'Self-managed Docker, backups & SMTP', 'Zero-Ops hosting, daily PITR backups & auto-updates'],
                ['Branding', '"Powered by STUVIN" attribution intact', 'Full White-label available on Pro & Scale'],
              ],
            },
            {
              type: 'callout',
              tone: 'tip',
              title: 'When to choose STUVIN Community',
              text: 'Choose STUVIN Community when you have technical familiarity with Docker and PostgreSQL backups, operate a single studio, and want full control over your own server.',
            },
          ],
        },
        {
          id: 'single-studio-mode',
          heading: 'How Single-Studio Mode Works',
          blocks: [
            {
              type: 'paragraph',
              text: 'In the public Community repository (STUVIN_EDITION=community), STUVIN serves your studio directly on your root domain without wildcard DNS setup and unlocks full Studio operational entitlements for 1 Studio.',
            },
            {
              type: 'callout',
              tone: 'info',
              title: 'Seamless Path to STUVIN Cloud',
              text: 'Both editions share the exact same PostgreSQL + Prisma schema, enabling clean migration to STUVIN Cloud whenever you add branches or want Zero-Ops hosting and White-label branding.',
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'architecture',
    groupId: 'getting-started',
    order: 3,
    githubEditPath: 'ARCHITECTURE.md',
    vi: {
      title: 'Kiến trúc Hệ thống & PostgreSQL FORCE RLS',
      sidebarTitle: 'Kiến trúc hệ thống',
      description:
        'Tổng quan cấu trúc Monorepo DDD, ranh giới module, hàng đợi BullMQ Outbox và cơ chế bảo vệ dữ liệu tầng PostgreSQL 16.',
      sections: [
        {
          id: 'monorepo-layout',
          heading: 'Cấu trúc Monorepo (Turborepo + pnpm)',
          blocks: [
            {
              type: 'code',
              language: 'text',
              title: 'Cây thư mục STUVIN',
              code: `stuvin/
├── apps/
│   ├── web/            # Next.js 16 — Studio Dashboard, Public Booking, Portal, Docs & APIs
│   └── mobile/         # Expo React Native — Ứng dụng học viên iOS & Android
├── services/
│   └── worker/         # BullMQ & Outbox Background Worker (lịch, email, payroll, recovery)
├── packages/
│   ├── db/             # Prisma schema (256 bảng, 148 migrations) & FORCE RLS SQL
│   ├── auth/           # Better Auth, RBAC Permission Engine, Edition Resolver
│   ├── events/         # In-process Domain Event Bus
│   ├── finance/        # Sổ cái tài chính, học phí & cổng thanh toán
│   ├── organization/   # Vòng đời Studio, Custom Domain & Network Pass
│   ├── class/          # Lớp học, Waitlist, Điểm danh & Check-in
│   └── ...             # 35+ gói DDD độc lập (pos, payroll, marketing, crm, inbox, redis)
└── docker-compose.yml  # Stack tự triển khai 1 lệnh cho STUVIN Community`,
            },
          ],
        },
        {
          id: 'force-rls',
          heading: 'Cô lập dữ liệu với PostgreSQL FORCE RLS',
          blocks: [
            {
              type: 'paragraph',
              text: 'Mọi bảng nghiệp vụ trong STUVIN đều sở hữu khóa organizationId và áp dụng ENABLE + FORCE ROW LEVEL SECURITY ở tầng PostgreSQL. Ứng dụng luôn chạy qua role không có đặc quyền BYPASSRLS (stuvin_app) và bọc mọi truy vấn trong withTenantContext(organizationId, ...).',
            },
            {
              type: 'list',
              items: [
                'Role stuvin (owner): chỉ dùng khi chạy migration và áp chính sách RLS.',
                'Role stuvin_app: role runtime của ứng dụng, bắt buộc chịu ràng buộc FORCE RLS.',
                'Role stuvin_platform_admin: giới hạn nghiêm ngặt cho tác vụ nền hệ thống & độ phân giải tenant.',
              ],
            },
          ],
        },
        {
          id: 'domain-boundaries',
          heading: 'Ranh giới Domain & Event Bus',
          blocks: [
            {
              type: 'paragraph',
              text: 'Các gói domain trong packages/* không được import chéo trực tiếp service của nhau (được kiểm tra cứng bằng eslint-plugin-boundaries trong CI). Thay vào đó, các nghiệp vụ giao tiếp thông qua @stuvin/events và bảng Outbox được services/worker xử lý bất đồng bộ với khóa FOR UPDATE SKIP LOCKED.',
            },
          ],
        },
      ],
    },
    en: {
      title: 'System Architecture & PostgreSQL FORCE RLS',
      sidebarTitle: 'Architecture',
      description:
        'Overview of the STUVIN DDD monorepo, strict domain boundaries, transactional BullMQ outbox workers, and PostgreSQL 16 tenant isolation.',
      sections: [
        {
          id: 'monorepo-layout',
          heading: 'Monorepo Structure (Turborepo + pnpm)',
          blocks: [
            {
              type: 'code',
              language: 'text',
              title: 'STUVIN Repository Layout',
              code: `stuvin/
├── apps/
│   ├── web/            # Next.js 16 — Studio Dashboard, Public Booking, Portal, Docs & APIs
│   └── mobile/         # Expo React Native — Member iOS & Android App
├── services/
│   └── worker/         # BullMQ & Outbox Background Worker (schedules, email, payroll)
├── packages/
│   ├── db/             # Prisma schema (256 tables, 148 migrations) & FORCE RLS SQL
│   ├── auth/           # Better Auth, RBAC Permission Engine, Edition Resolver
│   ├── events/         # In-process Domain Event Bus
│   ├── finance/        # Financial Ledgers, Tuition Obligations & Payment Gateways
│   ├── organization/   # Studio Lifecycle, Custom Domains & Network Passes
│   ├── class/          # Class Schedules, Waitlists, Attendance & Check-in
│   └── ...             # 35+ modular DDD packages (pos, payroll, marketing, crm, redis)
└── docker-compose.yml  # 1-command self-hosted stack for STUVIN Community`,
            },
          ],
        },
        {
          id: 'force-rls',
          heading: 'Database-Level Isolation with FORCE RLS',
          blocks: [
            {
              type: 'paragraph',
              text: 'Every tenant-scoped table in STUVIN carries an organizationId key and enforces PostgreSQL FORCE ROW LEVEL SECURITY. Application requests run under a non-bypass role (stuvin_app) inside withTenantContext(organizationId, ...), guaranteeing isolation even if application code omits a WHERE clause.',
            },
            {
              type: 'list',
              items: [
                'stuvin (migration owner): used solely during schema migrations and apply-rls.sql execution.',
                'stuvin_app: least-privilege runtime role strictly governed by FORCE RLS policies.',
                'stuvin_platform_admin: scoped strictly to tenant routing resolution and system background tasks.',
              ],
            },
          ],
        },
        {
          id: 'domain-boundaries',
          heading: 'Domain Boundaries & Outbox Workers',
          blocks: [
            {
              type: 'paragraph',
              text: 'Sibling domain packages under packages/* cannot directly import each other’s services (enforced by eslint-plugin-boundaries in CI). Cross-domain side effects flow through @stuvin/events and durable outbox jobs processed by services/worker using FOR UPDATE SKIP LOCKED.',
            },
          ],
        },
      ],
    },
  },
]
