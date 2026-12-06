import { Prisma } from '@stuvin/db'
import { getCurrencyDecimals } from '@stuvin/finance/money'
import { z } from 'zod'

const amount = z.union([z.string().trim().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/), z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER)])
export const CatalogPriceSchema = z.object({
  amount,
  currency: z.string().trim().regex(/^[a-zA-Z]{3}$/).transform(value => value.toUpperCase()).default('VND'),
  pricingModel: z.enum(['FLAT_FEE', 'PER_SESSION']).default('FLAT_FEE'),
}).superRefine((value, ctx) => {
  const decimal = new Prisma.Decimal(String(value.amount)), decimals = getCurrencyDecimals(value.currency)
  if (!decimal.isFinite() || decimal.lt(0) || decimal.gte('1000000000000000') || decimal.decimalPlaces() > decimals
    || (typeof value.amount === 'number' && decimal.mul(new Prisma.Decimal(10).pow(decimals)).gt(Number.MAX_SAFE_INTEGER))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['amount'], message: 'Giá vượt giới hạn hoặc không đúng độ chính xác của tiền tệ. Hãy gửi giá bằng chuỗi thập phân.' })
  }
}).transform(value => ({ ...value, amount: new Prisma.Decimal(String(value.amount)).toFixed(4) }))
