/**
 * VietQR Integration Helper — External Integration Concern
 *
 * Constructs canonical QR image URL for Vietnamese banking payment integration (NAPAS247 standard).
 */

export interface SupportedBank {
  code: string
  shortName: string
  name: string
  bin: string
}

export const VIETNAMESE_BANKS: SupportedBank[] = [
  { code: 'VCB', shortName: 'Vietcombank', name: 'Ngân hàng TMCP Ngoại Thương Việt Nam', bin: '970436' },
  { code: 'TCB', shortName: 'Techcombank', name: 'Ngân hàng TMCP Kỹ Thương Việt Nam', bin: '970407' },
  { code: 'MB', shortName: 'MBBank', name: 'Ngân hàng TMCP Quân Đội', bin: '970422' },
  { code: 'ACB', shortName: 'ACB', name: 'Ngân hàng TMCP Á Châu', bin: '970416' },
  { code: 'VPB', shortName: 'VPBank', name: 'Ngân hàng TMCP Việt Nam Thịnh Vượng', bin: '970432' },
  { code: 'BIDV', shortName: 'BIDV', name: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam', bin: '970418' },
  { code: 'CTG', shortName: 'VietinBank', name: 'Ngân hàng TMCP Công Thương Việt Nam', bin: '970415' },
  { code: 'TPB', shortName: 'TPBank', name: 'Ngân hàng TMCP Tiên Phong', bin: '970423' },
  { code: 'STB', shortName: 'Sacombank', name: 'Ngân hàng TMCP Sài Gòn Thương Tín', bin: '970403' },
  { code: 'HDB', shortName: 'HDBank', name: 'Ngân hàng TMCP Phát triển TP.HCM', bin: '970437' },
  { code: 'VIB', shortName: 'VIB', name: 'Ngân hàng TMCP Quốc tế Việt Nam', bin: '970441' },
  { code: 'MSB', shortName: 'MSB', name: 'Ngân hàng TMCP Hàng Hải Việt Nam', bin: '970426' },
  { code: 'OCB', shortName: 'OCB', name: 'Ngân hàng TMCP Phương Đông', bin: '970448' },
  { code: 'LPB', shortName: 'LPBank', name: 'Ngân hàng TMCP Lộc Phát Việt Nam', bin: '970449' },
  { code: 'SHB', shortName: 'SHB', name: 'Ngân hàng TMCP Sài Gòn - Hà Nội', bin: '970443' },
]

export interface VietQROptions {
  bankCode: string
  bankAccount: string
  accountName?: string | undefined
  amount: number | string
  paymentCode: string
  template?: 'compact' | 'compact2' | 'qr_only' | 'print' | undefined
}

export function generateVietQRUrl({
  bankCode,
  bankAccount,
  accountName,
  amount,
  paymentCode,
  template = 'compact2',
}: VietQROptions): string | null {
  if (!bankCode || !bankAccount) return null

  const numericAmount = typeof amount === 'string' ? parseFloat(amount) : amount
  const validAmount = isNaN(numericAmount) ? 0 : Math.round(numericAmount)

  const encodedBankCode = encodeURIComponent(bankCode.trim())
  const encodedBankAccount = encodeURIComponent(bankAccount.trim())
  const encodedPaymentCode = encodeURIComponent(paymentCode.trim())

  let url = `https://img.vietqr.io/image/${encodedBankCode}-${encodedBankAccount}-${template}.png?amount=${validAmount}&addInfo=${encodedPaymentCode}`

  if (accountName) {
    url += `&accountName=${encodeURIComponent(accountName.trim())}`
  }

  return url
}
