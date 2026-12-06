/**
 * Canonical money display for STUVIN. Currency and UI locale are independent.
 * Missing or invalid amounts remain unknown; explicit zero remains zero.
 * Decimal strings are rounded in minor units before Intl supplies locale affixes.
 */
export function formatAppointmentMoney(
  amount: number | string | null | undefined,
  currency: string,
  uiLocale: string = 'vi',
): string {
  if (!currency) throw new Error('formatMoney requires an explicit currency code (e.g., "VND", "USD").')
  if (amount == null || (typeof amount === 'number' && !Number.isFinite(amount))) return '—'
  const raw = typeof amount === 'number' && Object.is(amount, -0) ? '-0' : String(amount).trim()
  if (!raw || raw.length > 1000) return '—'
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(raw)
  if (!match) return '—'
  const exponent = Number(match[5] ?? 0)
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1000) return '—'
  const whole = match[2] ?? '0', fraction = match[3] ?? match[4] ?? ''
  const negative = match[1] === '-'
  const locale = uiLocale === 'en' || uiLocale === 'en-US' ? 'en-US' : 'vi-VN'
  try {
    const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency })
    const precision = formatter.resolvedOptions().maximumFractionDigits
    if (precision === undefined || precision < 0 || precision > 20) return '—'
    const digits = whole + fraction, cutoff = whole.length + exponent + precision
    if (cutoff > 1000) return '—'
    let scaled = cutoff <= 0 ? BigInt(0) : BigInt(digits.slice(0, cutoff).padEnd(cutoff, '0'))
    const next = cutoff < 0 ? '0' : digits[cutoff] ?? '0'
    if (next >= '5') scaled += BigInt(1)
    const divisor = BigInt(10) ** BigInt(precision), integer = scaled / divisor
    const fractional = (scaled % divisor).toString().padStart(precision, '0')
    const signedInteger = negative ? -integer : integer
    // Negative fractions need a signed-zero skeleton when their integer part is zero.
    const skeleton = negative && integer === BigInt(0) ? -0 : signedInteger
    return formatter.formatToParts(skeleton).map(part => part.type === 'fraction' ? fractional : part.value).join('')
  } catch {
    return '—'
  }
}
