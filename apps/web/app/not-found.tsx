import React from 'react'
import Link from 'next/link'
import { getLocale } from 'next-intl/server'
import { House, Compass } from '@phosphor-icons/react/dist/ssr'

/**
 * apps/web/app/not-found.tsx — 404 Page
 */
export default async function NotFound() {
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#0F172A',
        fontFamily: 'var(--font-inter, sans-serif)',
        color: '#F8FAFC',
        padding: '24px',
      }}
    >
      <div style={{ textAlign: 'center', maxWidth: '480px', width: '100%' }}>
        <div
          style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            backgroundColor: 'rgba(99, 102, 241, 0.15)',
            color: '#818CF8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 20px',
          }}
        >
          <Compass size={36} weight="duotone" />
        </div>

        <div
          style={{
            fontSize: '5rem',
            fontWeight: 900,
            background: 'linear-gradient(135deg, #818CF8, #4F46E5)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            lineHeight: 1,
            marginBottom: '1rem',
            fontFamily: 'var(--font-manrope, sans-serif)',
          }}
        >
          404
        </div>

        <h1
          style={{
            fontSize: '1.5rem',
            fontWeight: 800,
            margin: '0 0 0.75rem',
            color: '#FFFFFF',
            fontFamily: 'var(--font-manrope, sans-serif)',
          }}
        >
          {isVi ? 'Trang Không Tồn Tại' : 'Page Not Found'}
        </h1>

        <p style={{ color: '#94A3B8', margin: '0 0 2rem', fontSize: '14px', lineHeight: 1.6 }}>
          {isVi
            ? 'Đường dẫn bạn đang truy cập không tồn tại, đã bị đổi tên hoặc đã được gỡ bỏ khỏi hệ thống STUVIN.'
            : 'The page you are looking for does not exist, has been renamed, or has been removed from STUVIN.'}
        </p>

        <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <Link
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 24px',
              backgroundColor: '#4F46E5',
              color: '#FFFFFF',
              borderRadius: '8px',
              textDecoration: 'none',
              fontSize: '13.5px',
              fontWeight: 600,
            }}
          >
            <House size={16} />
            <span>{isVi ? 'Về Trang Chủ' : 'Back to Home'}</span>
          </Link>
        </div>
      </div>
    </main>
  )
}
