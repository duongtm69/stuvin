'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  ArrowRight,
  BookOpen,
  Check,
  Code,
  Copy,
  Database,
  GitBranch,
  ShieldCheck,
  TerminalWindow,
} from '@phosphor-icons/react'
import { getDocsLink, getOpenSourceConfig } from '@/lib/open-source'
import { GitHubStarPill } from './github-star-pill'

export function PublicOpenSourceSection() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const config = getOpenSourceConfig()
  const docsDockerHref = getDocsLink('/self-hosting/docker')
  const [copied, setCopied] = useState(false)

  const quickstartCmd = `git clone ${config.repoUrl}.git\ncd ${config.repoName}\ncp .env.example .env\ndocker compose up -d`

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(quickstartCmd)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  }

  const pillars = isVi
    ? [
        {
          icon: ShieldCheck,
          title: 'Giấy phép AGPL-3.0 minh bạch',
          desc: 'Tự do kiểm tra mã nguồn, tự vận hành cho 1 Studio với 100% tính năng quản trị — không lo khóa dữ liệu (zero vendor lock-in).',
        },
        {
          icon: Database,
          title: 'PostgreSQL 16 + FORCE RLS',
          desc: 'Cô lập dữ liệu tầng cơ sở dữ liệu với hơn 190 bảng tenant-scoped, sổ cái tài chính bất biến và hàng đợi Outbox an toàn.',
        },
        {
          icon: Code,
          title: 'Kiến trúc DDD · 39 Workspaces',
          desc: 'TypeScript Strict, Next.js 16, BullMQ Worker và ứng dụng di động Expo React Native sẵn sàng mở rộng.',
        },
      ]
    : [
        {
          icon: ShieldCheck,
          title: 'Transparent AGPL-3.0 License',
          desc: 'Inspect every line of code and self-host 1 Studio with 100% of Studio features unlocked — true data ownership with zero vendor lock-in.',
        },
        {
          icon: Database,
          title: 'PostgreSQL 16 + FORCE RLS',
          desc: 'Database-level tenant isolation across 190+ tables, immutable financial ledgers, and transactional outbox workers.',
        },
        {
          icon: Code,
          title: 'DDD Monorepo · 39 Workspaces',
          desc: 'Strict TypeScript, Next.js 16, BullMQ background workers, and Expo React Native mobile architecture built for scale.',
        },
      ]

  return (
    <section
      aria-labelledby="stuvin-open-source-heading"
      style={{
        backgroundColor: '#0F172A',
        padding: '96px 24px',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Subtle Ambient Glow */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: '-120px',
          right: '10%',
          width: '540px',
          height: '360px',
          background:
            'radial-gradient(circle, rgba(45, 212, 191, 0.12) 0%, rgba(79, 70, 229, 0.14) 45%, transparent 72%)',
          filter: 'blur(48px)',
          pointerEvents: 'none',
        }}
      />

      <div style={{ maxWidth: '1240px', margin: '0 auto', position: 'relative', zIndex: 2 }}>
        <div
          className="open-source-home-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: '1.15fr 1fr',
            gap: '48px',
            alignItems: 'center',
          }}
        >
          {/* Left Column: Open Source Story & CTAs */}
          <div>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 14px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(45, 212, 191, 0.12)',
                border: '1px solid rgba(45, 212, 191, 0.3)',
                color: '#2DD4BF',
                fontSize: '12px',
                fontWeight: 700,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                marginBottom: '20px',
                fontFamily: 'var(--font-inter)',
              }}
            >
              <GitBranch size={14} weight="bold" />
              <span>{isVi ? 'Mã nguồn mở · Open Core AGPL-3.0' : 'Open Source · AGPL-3.0 Open Core'}</span>
            </div>

            <h2
              id="stuvin-open-source-heading"
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(30px, 4vw, 44px)',
                fontWeight: 800,
                color: '#FFFFFF',
                lineHeight: 1.18,
                letterSpacing: '-0.03em',
                margin: '0 0 18px 0',
              }}
            >
              {isVi ? (
                <>
                  Chạy trên <span style={{ color: '#2DD4BF' }}>STUVIN Cloud</span> hoặc tự vận hành trên hạ tầng của bạn
                </>
              ) : (
                <>
                  Run on <span style={{ color: '#2DD4BF' }}>STUVIN Cloud</span> or self-host on your own infrastructure
                </>
              )}
            </h2>

            <p
              style={{
                fontFamily: 'var(--font-inter)',
                fontSize: '16px',
                color: 'rgba(248, 250, 252, 0.76)',
                lineHeight: 1.65,
                margin: '0 0 28px 0',
                maxWidth: '580px',
              }}
            >
              {isVi
                ? 'STUVIN công khai mã nguồn lõi trên GitHub với STUVIN Community Edition. Bạn luôn làm chủ 100% dữ liệu học viên & tài chính của studio — triển khai tự host trong 1 lệnh Docker, hoặc để STUVIN Cloud vận hành toàn bộ hạ tầng, bảo mật SSL và sao lưu tự động.'
                : 'STUVIN publishes its core Studio OS openly on GitHub as STUVIN Community Edition. Keep full ownership of your member and financial data — self-host in one Docker command, or let STUVIN Cloud handle hosting, On-Demand TLS, and daily PITR backups.'}
            </p>

            {/* 3 Pillars */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '32px' }}>
              {pillars.map((item) => {
                const Icon = item.icon
                return (
                  <div key={item.title} style={{ display: 'flex', alignItems: 'flex-start', gap: '14px' }}>
                    <div
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(45, 212, 191, 0.12)',
                        border: '1px solid rgba(45, 212, 191, 0.25)',
                        color: '#2DD4BF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        marginTop: '2px',
                      }}
                    >
                      <Icon size={18} weight="bold" />
                    </div>
                    <div>
                      <div
                        style={{
                          fontFamily: 'var(--font-manrope)',
                          fontSize: '15px',
                          fontWeight: 700,
                          color: '#FFFFFF',
                          marginBottom: '3px',
                        }}
                      >
                        {item.title}
                      </div>
                      <div
                        style={{
                          fontFamily: 'var(--font-inter)',
                          fontSize: '13.5px',
                          color: 'rgba(203, 213, 225, 0.78)',
                          lineHeight: 1.55,
                        }}
                      >
                        {item.desc}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* CTAs */}
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <Link
                href="/open-source"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  backgroundColor: '#2DD4BF',
                  color: '#071813',
                  fontSize: '14px',
                  fontWeight: 800,
                  padding: '11px 22px',
                  borderRadius: '9999px',
                  textDecoration: 'none',
                  fontFamily: 'var(--font-inter)',
                  boxShadow: '0 8px 24px rgba(45, 212, 191, 0.3)',
                }}
              >
                <span>{isVi ? 'Khám phá Open Source' : 'Explore Open Source'}</span>
                <ArrowRight size={15} weight="bold" />
              </Link>

              <GitHubStarPill variant="dark" label={isVi ? 'Xem trên GitHub' : 'View on GitHub'} />

              <a
                href={docsDockerHref}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  color: 'rgba(248, 250, 252, 0.85)',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  padding: '10px 14px',
                  textDecoration: 'none',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <BookOpen size={16} weight="bold" color="#2DD4BF" />
                <span>{isVi ? 'Tài liệu Self-Host' : 'Self-Host Docs'}</span>
              </a>
            </div>
          </div>

          {/* Right Column: 1-Command Docker Quickstart Terminal Card */}
          <div
            style={{
              backgroundColor: '#020617',
              borderRadius: '22px',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              boxShadow: '0 28px 60px -16px rgba(0, 0, 0, 0.65)',
              overflow: 'hidden',
            }}
          >
            {/* Terminal Top Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 18px',
                backgroundColor: '#1E1B4B',
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#FF5F56' }} />
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#FFBD2E' }} />
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#27C93F' }} />
                <span
                  style={{
                    marginLeft: '8px',
                    fontSize: '12px',
                    fontFamily: 'var(--font-geist-mono), monospace',
                    color: 'rgba(255, 255, 255, 0.72)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <TerminalWindow size={14} weight="bold" color="#2DD4BF" />
                  STUVIN Community · Docker Quickstart
                </span>
              </div>

              <button
                type="button"
                onClick={handleCopy}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  backgroundColor: copied ? 'rgba(45, 212, 191, 0.2)' : 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  borderRadius: '8px',
                  padding: '4px 10px',
                  color: copied ? '#2DD4BF' : '#E2E8F0',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                {copied ? <Check size={13} weight="bold" /> : <Copy size={13} weight="bold" />}
                <span>{copied ? (isVi ? 'Đã sao chép' : 'Copied') : isVi ? 'Sao chép' : 'Copy'}</span>
              </button>
            </div>

            {/* Code Body */}
            <div style={{ padding: '24px 22px' }}>
              <pre
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: '13.5px',
                  lineHeight: 1.85,
                  color: '#E2E8F0',
                  overflowX: 'auto',
                }}
              >
                <code>
                  <span style={{ color: '#64748B' }}># 1. Clone STUVIN Community (AGPL-3.0)</span>
                  {'\n'}
                  <span style={{ color: '#2DD4BF' }}>$</span> git clone {config.repoUrl}.git
                  {'\n'}
                  <span style={{ color: '#2DD4BF' }}>$</span> cd {config.repoName}
                  {'\n\n'}
                  <span style={{ color: '#64748B' }}># 2. Configure env & launch full stack</span>
                  {'\n'}
                  <span style={{ color: '#2DD4BF' }}>$</span> cp .env.example .env
                  {'\n'}
                  <span style={{ color: '#2DD4BF' }}>$</span> docker compose up -d
                  {'\n\n'}
                  <span style={{ color: '#5EEAD4' }}>
                    ✓ PostgreSQL 16 (FORCE RLS) + Redis 7 + Web + Worker ready on :4000
                  </span>
                </code>
              </pre>

              {/* Edition Meta Footer inside Terminal Card */}
              <div
                style={{
                  marginTop: '22px',
                  paddingTop: '16px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                  fontSize: '12px',
                  color: '#94A3B8',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <span>
                  {isVi
                    ? '1 Studio · 100% tính năng Studio · Powered by STUVIN'
                    : '1 Studio · 100% Studio features · Powered by STUVIN'}
                </span>
                <Link
                  href="/open-source/licensing"
                  style={{
                    color: '#2DD4BF',
                    textDecoration: 'none',
                    fontWeight: 600,
                  }}
                >
                  {isVi ? 'Xem giấy phép AGPL-3.0 →' : 'AGPL-3.0 Licensing →'}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media (max-width: 960px) {
              .open-source-home-grid {
                grid-template-columns: 1fr !important;
                gap: 32px !important;
              }
            }
          `,
        }}
      />
    </section>
  )
}
