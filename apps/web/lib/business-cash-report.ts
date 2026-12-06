import type { Prisma } from '@stuvin/db'
import { readRecordedCashReport } from '@stuvin/finance'

const categoryNames: Record<string, { vi: string; en: string }> = {
  MEMBER_SUBSCRIPTION: { vi: 'Hội viên định kỳ', en: 'Recurring memberships' },
  ENROLLMENT: { vi: 'Đăng ký lớp', en: 'Class enrollments' },
  MEMBERSHIP: { vi: 'Gói hội viên', en: 'Membership packages' },
  CREDIT_PACK: { vi: 'Gói buổi tập', en: 'Credit packs' },
  SERVICE: { vi: 'Dịch vụ', en: 'Services' },
  RETAIL_PRODUCT: { vi: 'Sản phẩm bán lẻ', en: 'Retail products' },
  GIFT_CARD: { vi: 'Thẻ quà tặng', en: 'Gift cards' },
  POS_CHECKOUT: { vi: 'Bán hàng tại quầy', en: 'Point of sale' },
  MANUAL: { vi: 'Hóa đơn thủ công', en: 'Manual invoices' },
  OTHER: { vi: 'Chưa phân loại', en: 'Unclassified' },
}

/** Business report DTO from the same journal used by the studio cash summary. */
export async function readBusinessCashReport(tx: Prisma.TransactionClient, input: {
  organizationId: string; currency: string; from: Date; to: Date
}) {
  const cash = await readRecordedCashReport(tx, input)
  const total = cash.net
  return {
    currency: input.currency,
    totalRevenue: total === null ? null : total.toString(),
    cashReportBasis: cash.basis,
    cashReportReviewCount: cash.reviewCount,
    excludedCurrencyPaymentCount: cash.excludedCurrencyPaymentCount,
    excludedNonCashPaymentCount: cash.excludedNonCashPaymentCount,
    revenueBreakdown: cash.categories.map(category => ({
      category: categoryNames[category.key]?.vi ?? category.key,
      categoryEn: categoryNames[category.key]?.en ?? category.key,
      amount: category.net === null ? null : category.net.toString(),
      grossAmount: category.gross.toString(),
      refundedAmount: category.refunded.toString(),
      returnedAmount: category.returned.toString(),
      percentage: total && total.gt(0) && category.net && category.net.gte(0)
        ? Number(category.net.div(total).mul(100).toDecimalPlaces(2)) : null,
      txCount: category.transactionCount,
    })),
  }
}
