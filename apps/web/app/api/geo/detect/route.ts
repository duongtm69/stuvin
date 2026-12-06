import { type NextRequest } from 'next/server'

const COUNTRY_TO_CURRENCY: Record<string, string> = {
  VN: 'VND',
  US: 'USD',
  GB: 'GBP',
  FR: 'EUR',
  DE: 'EUR',
  IT: 'EUR',
  ES: 'EUR',
  NL: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  PT: 'EUR',
  IE: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
  SG: 'SGD',
  TH: 'THB',
  JP: 'JPY',
  KR: 'KRW',
  AU: 'AUD',
  CA: 'CAD',
  MY: 'MYR',
  PH: 'PHP',
  ID: 'IDR',
  CN: 'CNY',
  HK: 'HKD',
  TW: 'TWD',
  NZ: 'NZD',
  CH: 'CHF',
  IN: 'INR',
  BR: 'BRL',
  MX: 'MXN',
  AE: 'AED',
  SA: 'SAR',
  ZA: 'ZAR',
  RU: 'RUB',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  PL: 'PLN',
  TR: 'TRY',
}

const COUNTRY_TO_TIMEZONE: Record<string, string> = {
  VN: 'Asia/Ho_Chi_Minh',
  TH: 'Asia/Bangkok',
  SG: 'Asia/Singapore',
  JP: 'Asia/Tokyo',
  KR: 'Asia/Seoul',
  MY: 'Asia/Kuala_Lumpur',
  PH: 'Asia/Manila',
  ID: 'Asia/Jakarta',
  HK: 'Asia/Hong_Kong',
  TW: 'Asia/Taipei',
  GB: 'Europe/London',
  FR: 'Europe/Paris',
  DE: 'Europe/Berlin',
  IT: 'Europe/Rome',
  ES: 'Europe/Madrid',
  NL: 'Europe/Amsterdam',
  AU: 'Australia/Sydney',
  NZ: 'Pacific/Auckland',
  IN: 'Asia/Kolkata',
  AE: 'Asia/Dubai',
}

function isPrivateIp(ip: string): boolean {
  if (!ip || ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('fc00:') || ip.startsWith('fe80:')) return true
  if (ip.startsWith('172.')) {
    const secondOctet = parseInt(ip.split('.')[1] || '0', 10)
    if (secondOctet >= 16 && secondOctet <= 31) return true
  }
  return false
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    // 1. Check edge deployment headers (Vercel / Cloudflare)
    const vercelCountry = req.headers.get('x-vercel-ip-country')?.toUpperCase()
    const cfCountry = req.headers.get('cf-ipcountry')?.toUpperCase()
    const vercelTz = req.headers.get('x-vercel-ip-timezone')
    const countryFromHeader = vercelCountry || cfCountry

    if (countryFromHeader && countryFromHeader !== 'XX') {
      const currency = COUNTRY_TO_CURRENCY[countryFromHeader] || 'USD'
      let timezone = vercelTz || COUNTRY_TO_TIMEZONE[countryFromHeader] || 'UTC'
      if (countryFromHeader === 'VN') {
        timezone = 'Asia/Ho_Chi_Minh'
      }

      return Response.json(
        {
          country: countryFromHeader,
          currency,
          timezone,
          source: 'headers',
        },
        {
          headers: {
            'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200',
          },
        }
      )
    }

    // 2. Extract client IP
    const forwardedFor = req.headers.get('x-forwarded-for')
    const realIp = req.headers.get('x-real-ip')
    const firstForwarded = forwardedFor ? forwardedFor.split(',')[0]?.trim() : null
    const rawIp = firstForwarded || realIp || ''
    const clientIp = rawIp.replace(/^::ffff:/, '')

    // 3. Query GeoIP service (ipwho.is)
    const apiUrl = !clientIp || isPrivateIp(clientIp)
      ? 'https://ipwho.is/'
      : `https://ipwho.is/${encodeURIComponent(clientIp)}`

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 2500)

    const geoRes = await fetch(apiUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    }).catch(() => null)

    clearTimeout(timeoutId)

    if (geoRes && geoRes.ok) {
      const geoData = await geoRes.json()
      if (geoData?.success !== false && geoData?.country_code) {
        const country = (geoData.country_code as string).toUpperCase()
        let timezone = geoData?.timezone?.id || COUNTRY_TO_TIMEZONE[country] || 'Asia/Ho_Chi_Minh'
        if (country === 'VN') {
          timezone = 'Asia/Ho_Chi_Minh'
        }
        const currency = COUNTRY_TO_CURRENCY[country] || 'USD'

        return Response.json(
          {
            country,
            currency,
            timezone,
            ip: geoData.ip,
            source: 'geoip',
          },
          {
            headers: {
              'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200',
            },
          }
        )
      }
    }

    // Fallback: Default to Vietnam settings
    return Response.json({
      country: 'VN',
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      source: 'fallback',
    })
  } catch {
    return Response.json({
      country: 'VN',
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      source: 'error_fallback',
    })
  }
}
