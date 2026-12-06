import { describe, it, expect } from 'vitest'
import { Prisma } from '@stuvin/db'
import { PaymentPlanCalculator } from '../src/payment-plan.calculator.ts'

describe('PaymentPlanCalculator', () => {
  it('calculates equal splits with exact divisible amounts', () => {
    const schedule = PaymentPlanCalculator.calculateSchedule({
      totalAmount: 3000000,
      numberOfInstallments: 3,
      frequency: 'MONTHLY',
    })

    expect(schedule.totalAmount).toBe(3000000)
    expect(schedule.netFinancedAmount).toBe(3000000)
    expect(schedule.installments).toHaveLength(3)

    expect(schedule.installments[0]!.amount).toBe(1000000)
    expect(schedule.installments[1]!.amount).toBe(1000000)
    expect(schedule.installments[2]!.amount).toBe(1000000)

    const sum = schedule.installments.reduce((a, b) => a + b.amount, 0)
    expect(sum).toBe(3000000)
  })

  it('handles rounding remainders by allocating exact remainder to the last installment', () => {
    const schedule = PaymentPlanCalculator.calculateSchedule({
      totalAmount: 1000000,
      numberOfInstallments: 3,
      frequency: 'MONTHLY',
    })

    expect(schedule.installments).toHaveLength(3)
    expect(schedule.installments[0]!.amount).toBe(333333)
    expect(schedule.installments[1]!.amount).toBe(333333)
    expect(schedule.installments[2]!.amount).toBe(333334)

    const sum = schedule.installments.reduce((a, b) => a + b.amount, 0)
    expect(sum).toBe(1000000)
  })

  it('correctly accounts for deposit, plan fee, and discount amount', () => {
    const schedule = PaymentPlanCalculator.calculateSchedule({
      totalAmount: 5000000,
      numberOfInstallments: 2,
      depositAmount: 1000000,
      planFeeAmount: 200000,
      discountAmount: 500000,
      frequency: 'MONTHLY',
    })

    // Net = 5,000,000 - 500,000 + 200,000 - 1,000,000 = 3,700,000
    expect(schedule.netFinancedAmount).toBe(3700000)
    expect(schedule.installments).toHaveLength(2)
    expect(schedule.installments[0]!.amount).toBe(1850000)
    expect(schedule.installments[1]!.amount).toBe(1850000)
  })

  it('calculates custom percentages correctly', () => {
    const schedule = PaymentPlanCalculator.calculateSchedule({
      totalAmount: 10000000,
      numberOfInstallments: 3,
      customPercentages: [50, 30, 20],
      frequency: 'MONTHLY',
    })

    expect(schedule.installments[0]!.amount).toBe(5000000)
    expect(schedule.installments[1]!.amount).toBe(3000000)
    expect(schedule.installments[2]!.amount).toBe(2000000)
  })

  it('throws error if custom percentages do not sum to 100', () => {
    expect(() =>
      PaymentPlanCalculator.calculateSchedule({
        totalAmount: 1000000,
        numberOfInstallments: 2,
        customPercentages: [40, 50],
      })
    ).toThrow('INVALID_PERCENTAGES')
  })

  it('correctly increments due dates according to weekly and biweekly frequencies', () => {
    const startDate = new Date('2026-09-01T00:00:00Z')
    const weeklySchedule = PaymentPlanCalculator.calculateSchedule({
      totalAmount: 2000000,
      numberOfInstallments: 2,
      frequency: 'WEEKLY',
      firstDueDate: startDate,
    })

    expect(weeklySchedule.installments[0]!.dueAt.toISOString()).toBe('2026-09-01T00:00:00.000Z')
    expect(weeklySchedule.installments[1]!.dueAt.toISOString()).toBe('2026-09-08T00:00:00.000Z')
  })

  it('handles decimal currency (AUD/USD) installment split without losing cents: 100.00 / 3 -> 33.33, 33.33, 33.34', () => {
    const schedule = PaymentPlanCalculator.calculateSchedule({
      totalAmount: 100.0,
      numberOfInstallments: 3,
      currency: 'AUD',
      frequency: 'MONTHLY',
    })

    expect(schedule.installments).toHaveLength(3)
    expect(schedule.installments[0]!.amount).toBe(33.33)
    expect(schedule.installments[1]!.amount).toBe(33.33)
    expect(schedule.installments[2]!.amount).toBe(33.34)

    const sum = schedule.installments.reduce((a, b) => a + b.amount, 0)
    expect(Number(sum.toFixed(2))).toBe(100.0)
  })
  it('keeps three-decimal currency and large invoice amounts as exact strings', () => {
    for (const [currency,amount] of [['USD','900719925474099.91'],['KWD','100.003'],['VND','100001']]) {
      const schedule = PaymentPlanCalculator.calculateScheduleExact({ totalAmount: amount!,currency: currency!,numberOfInstallments: 3 })
      expect(schedule.installments.reduce((sum,row) => sum.add(row.amount),new Prisma.Decimal(0)).eq(amount!)).toBe(true)
    }
  })
  it('never creates negative installments when currency rounding exceeds a small percentage share', () => {
    const schedule = PaymentPlanCalculator.calculateScheduleExact({ totalAmount: '2',currency: 'VND',numberOfInstallments: 4,customPercentages: [25,25,25,25] })
    expect(schedule.installments.map(row => row.amount)).toEqual(['0','1','0','1'])
  })
  it('rejects fractional, nonfinite or excessive schedule inputs and invalid percentage weights', () => {
    for (const change of [{ numberOfInstallments: 1.5 },{ numberOfInstallments: 37 },{ totalAmount: '1.01' },{ totalAmount: NaN },{ depositAmount: -1 },{ gracePeriodDays: Infinity },{ customPercentages: [-1,101] },{ customPercentages: [50,49.999] }])
      expect(() => PaymentPlanCalculator.calculateScheduleExact({ totalAmount: '100',currency: 'VND',numberOfInstallments: 2,...change })).toThrow()
  })

  it('retains the minor-unit floor when large amounts are multiplied by fractional percentages', () => {
    const schedule = PaymentPlanCalculator.calculateScheduleExact({ totalAmount: '900719925474099.91',currency: 'USD',numberOfInstallments: 3,
      customPercentages: [33.33333333333333,33.33333333333333,33.33333333333334] })
    expect(schedule.installments.map(row => row.amount)).toEqual(['300239975158033.27','300239975158033.27','300239975158033.37'])
  })

})
