/**
 * Canonical Contact Normalization Authority for STUVIN Customers / CRM.
 * 
 * Rules:
 * 1. Email: Trimmed, canonical lowercase. Null if empty.
 * 2. Phone: Deterministic parsing only (no heuristic guessing).
 *    - E.164: Stripped of whitespace/punctuation. Validated against ^\+[1-9]\d{7,14}$
 *    - VN Local: For Vietnam (country 'VN' or default), 0[0-9]{9} is normalized to +84[0-9]{9}.
 *    - Ambiguous or non-matching inputs return null to avoid corrupting identity indexes.
 */

export function normalizeEmail(email?: string | null): string | null {
  if (!email) return null
  const trimmed = email.trim().toLowerCase()
  return trimmed.length > 0 ? trimmed : null
}

export function normalizePhone(phone?: string | null, country: string = 'VN'): string | null {
  if (!phone) return null
  const cleaned = phone.replace(/[\s().-]/g, '')
  if (!cleaned) return null

  // E.164 international format (+ followed by 8 to 15 digits)
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned
  }

  // Country-aware local formats
  const upperCountry = (country || 'VN').toUpperCase()

  // Vietnam: 10 digits starting with 0 -> +84...
  if ((upperCountry === 'VN' || upperCountry === 'VI-VN') && /^0\d{9}$/.test(cleaned)) {
    return `+84${cleaned.slice(1)}`
  }

  // US / Canada: 10 digits starting with [2-9] -> +1..., or 11 digits starting with 1 -> +1...
  if ((upperCountry === 'US' || upperCountry === 'CA')) {
    if (/^[2-9]\d{9}$/.test(cleaned)) {
      return `+1${cleaned}`
    }
    if (/^1[2-9]\d{9}$/.test(cleaned)) {
      return `+${cleaned}`
    }
  }

  // Singapore: 8 digits starting with 8 or 9 -> +65...
  if (upperCountry === 'SG' && /^[89]\d{7}$/.test(cleaned)) {
    return `+65${cleaned}`
  }

  // Ambiguous, non-matching, or unsupported local formats return null (zero heuristic guessing)
  return null
}
