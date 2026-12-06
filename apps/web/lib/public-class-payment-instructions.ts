import type { Prisma } from '@stuvin/db'
import { generateVietQRUrl } from './integrations/vietqr'

/** Payment destinations are always reread server-side, including after a browser receipt is restored. */
export async function getPublicClassPaymentInstructions(tx: Prisma.TransactionClient, organizationId: string, projection: {
  invoice: { id: string; paymentCode: string | null; amountExact: string; currency: string }
  fulfillment: { canPay: boolean }
}) {
  const paymentCode = projection.invoice.paymentCode ?? projection.invoice.id
  const unavailable = { paymentCode, qrUrl: null, bankInfo: null }
  const amount = Number(projection.invoice.amountExact)
  if (!projection.fulfillment.canPay || projection.invoice.currency !== 'VND' || !Number.isSafeInteger(amount) || amount <= 0
    || !/^STV[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/.test(paymentCode)) return unavailable
  const [provider, org] = await Promise.all([
    tx.paymentProviderAccount.findUnique({ where: { organizationId_provider: { organizationId, provider: 'SEPAY' } }, select: { isActive: true, bankCode: true, bankAccount: true } }),
    tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { name: true, settings: true } }),
  ])
  if (!org) return unavailable
  const settings = org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings) ? org.settings : {}
  const finance = 'finance' in settings && settings.finance && typeof settings.finance === 'object' && !Array.isArray(settings.finance) ? settings.finance : {}
  const providerDestination = provider?.isActive && provider.bankCode?.trim() && provider.bankAccount?.trim()
  const bankCode = providerDestination ? provider.bankCode : ('bankCode' in finance && typeof finance.bankCode === 'string' ? finance.bankCode : null)
  const bankAccount = providerDestination ? provider.bankAccount : ('bankAccount' in finance && typeof finance.bankAccount === 'string' ? finance.bankAccount : null)
  const accountName = 'accountName' in finance && typeof finance.accountName === 'string' ? finance.accountName : org.name.toUpperCase()
  if (!bankCode?.trim() || !bankAccount?.trim()) return unavailable
  return { paymentCode, qrUrl: generateVietQRUrl({ bankCode, bankAccount, accountName, amount, paymentCode, template: 'compact2' }), bankInfo: { bankCode, bankAccount, accountName } }
}
