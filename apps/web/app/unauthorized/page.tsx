import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale } from 'next-intl/server'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return {
    title: isVi ? 'Không có quyền truy cập | STUVIN' : 'Access Denied | STUVIN',
  }
}

/**
 * /unauthorized — user authenticated but not a member of this org.
 * Security: rendered when DB membership check fails in dashboard layout.
 */
export default async function UnauthorizedPage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--color-bg)',
        fontFamily: 'var(--font-inter)',
      }}
    >
      <div style={{ textAlign: 'center', maxWidth: '400px', padding: '2rem' }}>
        <div
          style={{
            width: '52px',
            height: '52px',
            borderRadius: '50%',
            backgroundColor: 'var(--color-danger-bg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 20px',
            color: 'var(--color-danger)',
          }}
        >
          <svg width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
          </svg>
        </div>
        <h1
          style={{
            fontFamily: 'var(--font-manrope)',
            fontSize: '20px',
            fontWeight: 700,
            color: 'var(--color-text-primary)',
            margin: '0 0 10px',
          }}
        >
          {isVi ? 'Không có quyền truy cập' : 'Access denied'}
        </h1>
        <p style={{ fontSize: '14px', color: 'var(--color-text-secondary)', margin: '0 0 24px', lineHeight: 1.6 }}>
          {isVi
            ? 'Bạn không phải thành viên của studio này. Liên hệ quản trị viên để được cấp quyền truy cập.'
            : 'You are not a member of this studio. Contact an administrator to request access.'}
        </p>
        <Link
          href="/"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            height: '36px',
            padding: '0 16px',
            backgroundColor: 'var(--color-primary)',
            color: 'white',
            borderRadius: 'var(--radius-button)',
            fontSize: '14px',
            fontWeight: 500,
            textDecoration: 'none',
          }}
        >
          {isVi ? 'Về trang chủ' : 'Back to home'}
        </Link>
      </div>
    </main>
  )
}
