import { Prisma, type PaymentPlanFrequency } from '@stuvin/db'
import { Money, getCurrencyDecimals } from './money.ts'

// Percentage multiplication must retain all minor units without changing Prisma's global Decimal settings.
const ScheduleDecimal = Prisma.Decimal.clone({ precision: 80 })

export interface CalculatedInstallment {
  installmentNumber: number
  title: string
  amount: number
  remainingAmount: number
  dueAt: Date
  gracePeriodDays: number
}

export interface CalculateScheduleParams {
  totalAmount: number
  numberOfInstallments: number
  frequency?: PaymentPlanFrequency | undefined
  depositAmount?: number | undefined
  planFeeAmount?: number | undefined
  discountAmount?: number | undefined
  gracePeriodDays?: number | undefined
  firstDueDate?: Date | string | undefined
  customPercentages?: number[] | undefined
  titlePrefix?: string | undefined
  currency?: string | undefined
}

export interface CalculatedSchedule {
  totalAmount: number
  depositAmount: number
  planFeeAmount: number
  discountAmount: number
  netFinancedAmount: number
  frequency: PaymentPlanFrequency
  gracePeriodDays: number
  installments: CalculatedInstallment[]
}

type DecimalInput = Prisma.Decimal | string | number
export type ExactScheduleParams = Omit<CalculateScheduleParams, 'totalAmount' | 'depositAmount' | 'planFeeAmount' | 'discountAmount'> & {
  totalAmount: DecimalInput; depositAmount?: DecimalInput | undefined; planFeeAmount?: DecimalInput | undefined; discountAmount?: DecimalInput | undefined;
}
export interface ExactSchedule extends Omit<CalculatedSchedule, 'totalAmount' | 'depositAmount' | 'planFeeAmount' | 'discountAmount' | 'netFinancedAmount' | 'installments'> {
  totalAmount: string; depositAmount: string; planFeeAmount: string; discountAmount: string; netFinancedAmount: string;
  installments: Array<Omit<CalculatedInstallment, 'amount' | 'remainingAmount'> & { amount: string; remainingAmount: string }>;
}

export class PaymentPlanCalculator {
  /** Numeric compatibility for existing callers; persisted billing uses calculateScheduleExact. */
  static calculateSchedule(params: CalculateScheduleParams): CalculatedSchedule {
    const schedule = this.calculateScheduleExact(params)
    const exactNumber = (value: string) => {
      const result = Number(value)
      if (!Number.isFinite(result) || !new Prisma.Decimal(result).eq(value)) throw new Error('UNSAFE_NUMERIC_AMOUNT: Use the exact Decimal schedule')
      return result
    }
    return { ...schedule, totalAmount: exactNumber(schedule.totalAmount), depositAmount: exactNumber(schedule.depositAmount),
      planFeeAmount: exactNumber(schedule.planFeeAmount), discountAmount: exactNumber(schedule.discountAmount), netFinancedAmount: exactNumber(schedule.netFinancedAmount),
      installments: schedule.installments.map(row => ({ ...row, amount: exactNumber(row.amount),remainingAmount: exactNumber(row.remainingAmount) })) }
  }

