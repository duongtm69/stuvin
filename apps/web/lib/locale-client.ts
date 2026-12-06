'use client'

export type AppLocale = 'vi' | 'en'

/**
 * Persists the user's selected locale in cookie + localStorage and reloads
 * so both Server Components (next-intl) and Client Components render in sync.
 */
export function switchLocale(newLocale: AppLocale, options?: { reload?: boolean }): void {
  if (typeof document !== 'undefined') {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : ''
    const appDomain = (process.env.NEXT_PUBLIC_APP_DOMAIN || 'stuvin.com').trim().toLowerCase()
    const isRootAppDomain =
      appDomain !== 'localhost' &&
      (hostname === appDomain || hostname.endsWith(`.${appDomain}`))
    const domainPart = isRootAppDomain
      ? `; domain=.${appDomain}`
      : hostname === 'stuvin.com' || hostname.endsWith('.stuvin.com')
        ? '; domain=.stuvin.com'
        : ''
    document.cookie = `stuvin_locale=${newLocale}; path=/; max-age=31536000; SameSite=Lax${domainPart}`
    document.documentElement.lang = newLocale
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('stuvin_locale', newLocale)
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  if (options?.reload !== false && typeof window !== 'undefined') {
    const url = new URL(window.location.href)
    if (url.searchParams.has('lang')) {
      url.searchParams.delete('lang')
      window.location.replace(url.toString())
      return
    }
    window.location.reload()
  }
}
