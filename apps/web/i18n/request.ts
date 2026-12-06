import { getRequestConfig } from 'next-intl/server'
import { cookies, headers } from 'next/headers'
import { detectLocaleFromHeaders, type Locale } from '@/lib/locale-detect'

export default getRequestConfig(async () => {
  const cookieStore = await cookies()
  const rawLocale = cookieStore.get('stuvin_locale')?.value

  let locale: Locale
  if (rawLocale === 'en' || rawLocale === 'vi') {
    locale = rawLocale
  } else {
    const reqHeaders = await headers()
    locale = detectLocaleFromHeaders(reqHeaders)
  }

  return {
    locale,
    // Bust dictionary cache on edit
    messages: (await import(`../dictionaries/${locale}.json?v=2`)).default,
  }
})
