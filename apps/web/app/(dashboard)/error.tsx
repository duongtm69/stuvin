'use client'

import React, { useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { WarningCircle, ArrowsClockwise, SquaresFour } from '@phosphor-icons/react'

export default function DashboardErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'

  useEffect(() => {
    console.error('[DashboardErrorBoundary] Dashboard component error:', error)
  }, [error])

  return (
    <div
      style={{
        padding: '60px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '60vh',
        fontFamily: 'var(--font-inter, sans-serif)',
      }}
    >
      <div
        style={{
          maxWidth: '480px',
          width: '100%',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '16px',
          border: '1px solid var(--border-default)',
          padding: '36px 28px',
          textAlign: 'center',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            backgroundColor: 'var(--state-danger-bg)',
            color: 'var(--state-danger-text)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 16px',
          }}
        >
          <WarningCircle size={28} weight="bold" />
        </div>

        <h2
          style={{
            fontSize: '18px',
            fontWeight: 800,
            color: 'var(--text-primary)',
            margin: '0 0 8px',
            fontFamily: 'var(--font-manrope, sans-serif)',
          }}
        >
          {isVi ? 'Không Thể Tải Phân Hệ Này' : 'Unable to Load This Section'}
        </h2>

        <p
          style={{
            fontSize: '13.5px',
            color: 'var(--text-muted)',
            lineHeight: 1.5,
            margin: '0 0 20px',
          }}
        >
          {isVi
            ? 'Đã có lỗi phát sinh khi tải dữ liệu trang quản trị. Vui lòng tải lại trang hoặc quay về Bảng điều khiển chính.'
            : 'An error occurred while loading dashboard data. Please reload the page or return to the main Dashboard.'}
        </p>

        {error?.digest && (
          <div
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              backgroundColor: 'var(--bg-surface-muted)',
              color: 'var(--text-muted)',
              fontSize: '11px',
              fontFamily: 'monospace',
              marginBottom: '20px',
            }}
          >
            {isVi ? 'Mã lỗi' : 'Error code'}: {error.digest}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'center', gap: '10px' }}>
          <button
            onClick={() => reset()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--brand-primary)',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <ArrowsClockwise size={15} weight="bold" />
            <span>{isVi ? 'Tải lại' : 'Reload'}</span>
          </button>

          <Link
            href="/dashboard"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 16px',
              borderRadius: '8px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '13px',
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            <SquaresFour size={15} />
            <span>{isVi ? 'Về Dashboard' : 'Back to Dashboard'}</span>
          </Link>
        </div>
      </div>
    </div>
  )
}
