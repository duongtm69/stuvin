import type { DocPageDefinition } from './types'

export const INTEGRATIONS_AND_DEV_DOCS: DocPageDefinition[] = [
  {
    slug: 'integrations/payments',
    groupId: 'integrations',
    order: 1,
    githubEditPath: 'README.md',
    vi: {
      title: 'Tích hợp Cổng Thanh Toán',
      sidebarTitle: 'Cổng thanh toán',
      description:
        'Cấu hình Stripe, SePay / VietQR, VNPay, PayPal và Polar trong STUVIN với xác thực chữ ký webhook và 0% phí nền tảng.',
      sections: [
        {
          id: 'supported-gateways',
          heading: 'Các cổng thanh toán hỗ trợ sẵn',
          blocks: [
            {
              type: 'table',
              headers: ['Cổng thanh toán', 'Khu vực phù hợp', 'Cơ chế đối soát'],
              rows: [
                ['SePay / VietQR', 'Việt Nam (VND)', 'QR động theo từng hóa đơn + Webhook tự động gạch nợ tức thì.'],
                ['VNPay', 'Việt Nam (ATM/QR/Thẻ)', 'Redirect checkout + IPN xác thực chữ ký HMAC-SHA512.'],
                ['Stripe', 'Quốc tế (USD/EUR/GBP...)', 'Checkout Session + Stripe Webhook signature verification.'],
                ['PayPal & Polar', 'Quốc tế & Gói định kỳ', 'REST API v2 + xác thực webhook bất đồng bộ qua Outbox.'],
              ],
            },
          ],
        },
        {
          id: 'webhook-security',
          heading: 'Bảo mật Webhook & Idempotency',
          blocks: [
            {
              type: 'paragraph',
              text: 'Mọi endpoint webhook thanh toán của STUVIN đều kiểm tra chữ ký mật mã trước khi ghi nhận giao dịch và áp dụng idempotency key trên sổ cái tài chính để ngăn chặn ghi trùng khi cổng thanh toán gửi lại sự kiện (retry).',
            },
            {
              type: 'callout',
              tone: 'warning',
              title: 'Kiểm tra HTTPS cho Webhook Production',
              text: 'Stripe, SePay và VNPay yêu cầu endpoint HTTPS có chứng chỉ hợp lệ. Luôn cấu hình biến webhook secret riêng cho từng cổng trong mục Cài đặt Studio → Thanh toán hoặc tệp .env.',
            },
          ],
        },
      ],
    },
    en: {
      title: 'Payment Gateway Integrations',
      sidebarTitle: 'Payment Gateways',
      description:
        'Configure Stripe, SePay / VietQR, VNPay, PayPal, and Polar in STUVIN with verified webhook signatures and 0% platform transaction fees.',
      sections: [
        {
          id: 'supported-gateways',
          heading: 'Built-In Payment Providers',
          blocks: [
            {
              type: 'table',
              headers: ['Provider', 'Primary Region', 'Settlement Mechanism'],
              rows: [
                ['SePay / VietQR', 'Vietnam (VND)', 'Per-invoice dynamic QR codes + instant bank transfer webhook reconciliation.'],
                ['VNPay', 'Vietnam (Local Cards/QR)', 'Hosted redirect checkout + HMAC-SHA512 signed IPN verification.'],
                ['Stripe', 'Global (USD/EUR/GBP...)', 'Stripe Checkout & PaymentIntents + cryptographic webhook verification.'],
                ['PayPal & Polar', 'Global & Subscriptions', 'REST API v2 + idempotent ledger fulfillment via Outbox worker.'],
              ],
            },
          ],
        },
        {
          id: 'webhook-security',
          heading: 'Webhook Verification & Ledger Idempotency',
          blocks: [
            {
              type: 'paragraph',
              text: 'All STUVIN payment webhook handlers enforce strict signature validation before mutating invoice or ledger state and guard every settlement with idempotency keys to stay safe under provider retries.',
            },
            {
              type: 'callout',
              tone: 'warning',
              title: 'HTTPS Required for Production Webhooks',
              text: 'Providers require valid HTTPS endpoints in production. Always set dedicated webhook signing secrets in Studio Settings → Payments or your .env configuration.',
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'integrations/notifications',
    groupId: 'integrations',
    order: 2,
    githubEditPath: 'README.md',
    vi: {
      title: 'Email Giao Dịch, Zalo ZNS & Push Notifications',
      sidebarTitle: 'Email & Thông báo',
      description:
        'Thiết lập kênh gửi email nhắc lịch, xác nhận thanh toán và thông báo đẩy ứng dụng di động qua Resend, Brevo SMTP, Zalo ZNS và Firebase FCM.',
      sections: [
        {
          id: 'channels',
          heading: 'Các kênh thông báo hỗ trợ',
          blocks: [
            {
              type: 'list',
              items: [
                'Resend API: Gửi email giao dịch tốc độ cao, theo dõi trạng thái delivery/bounce qua webhook.',
                'Brevo / Custom SMTP: Tương thích mọi máy chủ SMTP tiêu chuẩn cho các Studio tự vận hành.',
                'Zalo ZNS: Gửi thông báo nhắc lịch học, xác nhận gói thẻ & mã OTP chuẩn mẫu tại thị trường Việt Nam.',
                'Firebase Cloud Messaging (FCM): Đẩy thông báo thời gian thực tới ứng dụng học viên iOS & Android (@stuvin/mobile).',
              ],
            },
          ],
        },
        {
          id: 'encryption',
          heading: 'Mã hóa Email Journal & Worker bất đồng bộ',
          blocks: [
            {
              type: 'paragraph',
              text: 'Tất cả email giao dịch được xếp vào hàng đợi Outbox và gửi bởi services/worker. Nội dung nhật ký email (Email Journal) hỗ trợ mã hóa tầng ứng dụng bằng khóa EMAIL_PAYLOAD_ENCRYPTION_KEY kèm cơ chế xoay khóa an toàn.',
            },
          ],
        },
      ],
    },
    en: {
      title: 'Transactional Email, Zalo ZNS & Push Notifications',
      sidebarTitle: 'Email & Notifications',
      description:
        'Configure booking confirmations, reminders, and mobile push delivery with Resend, Brevo SMTP, Zalo ZNS, and Firebase Cloud Messaging.',
      sections: [
        {
          id: 'channels',
          heading: 'Supported Delivery Channels',
          blocks: [
            {
              type: 'list',
              items: [
                'Resend API: High-deliverability transactional email with signed delivery and bounce webhooks.',
                'Brevo / Custom SMTP: Compatible with standard SMTP relays for self-hosted deployments.',
                'Zalo ZNS: Template-approved class reminders and membership alerts for Vietnam studios.',
                'Firebase Cloud Messaging (FCM): Real-time native push notifications for iOS & Android (@stuvin/mobile).',
              ],
            },
          ],
        },
        {
          id: 'encryption',
          heading: 'Encrypted Email Journal & Async Delivery',
          blocks: [
            {
              type: 'paragraph',
              text: 'Outgoing messages are queued via the durable Outbox pattern and dispatched by services/worker. Email Journal payloads support application-level encryption via EMAIL_PAYLOAD_ENCRYPTION_KEY with zero-downtime key rotation.',
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'developers/local-setup',
    groupId: 'developers',
    order: 1,
    githubEditPath: 'CONTRIBUTING.md',
    vi: {
      title: 'Cài đặt Môi trường Phát triển Local',
      sidebarTitle: 'Cài đặt Local Dev',
      description:
        'Hướng dẫn từng bước chạy STUVIN trên máy cá nhân với Node.js 22, pnpm 10, PostgreSQL 16 (port 5434) và Redis 7 (port 6379).',
      sections: [
        {
          id: 'prerequisites',
          heading: 'Công cụ cần cài đặt',
          blocks: [
            {
              type: 'list',
              items: [
                'Node.js >= 22.12.0',
                'pnpm >= 10.33.0 (bật nhanh qua corepack enable)',
                'Docker Desktop hoặc Docker Engine (để chạy PostgreSQL 16 & Redis 7 local)',
              ],
            },
          ],
        },
        {
          id: 'bootstrap-steps',
          heading: 'Khởi chạy dự án trong 5 bước',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Thiết lập & chạy STUVIN Web local',
              code: `# 1. Cài đặt phụ thuộc toàn monorepo
pnpm install

# 2. Tạo file biến môi trường local
cp .env.local.example .env.local
cp apps/web/.env.example apps/web/.env.local

# 3. Khởi chạy PostgreSQL 16 (5434) & Redis 7 (6379)
docker compose -f docker-compose.local.yml up -d

# 4. Tạo role RLS, chạy 148 migrations, áp FORCE RLS & seed dữ liệu mẫu
pnpm --filter @stuvin/db db:bootstrap:test-roles
pnpm --filter @stuvin/db db:migrate:deploy
pnpm --filter @stuvin/db db:apply:rls
pnpm --filter @stuvin/db db:seed

# 5. Chạy STUVIN Web tại http://localhost:4000
pnpm dev:web`,
            },
            {
              type: 'callout',
              tone: 'tip',
              title: 'Kiểm thử subdomain Docs & Studio trên localhost',
              text: 'Truy cập http://localhost:4000 cho trang chủ, http://localhost:4000/docs (hoặc http://docs.localhost:4000) cho STUVIN Docs, và http://studio1.localhost:4000 khi chạy ở chế độ STUVIN_EDITION=cloud.',
            },
          ],
        },
      ],
    },
    en: {
      title: 'Local Development Setup',
      sidebarTitle: 'Local Dev Setup',
      description:
        'Run STUVIN locally for development and contributions with Node.js 22, pnpm 10, PostgreSQL 16 (port 5434), and Redis 7 (port 6379).',
      sections: [
        {
          id: 'prerequisites',
          heading: 'Prerequisites',
          blocks: [
            {
              type: 'list',
              items: [
                'Node.js >= 22.12.0',
                'pnpm >= 10.33.0 (enable via corepack enable)',
                'Docker Desktop or Docker Engine (for local PostgreSQL 16 & Redis 7)',
              ],
            },
          ],
        },
        {
          id: 'bootstrap-steps',
          heading: '5-Step Local Bootstrap',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Install, migrate, and start STUVIN Web',
              code: `# 1. Install workspace dependencies
pnpm install

# 2. Copy local environment templates
cp .env.local.example .env.local
cp apps/web/.env.example apps/web/.env.local

# 3. Start local PostgreSQL 16 (5434) and Redis 7 (6379)
docker compose -f docker-compose.local.yml up -d

# 4. Bootstrap RLS roles, run migrations, apply FORCE RLS, and seed data
pnpm --filter @stuvin/db db:bootstrap:test-roles
pnpm --filter @stuvin/db db:migrate:deploy
pnpm --filter @stuvin/db db:apply:rls
pnpm --filter @stuvin/db db:seed

# 5. Launch STUVIN Web on http://localhost:4000
pnpm dev:web`,
            },
            {
              type: 'callout',
              tone: 'tip',
              title: 'Testing Docs & Studio Subdomains Locally',
              text: 'Open http://localhost:4000 for the landing page, http://localhost:4000/docs (or http://docs.localhost:4000) for STUVIN Docs, and http://studio1.localhost:4000 when testing multi-studio Cloud mode.',
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'developers/api',
    groupId: 'developers',
    order: 2,
    githubEditPath: 'ARCHITECTURE.md',
    vi: {
      title: 'STUVIN API & Webhooks',
      sidebarTitle: 'API & Webhooks',
      description:
        'Nguyên tắc xác thực tenant-scoped, kiểm soát phân quyền RBAC và tích hợp sự kiện Webhook cho đối tác kỹ thuật & chuỗi Studio.',
      sections: [
        {
          id: 'api-principles',
          heading: 'Nguyên tắc thiết kế API của STUVIN',
          blocks: [
            {
              type: 'list',
              items: [
                'Tenant-Scoped tuyệt đối: Mọi endpoint nghiệp vụ tự động phân giải ngữ cảnh Studio từ host/session và thực thi trong withTenantContext().',
                'Kiểm tra quyền theo Capability: Dùng requirePermission(userId, orgId, "<resource>.<action>") thay vì kiểm tra role thô.',
                'Xác thực đầu vào chặt chẽ bằng Zod và chuẩn hóa mã lỗi JSON (400/401/403/404/409/429).',
                'Giới hạn tần suất (Rate Limiting) phân tán bằng Redis trên các tuyến Auth, POS Checkout và Public Booking.',
              ],
            },
          ],
        },
        {
          id: 'health-public-endpoints',
          heading: 'Ví dụ kiểm tra Health & Endpoint công khai',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Kiểm tra sức khỏe hệ thống & thống kê Open Source',
              code: `# Kiểm tra sức khỏe container (bỏ qua overhead tenant middleware)
curl -i https://stuvin.com/api/health

# Đọc metadata GitHub được cache server-side (Redis TTL 1h)
curl -s https://stuvin.com/api/public/github-stats`,
            },
          ],
        },
      ],
    },
    en: {
      title: 'STUVIN API & Webhooks',
      sidebarTitle: 'API & Webhooks',
      description:
        'Tenant-scoped authentication principles, capability-based RBAC checks, and webhook integrations for developers and multi-branch chains.',
      sections: [
        {
          id: 'api-principles',
          heading: 'API Engineering Principles',
          blocks: [
            {
              type: 'list',
              items: [
                'Strict Tenant Scoping: Every business endpoint resolves Studio context on the server and runs inside withTenantContext() with PostgreSQL FORCE RLS.',
                'Capability-Based RBAC: Routes enforce granular requirePermission(userId, orgId, "<resource>.<action>") checks rather than raw role checks.',
                'Zod Schema Validation: All request payloads are validated with strict Zod contracts and structured HTTP status responses.',
                'Distributed Rate Limiting: Sensitive auth, POS checkout, and public booking endpoints are protected by Redis rate limiters.',
              ],
            },
          ],
        },
        {
          id: 'health-public-endpoints',
          heading: 'Public Health & Metadata Endpoints',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Probe health & cached GitHub stats',
              code: `# Fast-path container health check
curl -i https://stuvin.com/api/health

# Server-cached Open Source repository stats (Redis 1h TTL)
curl -s https://stuvin.com/api/public/github-stats`,
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'developers/contributing',
    groupId: 'developers',
    order: 3,
    githubEditPath: 'CONTRIBUTING.md',
    vi: {
      title: 'Đóng góp Mã nguồn & Quality Gates',
      sidebarTitle: 'Đóng góp (Contributing)',
      description:
        'Quy tắc kỹ thuật bắt buộc, lệnh kiểm định trước khi mở Pull Request và điều khoản Contributor License Agreement (CLA) của STUVIN.',
      sections: [
        {
          id: 'rules',
          heading: '6 quy tắc kỹ thuật bắt buộc',
          blocks: [
            {
              type: 'list',
              ordered: true,
              items: [
                'Viết hoa thương hiệu STUVIN toàn bộ chữ (STUVIN) trong mọi giao diện người dùng, thông báo, email và tài liệu.',
                'Mọi bảng nghiệp vụ mới trong Prisma phải có organizationId, deletedAt, deletedBy và chính sách FORCE RLS tương ứng.',
                'Tuân thủ ranh giới domain (eslint-plugin-boundaries); giao tiếp liên domain qua @stuvin/events.',
                'Không bao giờ sửa/xóa migration đã áp dụng; luôn tạo migration bổ sung mới.',
                'Không dùng dữ liệu giả (mock data) trên các đường dẫn production.',
                'Không hardcode domain hay bí mật; đọc cấu hình qua biến môi trường.',
              ],
            },
          ],
        },
        {
          id: 'quality-gates',
          heading: 'Kiểm định trước khi mở Pull Request',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Chạy tuần tự các cổng chất lượng',
              code: `pnpm --filter @stuvin/db db:generate
pnpm check-types:ci
pnpm lint:ci
pnpm test`,
            },
            {
              type: 'callout',
              tone: 'info',
              title: 'Contributor License Agreement (CLA)',
              text: 'Khi gửi Pull Request tới github.com/stuvin-hq/stuvin, bạn đồng ý cấp phép cho STUVIN phân phối đóng góp đó dưới cả AGPL-3.0 và điều khoản thương mại STUVIN Cloud.',
            },
          ],
        },
      ],
    },
    en: {
      title: 'Contributing Guidelines & Quality Gates',
      sidebarTitle: 'Contributing',
      description:
        'Mandatory engineering invariants, pre-PR verification commands, and STUVIN Contributor License Agreement (CLA) terms.',
      sections: [
        {
          id: 'rules',
          heading: '6 Mandatory Engineering Rules',
          blocks: [
            {
              type: 'list',
              ordered: true,
              items: [
                'Always write STUVIN in ALL CAPS in every user-facing string, title, notification, email, and doc.',
                'Every new business table in Prisma must include organizationId, deletedAt, deletedBy, and matching FORCE RLS SQL policies.',
                'Respect DDD package boundaries (eslint-plugin-boundaries); coordinate cross-domain side effects via @stuvin/events.',
                'Never edit or delete already-applied Prisma migrations — always add forward-only migrations.',
                'Zero mock data in production runtime paths.',
                'Never hardcode domains or secrets; read configuration via environment variables.',
              ],
            },
          ],
        },
        {
          id: 'quality-gates',
          heading: 'Pre-PR Quality Checklist',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Run all local verification gates',
              code: `pnpm --filter @stuvin/db db:generate
pnpm check-types:ci
pnpm lint:ci
pnpm test`,
            },
            {
              type: 'callout',
              tone: 'info',
              title: 'Contributor License Agreement (CLA)',
              text: 'By opening a Pull Request against github.com/stuvin-hq/stuvin, you grant STUVIN permission to distribute your contribution under both AGPL-3.0 and STUVIN Cloud commercial terms.',
            },
          ],
        },
      ],
    },
  },
]
