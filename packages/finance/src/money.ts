import { Prisma } from '@prisma/client'

/**
 * Currencies with zero decimal places (ISO 4217).
 * For these currencies, the minor unit equals the major unit (multiplier = 1).
 */
export const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', // Burundian Franc
  'CLP', // Chilean Peso
  'DJF', // Djiboutian Franc
  'GNF', // Guinean Franc
  'JPY', // Japanese Yen
  'KMF', // Comorian Franc
  'KRW', // South Korean Won
  'MGA', // Malagasy Ariary
  'PYG', // Paraguayan Guaraní
  'RWF', // Rwandan Franc
  'UGX', // Ugandan Shilling
  'VND', // Vietnamese Dong
  'VUV', // Vanuatu Vatu
  'XAF', // Central African CFA Franc
  'XOF', // West African CFA Franc
  'XPF', // CFP Franc
])

/**
 * Currencies with three decimal places (ISO 4217).
 */
export const THREE_DECIMAL_CURRENCIES = new Set([
  'BHD', // Bahraini Dinar
  'JOD', // Jordanian Dinar
  'KWD', // Kuwaiti Dinar
  'OMR', // Omani Rial
  'TND', // Tunisian Dinar
])

export class CurrencyMismatchError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CurrencyMismatchError'
  }
}

export class InvalidCurrencyPrecisionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidCurrencyPrecisionError'
  }
}

export class UnsupportedCurrencyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnsupportedCurrencyError'
  }
}

/**
 * Returns the number of decimal places for a given currency code.
 * Default is 2 for standard fiat currencies (USD, EUR, GBP, AUD, CAD, etc.).
 */
export function getCurrencyDecimals(currency: string): number {
  const code = (currency || '').trim().toUpperCase()
  if (ZERO_DECIMAL_CURRENCIES.has(code)) {
    return 0
  }
  if (THREE_DECIMAL_CURRENCIES.has(code)) {
    return 3
  }
  return 2
}

/**
 * Converts minor units (gateway format, e.g. Stripe cents) into decimal units.
 * Handles zero-decimal (VND, JPY, KRW), three-decimal (BHD, KWD), and two-decimal (USD, EUR).
 */
export function fromGatewayMinorUnits(
  amountMinor: number | bigint | string,
  currency: string,
): Prisma.Decimal {
  const decimals = getCurrencyDecimals(currency)
  const minorStr = typeof amountMinor === 'bigint' ? amountMinor.toString() : String(amountMinor)
  const minorDecimal = new Prisma.Decimal(minorStr)
  if (decimals === 0) {
    return minorDecimal
  }
  const divisor = new Prisma.Decimal(10).pow(decimals)
  return minorDecimal.div(divisor)
}

/**
 * Converts a decimal amount into gateway minor units (e.g. Stripe cents or VND amount).
 */
export function toGatewayMinorUnits(
  amount: Prisma.Decimal | number | string,
  currency: string,
): number {
  const decimals = getCurrencyDecimals(currency)
  const dec = amount instanceof Prisma.Decimal ? amount : new Prisma.Decimal(amount)
  if (decimals === 0) {
    return dec.round().toNumber()
  }
  const multiplier = new Prisma.Decimal(10).pow(decimals)
  return dec.mul(multiplier).round().toNumber()
}

/**
 * Canonical Money Value Object
 * Enforces ISO 4217 precision invariants and deterministic Decimal arithmetic.
 */
export class Money {
  readonly amount: Prisma.Decimal
  readonly currency: string

