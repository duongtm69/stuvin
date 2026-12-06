'use client'

import React, { useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { WarningCircle, ArrowsClockwise, House } from '@phosphor-icons/react'

export default function RootErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'

  useEffect(() => {
    // Log error to monitoring/console
    console.error('[RootErrorBoundary] Unhandled error captured:', error)
  }, [error])

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#0F172A',
        color: '#F8FAFC',
        fontFamily: 'var(--font-inter, sans-serif)',
        padding: '24px',
      }}
    >
      <div
        style={{
          maxWidth: '520px',
          width: '100%',
          backgroundColor: '#1E293B',
          borderRadius: '16px',
          border: '1px solid #334155',
          padding: '40px 32px',
          textAlign: 'center',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
        }}
      >
        <div
          style={{
            width: '56px',
            height: '56px',
            borderRadius: '50%',
            backgroundColor: 'rgba(239, 68, 68, 0.15)',
            color: '#EF4444',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 20px',
          }}
        >
          <WarningCircle size={32} weight="bold" />
        </div>

        <h1
          style={{
            fontSize: '22px',
            fontWeight: 800,
            color: '#FFFFFF',
            margin: '0 0 10px',
            fontFamily: 'var(--font-manrope, sans-serif)',
          }}
        >
          {isVi ? 'Đã Có Lỗi Xảy Ra' : 'Something Went Wrong'}
        </h1>

        <p
          style={{
            fontSize: '14px',
            color: '#94A3B8',
            lineHeight: 1.6,
            margin: '0 0 24px',
          }}
        >
          {isVi
            ? 'Hệ thống gặp sự cố không mong muốn khi xử lý yêu cầu của bạn. Đội ngũ kỹ thuật đã được thông báo để khắc phục.'
            : 'An unexpected error occurred while processing your request. Our engineering team has been notified to resolve it.'}
        </p>

        {error?.digest && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: '6px',
              backgroundColor: '#0F172A',
              color: '#64748B',
              fontSize: '11.5px',
              fontFamily: 'monospace',
              marginBottom: '24px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {isVi ? 'Mã lỗi (Digest):' : 'Error ID (Digest):'} {error.digest}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <button
            onClick={() => reset()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 20px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: '#4F46E5',
              color: '#FFFFFF',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <ArrowsClockwise size={16} weight="bold" />
            <span>{isVi ? 'Thử lại ngay' : 'Try again'}</span>
          </button>

          <Link
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 20px',
              borderRadius: '8px',
              border: '1px solid #475569',
              backgroundColor: '#1E293B',
              color: '#F8FAFC',
              fontSize: '13.5px',
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            <House size={16} />
            <span>{isVi ? 'Về trang chủ' : 'Back to home'}</span>
          </Link>
        </div>
      </div>
    </div>
  )
}
