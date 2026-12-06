import { describe, it, expect } from 'vitest'
import { generateVietQRUrl } from '../lib/integrations/vietqr'

describe('VietQR configuration', () => {
  it('uses the configured bank and amount without contacting a provider', () => {
    const url = generateVietQRUrl({ bankCode: 'MB', bankAccount: '0901234567', accountName: 'STUVIN Test Studio', amount: 270000, paymentCode: 'STVTEST123', template: 'compact2' })
    expect(url).toContain('MB-0901234567-compact2.png')
    expect(url).toContain('amount=270000')
    expect(url).toContain('addInfo=STVTEST123')
  })
  it('rejects missing bank configuration', () => {
    expect(generateVietQRUrl({ bankCode: '', bankAccount: '', amount: 150000, paymentCode: 'STVTEST123' })).toBeNull()
  })
})
