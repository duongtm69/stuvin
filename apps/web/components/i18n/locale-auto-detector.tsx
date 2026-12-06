'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { detectLocaleFromTimezone, type Locale } from '@/lib/locale-detect'

/**
 * LocaleAutoDetector
 *
 * Client-side safety net that runs once on initial visitor load:
 * - If user already has 'stuvin_locale' cookie, their preference is 100% respected (no-op).
 * - If user does not have 'stuvin_locale' cookie, checks browser timezone:
 *   - Vietnam timezone (Asia/Ho_Chi_Minh, Asia/Saigon) -> 'vi'
 *   - International timezone (outside Vietnam) -> 'en'
 * - Persists 'stuvin_locale' for 1 year and refreshes if currently active locale differs.
 */
export function LocaleAutoDetector() {
  const currentLocale = useLocale()
  const router = useRouter()

  useEffect(() => {
    try {
      const hasCookie = document.cookie
        .split(';')
        .some((item) => item.trim().startsWith('stuvin_locale='))

      if (hasCookie) {
        return
      }

      // Check timezone
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
      const detectedByTz = detectLocaleFromTimezone(tz)
      const targetLocale: Locale = detectedByTz || 'vi'

      // Set cookie for 1 year
      document.cookie = `stuvin_locale=${targetLocale}; path=/; max-age=31536000; SameSite=Lax`
      try {
        localStorage.setItem('stuvin_locale', targetLocale)
      } catch {}

      if (currentLocale !== targetLocale) {
        router.refresh()
      }
    } catch {
      // Ignore in non-standard browser environments
    }
  }, [currentLocale, router])

  return null
}