  static calculateScheduleExact(params: ExactScheduleParams): ExactSchedule {
    const { numberOfInstallments, frequency = 'MONTHLY', gracePeriodDays = 3, customPercentages, titlePrefix = 'Kỳ' } = params
    const currency = params.currency ?? 'VND'
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('INVALID_CURRENCY')
    if (!Number.isInteger(numberOfInstallments) || numberOfInstallments < 1 || numberOfInstallments > 36) throw new Error('INVALID_INSTALLMENTS: Expected 1 to 36 installments')
    if (!['WEEKLY','BIWEEKLY','MONTHLY','CUSTOM'].includes(frequency) || !Number.isInteger(gracePeriodDays) || gracePeriodDays < 0
      || gracePeriodDays > 365 || titlePrefix.length > 80) throw new Error('INVALID_SCHEDULE_OPTIONS')
    const precision = getCurrencyDecimals(currency), factor = new Prisma.Decimal(10).pow(precision)
    const money = (input: DecimalInput) => {
      const value = new Money(input, currency).amount
      if (!value.isFinite() || value.lt(0) || value.gte('1000000000000000')) throw new Error('INVALID_AMOUNT')
      if (typeof input === 'number' && value.mul(factor).gt(Number.MAX_SAFE_INTEGER)) throw new Error('UNSAFE_NUMERIC_AMOUNT: Send a decimal string')
      return new ScheduleDecimal(value.toString())
    }
    const totalAmount = money(params.totalAmount), depositAmount = money(params.depositAmount ?? 0), planFeeAmount = money(params.planFeeAmount ?? 0), discountAmount = money(params.discountAmount ?? 0)
    if (totalAmount.lte(0)) throw new Error('INVALID_TOTAL_AMOUNT: Total amount must be positive')
    const net = totalAmount.sub(discountAmount).add(planFeeAmount).sub(depositAmount)
    if (net.lt(0) || net.gte('1000000000000000')) throw new Error('INVALID_NET_AMOUNT: Deposit, discount or fee exceeds the supported amount')
    const baseDate = params.firstDueDate ? new Date(params.firstDueDate) : new Date()
    if (!Number.isFinite(baseDate.getTime())) throw new Error('INVALID_DUE_DATE: Invalid firstDueDate')
    let percentages: Prisma.Decimal[] | undefined
    if (customPercentages?.length) {
      if (customPercentages.length !== numberOfInstallments || customPercentages.some(value => !Number.isFinite(value) || value < 0 || value > 100)) throw new Error('INVALID_PERCENTAGES')
      percentages = customPercentages.map(value => new Prisma.Decimal(value))
      if (!percentages.reduce((sum,value) => sum.add(value), new Prisma.Decimal(0)).eq(100)) throw new Error('INVALID_PERCENTAGES: Percentages must sum to 100')
    }
    const netMinor = net.mul(factor), baseMinor = netMinor.div(numberOfInstallments).floor()
    let allocatedMinor = new Prisma.Decimal(0), cumulativePercent = new Prisma.Decimal(0)
    const installments: ExactSchedule['installments'] = []
    for (let i = 0; i < numberOfInstallments; i++) {
      cumulativePercent = cumulativePercent.add(percentages?.[i] ?? 0)
      // Currency minor units are indivisible. Preserve cumulative percentages and put the final remainder in the last period.
      const target = i === numberOfInstallments-1 ? netMinor : percentages ? netMinor.mul(cumulativePercent).div(100).floor() : baseMinor.mul(i+1)
      const amount = target.sub(allocatedMinor).div(factor).toFixed(precision)
      allocatedMinor = target
      installments.push({ installmentNumber: i+1,title: `${titlePrefix} ${i+1}/${numberOfInstallments}`,amount,remainingAmount: amount,
        dueAt: this.addPeriod(baseDate,frequency,i),gracePeriodDays })
    }
    return { totalAmount: totalAmount.toFixed(precision),depositAmount: depositAmount.toFixed(precision),planFeeAmount: planFeeAmount.toFixed(precision),
      discountAmount: discountAmount.toFixed(precision),netFinancedAmount: net.toFixed(precision),frequency,gracePeriodDays,installments }
  }

  static addPeriod(startDate: Date, frequency: PaymentPlanFrequency, periodsToAdd: number): Date {
    const result = new Date(startDate.getTime())
    if (periodsToAdd === 0) {
      // Set to 23:59:59.999 UTC or local
      return result
    }

    switch (frequency) {
      case 'WEEKLY':
        result.setUTCDate(result.getUTCDate() + periodsToAdd * 7)
        break
      case 'BIWEEKLY':
        result.setUTCDate(result.getUTCDate() + periodsToAdd * 14)
        break
      case 'MONTHLY':
      case 'CUSTOM':
      default: {
        const day = result.getUTCDate()
        result.setUTCDate(1)
        result.setUTCMonth(result.getUTCMonth() + periodsToAdd)
        const lastDay = new Date(Date.UTC(result.getUTCFullYear(),result.getUTCMonth()+1,0)).getUTCDate()
        result.setUTCDate(Math.min(day,lastDay))
        break
      }
    }
    return result
  }
}
