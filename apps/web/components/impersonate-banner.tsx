'use client'

/**
 * ImpersonateBanner — Floating amber banner shown when Platform Admin is impersonating a studio
 */

import { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'

export function ImpersonateBanner() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [active, setActive] = useState(false)
  const [adminEmail, setAdminEmail] = useState('')

  useEffect(() => {
    const cookies = document.cookie.split('; ')
    const hasImpersonate = cookies.some((c) => c.startsWith('x-impersonate-active=true'))
    const emailCookie = cookies.find((c) => c.startsWith('x-impersonate-admin-email='))

    if (hasImpersonate) {
      setActive(true)
      if (emailCookie) {
        setAdminEmail(decodeURIComponent(emailCookie.split('=')[1] ?? ''))
      }
    }
  }, [])

  if (!active) return null

  async function handleEnd() {
    await fetch('/api/impersonate/end', { method: 'POST' })
    window.location.href = '/login'
  }

  return (
    <div className="bg-amber-500 text-black px-4 py-2 text-xs font-semibold flex items-center justify-between z-50 sticky top-0 shadow-md">
      <div className="flex items-center gap-2">
        <span>⚠️</span>
        <span>
          {isVi ? 'Đang xem với tư cách Platform Admin' : 'Viewing as Platform Admin'} {adminEmail ? `(${adminEmail})` : ''}
        </span>
      </div>
      <button
        onClick={handleEnd}
        className="bg-black text-amber-400 hover:bg-neutral-900 px-3 py-1 rounded text-xs font-medium transition-colors"
      >
        {isVi ? 'Kết thúc xem' : 'Exit impersonation'}
      </button>
    </div>
  )
}