  constructor(amount: Prisma.Decimal | number | string, currency: string) {
    if (!currency || typeof currency !== 'string') {
      throw new UnsupportedCurrencyError('Currency must be a non-empty string')
    }
    const code = currency.trim().toUpperCase()
    if (code.length !== 3) {
      throw new UnsupportedCurrencyError(`Invalid currency code format: '${currency}'`)
    }
    this.currency = code

    let dec: Prisma.Decimal
    if (amount instanceof Prisma.Decimal) {
      dec = amount
    } else {
      if (typeof amount === 'number' && !Number.isFinite(amount)) {
        throw new InvalidCurrencyPrecisionError(`Amount must be a finite number, received: ${amount}`)
      }
      dec = new Prisma.Decimal(amount)
    }

    const allowedDecimals = getCurrencyDecimals(code)
    // Check for excess non-zero fractional precision
    const truncated = dec.toDecimalPlaces(allowedDecimals, Prisma.Decimal.ROUND_DOWN)
    const excess = dec.minus(truncated).abs()
    if (!excess.isZero()) {
      throw new InvalidCurrencyPrecisionError(
        `Currency '${code}' allows at most ${allowedDecimals} decimal places, but received: ${dec.toString()}`,
      )
    }

    this.amount = dec.toDecimalPlaces(allowedDecimals)
  }

  add(other: Money): Money {
    this.assertSameCurrency(other)
    return new Money(this.amount.add(other.amount), this.currency)
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other)
    return new Money(this.amount.sub(other.amount), this.currency)
  }

  multiply(
    factor: Prisma.Decimal | number | string,
    rounding: Prisma.Decimal.Rounding = Prisma.Decimal.ROUND_HALF_UP,
  ): Money {
    const mult = factor instanceof Prisma.Decimal ? factor : new Prisma.Decimal(factor)
    const allowedDecimals = getCurrencyDecimals(this.currency)
    const product = this.amount.mul(mult).toDecimalPlaces(allowedDecimals, rounding)
    return new Money(product, this.currency)
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.amount.equals(other.amount)
  }

  compare(other: Money): number {
    this.assertSameCurrency(other)
    return this.amount.comparedTo(other.amount)
  }

  greaterThan(other: Money): boolean {
    return this.compare(other) > 0
  }

  lessThan(other: Money): boolean {
    return this.compare(other) < 0
  }

  greaterThanOrEqual(other: Money): boolean {
    return this.compare(other) >= 0
  }

  lessThanOrEqual(other: Money): boolean {
    return this.compare(other) <= 0
  }

  isZero(): boolean {
    return this.amount.isZero()
  }

  isPositive(): boolean {
    return this.amount.isPositive() && !this.amount.isZero()
  }

  isNegative(): boolean {
    return this.amount.isNegative()
  }

  toGatewayMinorUnits(): number {
    return toGatewayMinorUnits(this.amount, this.currency)
  }

  static fromGatewayMinorUnits(minorUnits: number | bigint | string, currency: string): Money {
    const dec = fromGatewayMinorUnits(minorUnits, currency)
    return new Money(dec, currency)
  }

  static zero(currency: string): Money {
    return new Money(0, currency)
  }

  static min(...items: Money[]): Money {
    if (items.length === 0 || !items[0]) {
      throw new Error('Cannot find min of empty array')
    }
    let min: Money = items[0]
    for (let i = 1; i < items.length; i++) {
      const item = items[i]
      if (item && item.lessThan(min)) {
        min = item
      }
    }
    return min
  }

  static max(...items: Money[]): Money {
    if (items.length === 0 || !items[0]) {
      throw new Error('Cannot find max of empty array')
    }
    let max: Money = items[0]
    for (let i = 1; i < items.length; i++) {
      const item = items[i]
      if (item && item.greaterThan(max)) {
        max = item
      }
    }
    return max
  }

  static sum(items: Money[], currency?: string): Money {
    if (items.length === 0 || !items[0]) {
      if (!currency) {
        throw new Error('Currency must be specified when summing empty array')
      }
      return Money.zero(currency)
    }
    const targetCurrency = currency ?? items[0].currency
    let total = Money.zero(targetCurrency)
    for (const item of items) {
      if (item) {
        total = total.add(item)
      }
    }
    return total
  }

  format(): string {
    const decimals = getCurrencyDecimals(this.currency)
    return `${this.currency} ${this.amount.toFixed(decimals)}`
  }

  toJSON(): { amount: string; currency: string } {
    return {
      amount: this.amount.toString(),
      currency: this.currency,
    }
  }

  toString(): string {
    return `${this.currency} ${this.amount.toString()}`
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new CurrencyMismatchError(
        `Cannot operate on different currencies: '${this.currency}' and '${other.currency}'`,
      )
    }
  }
}

