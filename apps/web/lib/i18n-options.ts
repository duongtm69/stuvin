export interface OptionItem {
  value: string
  label: string
}

const RECOMMENDED_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Jakarta',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Hong_Kong',
  'Asia/Kuala_Lumpur',
  'Asia/Manila',
  'Asia/Taipei',
  'Australia/Sydney',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'UTC',
]

const RECOMMENDED_CURRENCIES = [
  'VND',
  'USD',
  'EUR',
  'GBP',
  'SGD',
  'THB',
  'JPY',
  'KRW',
  'AUD',
  'CAD',
  'MYR',
  'PHP',
  'IDR',
  'CNY',
  'CHF',
  'INR',
]

export function getTimezoneOptions(_locale: string = 'vi'): {
  recommended: OptionItem[]
  all: OptionItem[]
} {
  let allTimezones: string[] = []
  try {
    if (typeof Intl !== 'undefined' && 'supportedValuesOf' in Intl) {
      allTimezones = (Intl as unknown as { supportedValuesOf: (key: string) => string[] }).supportedValuesOf('timeZone')
    }
  } catch {
    allTimezones = RECOMMENDED_TIMEZONES
  }

  if (allTimezones.length === 0) {
    allTimezones = RECOMMENDED_TIMEZONES
  }

  const formatTz = (tz: string) => {
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        timeZoneName: 'shortOffset',
      })
      const parts = formatter.formatToParts(new Date())
      const offsetPart = parts.find((p) => p.type === 'timeZoneName')
      const offset = offsetPart ? offsetPart.value : ''
      return `${tz.replace(/_/g, ' ')} (${offset})`
    } catch {
      return tz.replace(/_/g, ' ')
    }
  }

  const recommended: OptionItem[] = RECOMMENDED_TIMEZONES.map((tz) => ({
    value: tz,
    label: formatTz(tz),
  }))

  const all: OptionItem[] = allTimezones
    .slice()
    .sort((a, b) => a.localeCompare(b))
    .map((tz) => ({
      value: tz,
      label: formatTz(tz),
    }))

  return { recommended, all }
}

export function getCurrencyOptions(locale: string = 'vi'): {
  recommended: OptionItem[]
  all: OptionItem[]
} {
  let allCurrencies: string[] = []
  try {
    if (typeof Intl !== 'undefined' && 'supportedValuesOf' in Intl) {
      allCurrencies = (Intl as unknown as { supportedValuesOf: (key: string) => string[] }).supportedValuesOf('currency')
    }
  } catch {
    allCurrencies = RECOMMENDED_CURRENCIES
  }

  if (allCurrencies.length === 0) {
    allCurrencies = RECOMMENDED_CURRENCIES
  }

  const displayLocale = locale === 'vi' ? 'vi-VN' : 'en-US'
  let displayNames: Intl.DisplayNames | null = null
  try {
    displayNames = new Intl.DisplayNames([displayLocale], { type: 'currency' })
  } catch {}

  const formatCurrency = (code: string) => {
    try {
      const name = displayNames?.of(code) || code
      return `${code} — ${name}`
    } catch {
      return code
    }
  }

  const recommended: OptionItem[] = RECOMMENDED_CURRENCIES.map((code) => ({
    value: code,
    label: formatCurrency(code),
  }))

  const all: OptionItem[] = allCurrencies
    .slice()
    .sort((a, b) => a.localeCompare(b))
    .map((code) => ({
      value: code,
      label: formatCurrency(code),
    }))

  return { recommended, all }
}
