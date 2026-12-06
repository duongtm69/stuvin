'use client'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import { Warning, ArrowLeft } from '@phosphor-icons/react'

export default function PlatformGatePage() {
  const featureName = 'Next-Gen STUVIN Platform Capability'
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <div
      style={{
        maxWidth: '600px',
        margin: '60px auto',
        padding: '32px',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-card)',
        textAlign: 'center',
        boxShadow: 'var(--shadow-dropdown)',
      }}
    >
      <div
        style={{
          width: '56px',
          height: '56px',
          borderRadius: '50%',
          backgroundColor: 'var(--brand-surface)',
          color: 'var(--brand-text)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: '16px',
        }}
      >
        <Warning size={32} weight="bold" />
      </div>

      <h1
        style={{
          fontFamily: 'var(--font-manrope)',
          fontSize: '20px',
          fontWeight: 800,
          color: 'var(--color-text-primary)',
          margin: '0 0 8px',
        }}
      >
        {isEn ? 'Feature Flagged & Plan Entitlement Gated' : 'Tính năng giới hạn theo Gói dịch vụ'}
      </h1>

      <p
        style={{
          fontFamily: 'var(--font-inter)',
          fontSize: '14px',
          color: 'var(--color-text-secondary)',
          lineHeight: 1.5,
          marginBottom: '24px',
        }}
      >
        {isEn
          ? `The capability "${featureName}" is part of STUVIN Phase 2.0 Product Platform Architecture. Business execution for this feature is controlled by tenant feature flags and plan tier entitlements.`
          : `Tính năng "${featureName}" thuộc kiến trúc Nền tảng Nâng cao STUVIN. Tính năng này được quản lý theo phân quyền và gói dịch vụ thuê bao của Studio.`}
      </p>

      <Link
        href="/dashboard"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          padding: '10px 18px',
          backgroundColor: 'var(--color-primary)',
          color: '#FFFFFF',
          borderRadius: '8px',
          fontSize: '14px',
          fontWeight: 600,
          textDecoration: 'none',
        }}
      >
        <ArrowLeft size={16} weight="bold" />
        {isEn ? 'Return to Dashboard' : 'Quay lại Tổng quan'}
      </Link>
    </div>
  )
}
