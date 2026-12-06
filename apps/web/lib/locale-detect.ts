/**
 * apps/web/lib/locale-detect.ts
 *
 * Automatic visitor locale detection engine:
 * - Vietnam visitors (GeoIP / Country = VN, Timezone = Asia/Ho_Chi_Minh, or Vietnamese Accept-Language) -> 'vi'
 * - International visitors (GeoIP / Country != VN, Timezone outside Vietnam, or non-Vietnamese Accept-Language) -> 'en'
 * - User manual selection via 'stuvin_locale' cookie is always prioritized over auto-detection.
 */

export type Locale = 'vi' | 'en'

export const DEFAULT_LOCALE: Locale = 'vi'
export const SUPPORTED_LOCALES: readonly Locale[] = ['vi', 'en'] as const

/**
 * Detect locale from ISO 3166-1 alpha-2 country code
 * e.g. 'VN' -> 'vi', 'US' / 'SG' / 'GB' / 'JP' -> 'en'
 */
export function detectLocaleFromCountry(country?: string | null): Locale | null {
  if (!country) return null
  const code = country.trim().toUpperCase()

  // Ignore pseudo-countries / unknown
  if (code.length !== 2 || code === 'XX' || code === 'T1') {
    return null
  }

  return code === 'VN' ? 'vi' : 'en'
}

/**
 * Detect locale from IANA Timezone string
 * e.g. 'Asia/Ho_Chi_Minh' or 'Asia/Saigon' -> 'vi'
 * Valid timezone outside Vietnam -> 'en'
 */
export function detectLocaleFromTimezone(timezone?: string | null): Locale | null {
  if (!timezone) return null
  const tz = timezone.trim().toLowerCase()

  if (tz === 'asia/ho_chi_minh' || tz === 'asia/saigon' || tz === 'indochina time' || tz === 'ict') {
    return 'vi'
  }

  // If a non-empty timezone was provided that isn't Vietnam
  if (tz.includes('/') || tz.length > 2) {
    return 'en'
  }

  return null
}

/**
 * Parse Accept-Language header to determine preference.
 * e.g. "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7" -> 'vi'
 * e.g. "en-US,en;q=0.9,vi;q=0.5" -> 'en'
 * e.g. "fr-FR,fr;q=0.9,en;q=0.8" -> 'en' (international visitor default)
 */
export function detectLocaleFromAcceptLanguage(acceptLanguage?: string | null): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE

  const items = acceptLanguage
    .split(',')
    .map((part) => {
      const [lang, qPart] = part.trim().split(';')
      let quality = 1.0
      if (qPart) {
        const match = qPart.match(/q=([0-9.]+)/i)
        if (match && match[1]) {
          const parsed = parseFloat(match[1])
          if (!isNaN(parsed)) quality = parsed
        }
      }
      return {
        tag: (lang || '').toLowerCase().trim(),
        quality,
      }
    })
    .filter((item) => item.tag.length > 0)
    .sort((a, b) => b.quality - a.quality)

  if (items.length === 0) return DEFAULT_LOCALE

  // Find priority of Vietnamese ('vi', 'vi-vn') vs other languages
  let viQuality = -1
  let otherQuality = -1

  for (const item of items) {
    const isVi = item.tag === 'vi' || item.tag.startsWith('vi-')
    if (isVi && viQuality === -1) {
      viQuality = item.quality
    } else if (!isVi && otherQuality === -1) {
      otherQuality = item.quality
    }
  }

  if (viQuality > -1) {
    // If Vietnamese is present with higher or equal priority than other languages
    if (otherQuality === -1 || viQuality >= otherQuality) {
      return 'vi'
    }
    // If other languages are strictly higher priority (e.g. en;q=1.0, vi;q=0.5)
    return 'en'
  }

  // If no Vietnamese in Accept-Language, international visitor -> 'en'
  return 'en'
}

/**
 * Header interface that supports both Web API Headers and plain object/record
 */
export interface HeaderGetter {
  get(name: string): string | null | undefined
}

/**
 * Composite header detector:
 * 1. Cloudflare: cf-ipcountry
 * 2. Vercel: x-vercel-ip-country, x-vercel-ip-timezone
 * 3. AWS CloudFront: cloudfront-viewer-country
 * 4. Generic: x-country-code, geo-country
 * 5. Accept-Language header
 * 6. Fallback: DEFAULT_LOCALE ('vi')
 */
export function detectLocaleFromHeaders(headers: HeaderGetter): Locale {
  // 1. Edge Geolocation Country Headers
  const countryHeader =
    headers.get('cf-ipcountry') ||
    headers.get('x-vercel-ip-country') ||
    headers.get('cloudfront-viewer-country') ||
    headers.get('x-country-code') ||
    headers.get('geo-country')

  const countryLocale = detectLocaleFromCountry(countryHeader)
  if (countryLocale) {
    return countryLocale
  }

  // 2. Edge Timezone Header (Vercel)
  const tzHeader = headers.get('x-vercel-ip-timezone') || headers.get('x-timezone')
  const tzLocale = detectLocaleFromTimezone(tzHeader)
  if (tzLocale) {
    return tzLocale
  }

  // 3. Browser Accept-Language
  const acceptLang = headers.get('accept-language')
  if (acceptLang && acceptLang.trim().length > 0) {
    return detectLocaleFromAcceptLanguage(acceptLang)
  }

  // 4. Default fallback
  return DEFAULT_LOCALE
}

/**
 * Appends or updates a cookie in an existing Cookie header string
 */
export function appendOrUpdateCookie(
  existingCookieHeader: string | null | undefined,
  name: string,
  value: string
): string {
  if (!existingCookieHeader || !existingCookieHeader.trim()) {
    return `${name}=${value}`
  }

  const cookies = existingCookieHeader
    .split(';')
    .map((c) => c.trim())
    .filter(Boolean)

  let found = false
  const updated = cookies.map((c) => {
    if (c.startsWith(`${name}=`)) {
      found = true
      return `${name}=${value}`
    }
    return c
  })

  if (!found) {
    updated.push(`${name}=${value}`)
  }

  return updated.join('; ')
}
