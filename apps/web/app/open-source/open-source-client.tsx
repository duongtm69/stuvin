'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChatsCircle,
  Code,
  Copy,
  Database,
  GitBranch,
  HardDrives,
  LockKey,
  Scales,
  ShieldCheck,
  TerminalWindow,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { GitHubStarPill } from '@/components/marketing/github-star-pill'
import { getDocsLink, getOpenSourceConfig } from '@/lib/open-source'

export function OpenSourceClient({ initialStars }: { initialStars: number | null }) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const config = getOpenSourceConfig()
  const [activeTab, setActiveTab] = useState<'docker' | 'local'>('docker')
  const [copied, setCopied] = useState(false)

  const dockerSnippet = `# 1. Clone STUVIN Community (AGPL-3.0)\ngit clone ${config.repoUrl}.git\ncd ${config.repoName}\n\n# 2. Configure environment (replace secrets before exposing publicly)\ncp .env.example .env\n\n# 3. Start PostgreSQL 16 (FORCE RLS), Redis 7, Migrations, Web & Worker\ndocker compose up -d`

  const localSnippet = `# Prerequisites: Node.js >= 22.12.0, pnpm >= 10.33.0, Docker\npnpm install\ncp .env.local.example .env.local\ncp apps/web/.env.example apps/web/.env.local\n\ndocker compose -f docker-compose.local.yml up -d\npnpm --filter @stuvin/db db:bootstrap:test-roles\npnpm --filter @stuvin/db db:migrate:deploy\npnpm --filter @stuvin/db db:apply:rls\npnpm --filter @stuvin/db db:seed\npnpm dev:web`

  const currentSnippet = activeTab === 'docker' ? dockerSnippet : localSnippet

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentSnippet)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  }

  const comparisonRows = isVi
    ? [
        {
          label: 'Giấy phép (License)',
          community: 'AGPL-3.0 (Mã nguồn mở công khai)',
          cloud: 'Commercial Managed SaaS (STUVIN Cloud)',
        },
        {
          label: 'Tính năng quản trị Studio',
          community: 'Mở khóa 100% tính năng Studio (Lịch, Appointment, POS, Lương, CRM, Marketing, Portal)',
          cloud: '100% tính năng theo gói (Free / Starter / Pro / Scale)',
        },
        {
          label: 'Số lượng Studio / Chi nhánh',
          community: '1 Studio duy nhất (STUVIN_EDITION=community)',
          cloud: 'Đa Studio & Đa chi nhánh tập trung (All-Access Pass)',
        },
        {
          label: 'Tên miền & SSL',
          community: 'Single-domain trực tiếp (tự cấu hình Nginx/Caddy SSL)',
          cloud: 'Tức thì *.stuvin.com + Custom Domain On-Demand TLS tự động',
        },
        {
          label: 'Hạ tầng, Backup & Cập nhật',
          community: 'Tự vận hành Docker Compose, PostgreSQL backup, SMTP & cổng thanh toán',
          cloud: 'Zero-Ops: Managed hosting, sao lưu PITR hằng ngày & cập nhật tự động',
        },
        {
          label: 'Thương hiệu (White-label)',
          community: 'Giữ nguyên nhãn "Powered by STUVIN"',
          cloud: 'Tùy chọn White-label gỡ hoàn toàn nhãn STUVIN (Pro & Scale)',
        },
      ]
    : [
        {
          label: 'License',
          community: 'AGPL-3.0 (Public Open Source)',
          cloud: 'Commercial Managed SaaS (STUVIN Cloud)',
        },
        {
          label: 'Studio Operational Features',
          community: '100% Studio features unlocked (Classes, Appointments, POS, Payroll, CRM, Marketing, Portal)',
          cloud: '100% Studio features across Free / Starter / Pro / Scale plans',
        },
        {
          label: 'Studio / Branch Capacity',
          community: '1 Studio (STUVIN_EDITION=community)',
          cloud: 'Multi-Studio & Multi-Branch centralized operations + All-Access Pass',
        },
        {
          label: 'Domains & TLS',
          community: 'Direct single-domain routing (self-managed reverse proxy/SSL)',
          cloud: 'Instant *.stuvin.com + automated Custom Domain On-Demand TLS',
        },
        {
          label: 'Infrastructure & Backups',
          community: 'Self-managed Docker Compose, PostgreSQL backups, SMTP & gateways',
          cloud: 'Zero-Ops managed hosting, daily PITR backups & automated updates',
        },
        {
          label: 'Branding / White-label',
          community: '"Powered by STUVIN" attribution preserved',
          cloud: 'Full White-label branding removal included on Pro & Scale',
        },
      ]

  const archCards = [
    {
      icon: Database,
      metric: 'PostgreSQL 16 + FORCE RLS',
      title: isVi ? 'Cô lập dữ liệu tầng Database' : 'Database-Enforced Isolation',
      desc: isVi
        ? '190+ bảng nghiệp vụ áp dụng FORCE ROW LEVEL SECURITY, 148 Prisma migrations và sổ cái tài chính bất biến.'
        : '190+ tenant-scoped tables enforcing FORCE ROW LEVEL SECURITY, 148 Prisma migrations, and immutable financial ledgers.',
    },
    {
      icon: Code,
      metric: '39 Workspaces · TS Strict',
      title: isVi ? 'Kiến trúc Domain-Driven Design' : 'Modular DDD Monorepo',
      desc: isVi
        ? 'Ranh giới domain kiểm soát bằng ESLint boundaries, giao tiếp qua Event Bus và hàng đợi BullMQ Outbox.'
        : 'Strict ESLint domain boundaries across class, finance, payroll, POS, and CRM packages with BullMQ outbox workers.',
    },
    {
      icon: HardDrives,
      metric: 'Next.js 16 · Expo Mobile',
      title: isVi ? 'Full-Stack Web & Native App' : 'Unified Web, Portal & Mobile',
      desc: isVi
        ? 'Dashboard quản trị, trang đặt lịch công khai, Customer Portal và ứng dụng di động React Native trong cùng hệ thống.'
        : 'Studio dashboard, public booking storefront, Customer Portal, and Expo React Native mobile app in one cohesive stack.',
    },
    {
      icon: LockKey,
      metric: 'Dual-License · Zero Lock-In',
      title: isVi ? 'Toàn quyền sở hữu dữ liệu' : 'Full Data Ownership',
      desc: isVi
        ? 'Chuyển đổi liền mạch giữa STUVIN Community và STUVIN Cloud bất kỳ lúc nào mà không thay đổi cấu trúc dữ liệu.'
        : 'Migrate cleanly between STUVIN Community and STUVIN Cloud anytime using the exact same PostgreSQL schema.',
    },
  ]

  return (
    <div style={{ backgroundColor: '#0F172A', minHeight: '100vh', color: '#F8FAFC' }}>
      <PublicNavbar />

      {/* HERO SECTION */}
      <section
        style={{
          background: 'radial-gradient(ellipse at 50% 0%, #312E81 0%, #1E1B4B 52%, #0F172A 100%)',
          padding: '148px 24px 88px',
          textAlign: 'center',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div style={{ maxWidth: '940px', margin: '0 auto', position: 'relative', zIndex: 2 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 14px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(45, 212, 191, 0.14)',
              border: '1px solid rgba(45, 212, 191, 0.3)',
              color: '#2DD4BF',
              fontSize: '12px',
              fontWeight: 800,
              letterSpacing: '0.07em',
              textTransform: 'uppercase',
              marginBottom: '22px',
              fontFamily: 'var(--font-inter)',
            }}
          >
            <GitBranch size={14} weight="bold" />
            <span>STUVIN Open Source · AGPL-3.0</span>
          </div>

          <h1
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: 'clamp(36px, 5.2vw, 60px)',
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: '-0.035em',
              color: '#FFFFFF',
              margin: '0 auto 20px',
            }}
          >
            {isVi ? (
              <>
                Hệ điều hành Studio <span style={{ color: '#2DD4BF' }}>Mã nguồn mở</span> chuẩn Production
              </>
            ) : (
              <>
                The Production-Grade <span style={{ color: '#2DD4BF' }}>Open-Source</span> Studio OS
              </>
            )}
          </h1>

          <p
            style={{
              fontFamily: 'var(--font-inter)',
              fontSize: '18px',
              lineHeight: 1.65,
              color: 'rgba(241, 245, 249, 0.78)',
              maxWidth: '720px',
              margin: '0 auto 32px',
            }}
          >
            {isVi
              ? 'Tự triển khai STUVIN Community Edition miễn phí cho 1 Studio với đầy đủ 100% tính năng quản trị, hoặc bắt đầu ngay trên STUVIN Cloud mà không cần lo về máy chủ, SSL hay sao lưu.'
              : 'Self-host STUVIN Community Edition free for 1 Studio with 100% of operational features unlocked, or launch instantly on STUVIN Cloud with zero DevOps overhead.'}
          </p>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <GitHubStarPill
              variant="dark"
              initialStars={initialStars}
              label={`github.com/${config.repo}`}
            />

            <a
              href={getDocsLink('/self-hosting/docker')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                backgroundColor: '#2DD4BF',
                color: '#071813',
                fontSize: '14px',
                fontWeight: 800,
                padding: '11px 24px',
                borderRadius: '9999px',
                textDecoration: 'none',
                fontFamily: 'var(--font-inter)',
                boxShadow: '0 8px 24px rgba(45, 212, 191, 0.35)',
              }}
            >
              <TerminalWindow size={16} weight="bold" />
              <span>{isVi ? 'Bắt đầu Self-Host' : 'Self-Host Quickstart'}</span>
            </a>

            <Link
              href="/pricing"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 18px',
                borderRadius: '9999px',
                border: '1px solid rgba(255, 255, 255, 0.2)',
                color: '#FFFFFF',
                fontSize: '13.5px',
                fontWeight: 600,
                textDecoration: 'none',
                fontFamily: 'var(--font-inter)',
              }}
            >
              <span>{isVi ? 'Xem STUVIN Cloud' : 'Explore STUVIN Cloud'}</span>
              <ArrowRight size={14} weight="bold" />
            </Link>
          </div>
        </div>
      </section>

      {/* MAIN LIGHT CONTENT SHEET */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          color: '#0F172A',
          borderBottomLeftRadius: '44px',
          borderBottomRightRadius: '44px',
          position: 'relative',
          zIndex: 2,
          padding: '80px 24px 88px',
          overflow: 'hidden',
        }}
      >
        <div style={{ maxWidth: '1160px', margin: '0 auto' }}>
          {/* 1. QUICKSTART TERMINAL */}
          <section style={{ marginBottom: '88px' }}>
            <div style={{ textAlign: 'center', maxWidth: '720px', margin: '0 auto 32px' }}>
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#0D9488', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '8px' }}>
                {isVi ? 'Triển khai trong 2 phút' : 'Deploy in 2 Minutes'}
              </div>
              <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: 'clamp(28px, 3.6vw, 40px)', fontWeight: 800, letterSpacing: '-0.025em', margin: '0 0 12px 0' }}>
                {isVi ? '1-Command Self-Host với Docker Compose' : '1-Command Self-Host with Docker Compose'}
              </h2>
              <p style={{ fontSize: '15.5px', color: '#475569', lineHeight: 1.6, margin: 0 }}>
                {isVi
                  ? 'Tự động khởi chạy PostgreSQL 16 (kèm vai trò FORCE RLS), Redis 7, migration, STUVIN Web và Background Worker.'
                  : 'Automatically provisions PostgreSQL 16 (with FORCE RLS roles), Redis 7, Prisma migrations, STUVIN Web, and Background Worker.'}
              </p>
            </div>

            <div
              style={{
                maxWidth: '880px',
                margin: '0 auto',
                backgroundColor: '#020617',
                borderRadius: '20px',
                overflow: 'hidden',
                border: '1px solid #1E293B',
                boxShadow: '0 24px 50px -16px rgba(15, 23, 42, 0.35)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                  padding: '12px 18px',
                  backgroundColor: '#0F172A',
                  borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setActiveTab('docker')}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      backgroundColor: activeTab === 'docker' ? '#2DD4BF' : 'rgba(255,255,255,0.08)',
                      color: activeTab === 'docker' ? '#071813' : '#CBD5E1',
                    }}
                  >
                    Docker Compose (Recommended)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('local')}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      backgroundColor: activeTab === 'local' ? '#2DD4BF' : 'rgba(255,255,255,0.08)',
                      color: activeTab === 'local' ? '#071813' : '#CBD5E1',
                    }}
                  >
                    Local Contributor Setup
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleCopy}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255, 255, 255, 0.08)',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    color: copied ? '#2DD4BF' : '#E2E8F0',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {copied ? <Check size={14} weight="bold" /> : <Copy size={14} weight="bold" />}
                  <span>{copied ? (isVi ? 'Đã sao chép' : 'Copied') : isVi ? 'Sao chép lệnh' : 'Copy commands'}</span>
                </button>
              </div>

              <pre
                style={{
                  margin: 0,
                  padding: '24px',
                  fontFamily: 'var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: '13.5px',
                  lineHeight: 1.8,
                  color: '#E2E8F0',
                  overflowX: 'auto',
                }}
              >
                <code>{currentSnippet}</code>
              </pre>
            </div>
          </section>

          {/* 2. EDITION COMPARISON TABLE */}
          <section style={{ marginBottom: '88px' }}>
            <div style={{ textAlign: 'center', maxWidth: '720px', margin: '0 auto 36px' }}>
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#0D9488', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '8px' }}>
                {isVi ? 'Lựa chọn phiên bản phù hợp' : 'Choose Your Edition'}
              </div>
              <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: 'clamp(28px, 3.6vw, 40px)', fontWeight: 800, letterSpacing: '-0.025em', margin: '0 0 12px 0' }}>
                STUVIN Community vs. STUVIN Cloud
              </h2>
            </div>

            <div style={{ overflowX: 'auto', borderRadius: '20px', border: '1px solid #E2E8F0' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                    <th style={{ padding: '18px 20px', fontWeight: 800, color: '#0F172A', width: '24%' }}>
                      {isVi ? 'Hạng mục' : 'Capability'}
                    </th>
                    <th style={{ padding: '18px 20px', fontWeight: 800, color: '#0F172A', width: '38%' }}>
                      STUVIN Community (Self-Hosted)
                    </th>
                    <th style={{ padding: '18px 20px', fontWeight: 800, color: '#0D9488', width: '38%', backgroundColor: '#F0FDFA' }}>
                      STUVIN Cloud (Managed SaaS)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comparisonRows.map((row, idx) => (
                    <tr key={row.label} style={{ borderBottom: idx < comparisonRows.length - 1 ? '1px solid #E2E8F0' : 'none' }}>
                      <td style={{ padding: '16px 20px', fontWeight: 700, color: '#1E293B' }}>{row.label}</td>
                      <td style={{ padding: '16px 20px', color: '#475569', lineHeight: 1.55 }}>{row.community}</td>
                      <td style={{ padding: '16px 20px', color: '#0F172A', lineHeight: 1.55, backgroundColor: '#F0FDFA', fontWeight: 500 }}>
                        {row.cloud}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 3. ARCHITECTURE HIGHLIGHTS */}
          <section style={{ marginBottom: '88px' }}>
            <div style={{ textAlign: 'center', maxWidth: '720px', margin: '0 auto 36px' }}>
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#0D9488', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '8px' }}>
                {isVi ? 'Kiến trúc chuẩn doanh nghiệp' : 'Engineering Architecture'}
              </div>
              <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: 'clamp(28px, 3.6vw, 40px)', fontWeight: 800, letterSpacing: '-0.025em', margin: 0 }}>
                {isVi ? 'Được xây dựng để vận hành thật ở quy mô lớn' : 'Engineered for Real-World Production Scale'}
              </h2>
            </div>

            <div
              className="os-arch-grid"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '20px',
              }}
            >
              {archCards.map((card) => {
                const Icon = card.icon
                return (
                  <div
                    key={card.title}
                    style={{
                      padding: '28px',
                      borderRadius: '20px',
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', gap: '12px' }}>
                      <div
                        style={{
                          width: '42px',
                          height: '42px',
                          borderRadius: '12px',
                          backgroundColor: '#ECFDF5',
                          color: '#0D9488',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Icon size={22} weight="bold" />
                      </div>
                      <span
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 700,
                          color: '#0D9488',
                          backgroundColor: '#F0FDFA',
                          border: '1px solid #CCFBF1',
                          padding: '4px 10px',
                          borderRadius: '9999px',
                          fontFamily: 'var(--font-geist-mono), monospace',
                        }}
                      >
                        {card.metric}
                      </span>
                    </div>
                    <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '19px', fontWeight: 800, margin: '0 0 8px 0', color: '#0F172A' }}>
                      {card.title}
                    </h3>
                    <p style={{ fontSize: '14px', color: '#475569', lineHeight: 1.6, margin: 0 }}>
                      {card.desc}
                    </p>
                  </div>
                )
              })}
            </div>
          </section>

          {/* 4. GOVERNANCE, DOCS & CONTRIBUTING LINKS */}
          <section>
            <div
              className="os-links-grid"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '16px',
              }}
            >
              {[
                {
                  icon: BookOpen,
                  title: 'STUVIN Docs',
                  desc: isVi ? 'Hướng dẫn Self-Host, cấu hình thanh toán & API' : 'Self-hosting, payment gateways & API guides',
                  href: getDocsLink('/'),
                  external: getDocsLink('/').startsWith('http'),
                },
                {
                  icon: Scales,
                  title: isVi ? 'Giấy phép & CLA' : 'Licensing & CLA',
                  desc: isVi ? 'Điều khoản AGPL-3.0, Thương mại & nhãn hiệu STUVIN' : 'AGPL-3.0, Commercial License & STUVIN trademark',
                  href: '/open-source/licensing',
                  external: false,
                },
                {
                  icon: ShieldCheck,
                  title: isVi ? 'Chính sách bảo mật' : 'Security Policy',
                  desc: isVi ? 'Báo cáo lỗ hổng riêng tư qua security@stuvin.com' : 'Private vulnerability disclosure via security@stuvin.com',
                  href: '/security',
                  external: false,
                },
                {
                  icon: ChatsCircle,
                  title: 'GitHub Discussions',
                  desc: isVi ? 'Thảo luận tính năng, hỏi đáp & đóng góp Pull Request' : 'Feature discussions, Q&A & community Pull Requests',
                  href: config.discussionsUrl,
                  external: true,
                },
              ].map((card) => {
                const Icon = card.icon
                const content = (
                  <div
                    style={{
                      padding: '22px',
                      borderRadius: '18px',
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      height: '100%',
                      boxSizing: 'border-box',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '12px',
                    }}
                  >
                    <div>
                      <Icon size={22} weight="bold" color="#0D9488" style={{ marginBottom: '12px' }} />
                      <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 800, color: '#0F172A', marginBottom: '6px' }}>
                        {card.title}
                      </div>
                      <div style={{ fontSize: '13px', color: '#64748B', lineHeight: 1.55 }}>
                        {card.desc}
                      </div>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '13px', fontWeight: 700, color: '#0D9488' }}>
                      <span>{isVi ? 'Xem chi tiết' : 'Learn more'}</span>
                      <ArrowRight size={13} weight="bold" />
                    </div>
                  </div>
                )

                return card.external ? (
                  <a
                    key={card.title}
                    href={card.href}
                    target={card.href.includes('github.com') ? '_blank' : undefined}
                    rel={card.href.includes('github.com') ? 'noopener noreferrer' : undefined}
                    style={{ textDecoration: 'none' }}
                  >
                    {content}
                  </a>
                ) : (
                  <Link key={card.title} href={card.href} style={{ textDecoration: 'none' }}>
                    {content}
                  </Link>
                )
              })}
            </div>
          </section>
        </div>
      </div>

      {/* PRE-FOOTER CTA (Normal document flow — prevents overlap on any viewport height) */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicPreFooterCTA
          variant="centered-dark"
          bgImage={null}
          title={
            isVi
              ? 'Không muốn tự quản trị máy chủ, backup và SSL?'
              : 'Skip server maintenance, SSL, and PostgreSQL backups'
          }
          subtitle={
            isVi
              ? 'Khởi chạy Studio của bạn trong 60 giây trên STUVIN Cloud — miễn phí bắt đầu, 0% phí giao dịch.'
              : 'Launch your studio in 60 seconds on STUVIN Cloud — free to start with 0% platform transaction fees.'
          }
          ctaText={isVi ? 'Dùng STUVIN Cloud miễn phí' : 'Start on STUVIN Cloud Free'}
          ctaHref="/register"
          isHomepage={false}
          minHeight="420px"
          paddingTop="80px"
          paddingBottom="80px"
        />
      </div>

      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media (max-width: 960px) {
              .os-arch-grid, .os-links-grid {
                grid-template-columns: 1fr !important;
              }
            }
          `,
        }}
      />
    </div>
  )
}
