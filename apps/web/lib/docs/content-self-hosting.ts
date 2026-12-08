import type { DocPageDefinition } from './types'

export const SELF_HOSTING_DOCS: DocPageDefinition[] = [
  {
    slug: 'self-hosting/docker',
    groupId: 'self-hosting',
    order: 1,
    githubEditPath: 'docker-compose.yml',
    vi: {
      title: 'Tự triển khai STUVIN bằng Docker Compose',
      sidebarTitle: 'Docker Quickstart',
      description:
        'Khởi chạy toàn bộ STUVIN Community Edition (PostgreSQL 16 + FORCE RLS, Redis 7, Migration, Web & Worker) chỉ trong 2 phút.',
      badge: 'Khuyến nghị',
      sections: [
        {
          id: 'prerequisites',
          heading: 'Yêu cầu phần cứng & hệ thống',
          blocks: [
            {
              type: 'list',
              items: [
                'Linux VPS (Ubuntu 24.04 LTS khuyến nghị) hoặc máy chủ hỗ trợ Docker Engine >= 24 và Docker Compose v2.',
                'Tối thiểu 2 vCPU, 4 GB RAM (khuyến nghị 4 vCPU, 8 GB RAM khi build image trực tiếp trên máy chủ) và 20 GB SSD.',
                'Một tên miền (ví dụ studio.yourdomain.com) nếu muốn mở công khai qua HTTPS.',
              ],
            },
          ],
        },
        {
          id: 'quickstart',
          heading: 'Các bước cài đặt 1 lệnh',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Khởi chạy STUVIN Community',
              code: `# 1. Tải mã nguồn STUVIN Community (AGPL-3.0)
git clone https://github.com/stuvin-hq/stuvin.git
cd stuvin

# 2. Tạo tệp cấu hình môi trường từ mẫu
cp .env.example .env

# 3. Sinh các khóa bí mật an toàn (thay thế giá trị mặc định trong .env)
openssl rand -hex 32   # dùng cho BETTER_AUTH_SECRET, QR_SIGNING_SECRET, mật khẩu DB/Redis

# 4. Khởi chạy toàn bộ stack (Postgres 16, Redis 7, db-init, Web, Worker)
docker compose up -d`,
            },
            {
              type: 'callout',
              tone: 'warning',
              title: 'Bắt buộc đổi mật khẩu & secret mặc định trước khi mở Internet',
              text: 'Không bao giờ sử dụng giá trị mẫu trong .env.example cho môi trường production. Hãy đặt mật khẩu mạnh riêng biệt cho POSTGRES_PASSWORD, APP_DB_PASSWORD, PLATFORM_DB_PASSWORD, REDIS_PASSWORD và BETTER_AUTH_SECRET.',
            },
          ],
        },
        {
          id: 'first-launch',
          heading: 'Kiểm tra & khởi tạo Studio đầu tiên',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Kiểm tra trạng thái các container',
              code: `docker compose ps
docker compose logs -f db-init
curl -sf http://localhost:4000/api/health`,
            },
            {
              type: 'paragraph',
              text: 'Sau khi container db-init hoàn tất migration + áp dụng FORCE RLS và /api/health trả về HTTP 200, mở trình duyệt tại http://localhost:4000 (hoặc tên miền HTTPS của bạn). Hệ thống sẽ tự động dẫn bạn qua màn hình tạo tài khoản Quản trị viên và khởi tạo Studio đầu tiên.',
            },
          ],
        },
      ],
    },
    en: {
      title: 'Self-Hosting STUVIN with Docker Compose',
      sidebarTitle: 'Docker Quickstart',
      description:
        'Deploy the complete STUVIN Community Edition stack (PostgreSQL 16 + FORCE RLS, Redis 7, migrations, Web & Worker) in 2 minutes.',
      badge: 'Recommended',
      sections: [
        {
          id: 'prerequisites',
          heading: 'System Requirements',
          blocks: [
            {
              type: 'list',
              items: [
                'Linux server (Ubuntu 24.04 LTS recommended) with Docker Engine >= 24 and Docker Compose v2.',
                'Minimum 2 vCPU, 4 GB RAM (4 vCPU / 8 GB RAM recommended when building images directly on host) and 20 GB SSD.',
                'A domain name (e.g. studio.yourdomain.com) for public HTTPS access.',
              ],
            },
          ],
        },
        {
          id: 'quickstart',
          heading: '1-Command Quickstart',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Launch STUVIN Community',
              code: `# 1. Clone STUVIN Community (AGPL-3.0)
git clone https://github.com/stuvin-hq/stuvin.git
cd stuvin

# 2. Copy the environment template
cp .env.example .env

# 3. Generate strong secrets and update .env before exposing publicly
openssl rand -hex 32   # for BETTER_AUTH_SECRET, QR_SIGNING_SECRET, DB & Redis passwords

# 4. Start PostgreSQL 16 (RLS), Redis 7, db-init migrations, Web & Worker
docker compose up -d`,
            },
            {
              type: 'callout',
              tone: 'warning',
              title: 'Replace all default secrets before exposing publicly',
              text: 'Never run a public server with placeholder values from .env.example. Set unique, high-entropy passwords for POSTGRES_PASSWORD, APP_DB_PASSWORD, PLATFORM_DB_PASSWORD, REDIS_PASSWORD, and BETTER_AUTH_SECRET.',
            },
          ],
        },
        {
          id: 'first-launch',
          heading: 'Verify Health & Initialize Your Studio',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Check containers & health endpoint',
              code: `docker compose ps
docker compose logs -f db-init
curl -sf http://localhost:4000/api/health`,
            },
            {
              type: 'paragraph',
              text: 'Once db-init completes migrations and RLS setup and /api/health returns HTTP 200, open http://localhost:4000 (or your HTTPS domain). STUVIN guides you directly to create your Admin account and initialize your single Studio.',
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'self-hosting/environment',
    groupId: 'self-hosting',
    order: 2,
    githubEditPath: '.env.example',
    vi: {
      title: 'Tham chiếu Biến Môi Trường (.env)',
      sidebarTitle: 'Biến môi trường',
      description:
        'Danh sách các biến môi trường bắt buộc và tùy chọn khi triển khai STUVIN Web và Background Worker.',
      sections: [
        {
          id: 'core-vars',
          heading: 'Biến bắt buộc cho lõi hệ thống',
          blocks: [
            {
              type: 'table',
              headers: ['Biến môi trường', 'Bắt buộc', 'Mô tả'],
              rows: [
                ['POSTGRES_PASSWORD / APP_DB_PASSWORD / PLATFORM_DB_PASSWORD', 'Có', 'Mật khẩu 3 role PostgreSQL tách quyền (owner, runtime RLS, platform).'],
                ['REDIS_PASSWORD', 'Có', 'Mật khẩu xác thực Redis 7 cho cache tenant, rate-limit và BullMQ.'],
                ['BETTER_AUTH_SECRET', 'Có', 'Khóa ký phiên đăng nhập tối thiểu 32 ký tự ngẫu nhiên.'],
                ['NEXT_PUBLIC_APP_URL / APP_DOMAIN', 'Có', 'URL gốc công khai (vd: https://studio.yourdomain.com) và domain tương ứng.'],
                ['STUVIN_EDITION / NEXT_PUBLIC_STUVIN_EDITION', 'Có', 'Giá trị "community" cho bản tự host Single-Studio.'],
                ['QR_SIGNING_SECRET', 'Khuyến nghị', 'Khóa 32-byte phía server để ký mã QR điểm danh học viên.'],
              ],
            },
          ],
        },
        {
          id: 'optional-vars',
          heading: 'Biến tùy chọn (Email, Thanh toán & Open Source)',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Ví dụ biến tùy chọn trong .env',
              code: `# Email giao dịch (chọn Resend hoặc SMTP)
RESEND_API_KEY="re_..."
EMAIL_PAYLOAD_ENCRYPTION_KEY="<32-byte-hex>"

# Cổng thanh toán (chỉ điền cổng Studio bạn sử dụng)
STRIPE_SECRET_KEY="sk_live_..."
SEPAY_WEBHOOK_SECRET="..."

# Tùy chỉnh thông tin Open Source / GitHub
NEXT_PUBLIC_GITHUB_REPO="stuvin-hq/stuvin"
NEXT_PUBLIC_GITHUB_STAR_MIN_DISPLAY="50"
GITHUB_TOKEN=""`,
            },
          ],
        },
      ],
    },
    en: {
      title: 'Environment Variables Reference (.env)',
      sidebarTitle: 'Environment Variables',
      description:
        'Required and optional environment variables for configuring STUVIN Web, PostgreSQL RLS roles, Redis, and Background Worker.',
      sections: [
        {
          id: 'core-vars',
          heading: 'Required Core Variables',
          blocks: [
            {
              type: 'table',
              headers: ['Variable', 'Required', 'Description'],
              rows: [
                ['POSTGRES_PASSWORD / APP_DB_PASSWORD / PLATFORM_DB_PASSWORD', 'Yes', 'Passwords for the 3 isolated PostgreSQL roles (owner, runtime RLS, platform).'],
                ['REDIS_PASSWORD', 'Yes', 'Authentication password for Redis 7 (cache, rate-limiting, BullMQ queues).'],
                ['BETTER_AUTH_SECRET', 'Yes', 'High-entropy session signing secret (minimum 32 random characters).'],
                ['NEXT_PUBLIC_APP_URL / APP_DOMAIN', 'Yes', 'Public origin (e.g. https://studio.yourdomain.com) and bare domain name.'],
                ['STUVIN_EDITION / NEXT_PUBLIC_STUVIN_EDITION', 'Yes', 'Set to "community" for self-hosted Single-Studio deployments.'],
                ['QR_SIGNING_SECRET', 'Recommended', 'Server-only 32-byte secret used to sign student check-in QR tokens.'],
              ],
            },
          ],
        },
        {
          id: 'optional-vars',
          heading: 'Optional Integrations & GitHub Metadata',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Optional .env settings',
              code: `# Transactional email (Resend or SMTP)
RESEND_API_KEY="re_..."
EMAIL_PAYLOAD_ENCRYPTION_KEY="<32-byte-hex>"

# Payment gateways (configure only the providers your studio uses)
STRIPE_SECRET_KEY="sk_live_..."
SEPAY_WEBHOOK_SECRET="..."

# Open Source & Docs metadata
NEXT_PUBLIC_GITHUB_REPO="stuvin-hq/stuvin"
NEXT_PUBLIC_GITHUB_STAR_MIN_DISPLAY="50"
GITHUB_TOKEN=""`,
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'self-hosting/database-rls',
    groupId: 'self-hosting',
    order: 3,
    githubEditPath: 'infrastructure/postgres/init-community-roles.sh',
    vi: {
      title: 'PostgreSQL FORCE RLS, Migration & Sao lưu',
      sidebarTitle: 'Database & Backup',
      description:
        'Cách STUVIN khởi tạo vai trò PostgreSQL 16 an toàn, chạy migration an toàn và thiết lập sao lưu/phục hồi định kỳ.',
      sections: [
        {
          id: 'rls-bootstrap',
          heading: 'Khởi tạo Role & FORCE RLS tự động',
          blocks: [
            {
              type: 'paragraph',
              text: 'Trong docker-compose.yml, script infrastructure/postgres/init-community-roles.sh tự động tạo role stuvin_app (NOBYPASSRLS) và stuvin_platform_admin khi khởi tạo volume mới. Sau đó container db-init chạy tuần tự prisma migrate deploy và apply-rls.sql trước khi Web khởi động.',
            },
            {
              type: 'callout',
              tone: 'info',
              title: 'Bất biến Migration Forward-Only',
              text: 'STUVIN không bao giờ sửa hoặc xóa các file migration cũ. Khi nâng cấp phiên bản mới, chỉ cần chạy lại docker compose up -d để db-init áp dụng các migration bổ sung mới nhất.',
            },
          ],
        },
        {
          id: 'backup-restore',
          heading: 'Sao lưu & Phục hồi PostgreSQL hằng ngày',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Backup nén & khôi phục dữ liệu',
              code: `# Sao lưu toàn bộ database thành file nén có timestamp
docker exec stuvin_community_postgres \\
  pg_dump -U stuvin -Fc stuvin_community > "backup-$(date +%Y%m%d-%H%M).dump"

# Khôi phục từ file backup khi cần
docker exec -i stuvin_community_postgres \\
  pg_restore -U stuvin -d stuvin_community --clean --if-exists < backup-20261208-0000.dump`,
            },
            {
              type: 'callout',
              tone: 'tip',
              title: 'Khuyến nghị sao lưu ngoài máy chủ (Off-site)',
              text: 'Hãy đặt cronjob sao lưu hằng ngày và đồng bộ bản dump đã mã hóa lên Cloudflare R2, AWS S3 hoặc Backblaze B2, và diễn tập restore định kỳ mỗi tháng.',
            },
          ],
        },
      ],
    },
    en: {
      title: 'PostgreSQL FORCE RLS, Migrations & Backups',
      sidebarTitle: 'Database & Backups',
      description:
        'How STUVIN provisions least-privilege PostgreSQL 16 roles, runs forward-only migrations, and performs reliable backups and restores.',
      sections: [
        {
          id: 'rls-bootstrap',
          heading: 'Automatic Role & FORCE RLS Bootstrap',
          blocks: [
            {
              type: 'paragraph',
              text: 'In docker-compose.yml, infrastructure/postgres/init-community-roles.sh provisions stuvin_app (NOBYPASSRLS) and stuvin_platform_admin on fresh volumes. The one-shot db-init container then runs Prisma migrations and apply-rls.sql before Web and Worker start.',
            },
            {
              type: 'callout',
              tone: 'info',
              title: 'Forward-Only Migrations',
              text: 'STUVIN never mutates already-applied migrations. Upgrading to a newer release simply requires pulling the latest code/images and re-running docker compose up -d.',
            },
          ],
        },
        {
          id: 'backup-restore',
          heading: 'Daily Backup & Restore Commands',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Compressed pg_dump and pg_restore',
              code: `# Create a timestamped custom-format PostgreSQL backup
docker exec stuvin_community_postgres \\
  pg_dump -U stuvin -Fc stuvin_community > "backup-$(date +%Y%m%d-%H%M).dump"

# Restore from a dump archive
docker exec -i stuvin_community_postgres \\
  pg_restore -U stuvin -d stuvin_community --clean --if-exists < backup-20261208-0000.dump`,
            },
            {
              type: 'callout',
              tone: 'tip',
              title: 'Always keep off-site backups',
              text: 'Schedule daily cron backups, upload encrypted dumps to Cloudflare R2 / S3 / Backblaze B2, and rehearse a restore onto a staging database monthly.',
            },
          ],
        },
      ],
    },
  },
  {
    slug: 'self-hosting/reverse-proxy',
    groupId: 'self-hosting',
    order: 4,
    githubEditPath: 'docker-compose.yml',
    vi: {
      title: 'Cấu hình Reverse Proxy HTTPS (Caddy / Nginx) & Nâng cấp',
      sidebarTitle: 'Reverse Proxy & SSL',
      description:
        'Đưa STUVIN Community lên tên miền thật với chứng chỉ HTTPS tự động bằng Caddy hoặc Nginx và quy trình nâng cấp an toàn.',
      sections: [
        {
          id: 'caddy-https',
          heading: 'Cách nhanh nhất: Caddy tự động cấp SSL Let’s Encrypt',
          blocks: [
            {
              type: 'code',
              language: 'text',
              title: '/etc/caddy/Caddyfile',
              code: `studio.yourdomain.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:4000 {
        header_up Host {host}
        header_up X-Forwarded-Proto {scheme}
    }
}`,
            },
            {
              type: 'paragraph',
              text: 'Cập nhật NEXT_PUBLIC_APP_URL="https://studio.yourdomain.com" và APP_DOMAIN="studio.yourdomain.com" trong tệp .env, sau đó khởi động lại container web để Better Auth và callback cổng thanh toán nhận đúng origin HTTPS.',
            },
          ],
        },
        {
          id: 'upgrade-flow',
          heading: 'Quy trình nâng cấp phiên bản mới',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Nâng cấp an toàn kèm backup trước',
              code: `# 1. Backup PostgreSQL trước khi nâng cấp
docker exec stuvin_community_postgres pg_dump -U stuvin -Fc stuvin_community > pre-upgrade.dump

# 2. Kéo mã nguồn mới nhất từ GitHub
git pull origin main

# 3. Rebuild và áp dụng migration mới tự động
docker compose up -d --build`,
            },
          ],
        },
      ],
    },
    en: {
      title: 'Production HTTPS Reverse Proxy (Caddy / Nginx) & Upgrades',
      sidebarTitle: 'Reverse Proxy & SSL',
      description:
        'Expose STUVIN Community on your custom domain with automatic HTTPS using Caddy or Nginx, plus safe upgrade procedures.',
      sections: [
        {
          id: 'caddy-https',
          heading: 'Fastest HTTPS Setup with Caddy',
          blocks: [
            {
              type: 'code',
              language: 'text',
              title: '/etc/caddy/Caddyfile',
              code: `studio.yourdomain.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:4000 {
        header_up Host {host}
        header_up X-Forwarded-Proto {scheme}
    }
}`,
            },
            {
              type: 'paragraph',
              text: 'Update NEXT_PUBLIC_APP_URL="https://studio.yourdomain.com" and APP_DOMAIN="studio.yourdomain.com" in .env, then restart the web container so Better Auth and payment webhooks use your HTTPS origin.',
            },
          ],
        },
        {
          id: 'upgrade-flow',
          heading: 'Safe Upgrade Procedure',
          blocks: [
            {
              type: 'code',
              language: 'bash',
              title: 'Backup, pull, and rebuild',
              code: `# 1. Always take a PostgreSQL snapshot first
docker exec stuvin_community_postgres pg_dump -U stuvin -Fc stuvin_community > pre-upgrade.dump

# 2. Pull the latest release from GitHub
git pull origin main

# 3. Rebuild and run additive migrations automatically
docker compose up -d --build`,
            },
          ],
        },
      ],
    },
  },
]
