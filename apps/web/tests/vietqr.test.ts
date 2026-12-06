import { describe, it, expect } from 'vitest'
import { generateVietQRUrl, VIETNAMESE_BANKS } from '../lib/integrations/vietqr'

describe('VietQR Generator Tests', () => {
  it('contains supported Vietnamese banks', () => {
    expect(VIETNAMESE_BANKS.length).toBeGreaterThanOrEqual(10)
    const vcb = VIETNAMESE_BANKS.find((b) => b.code === 'VCB')
    expect(vcb).toBeDefined()
    expect(vcb?.shortName).toBe('Vietcombank')
  })

  it('generates canonical VietQR URL with encoded parameters', () => {
    const url = generateVietQRUrl({
      bankCode: 'VCB',
      bankAccount: '123456789',
      accountName: 'CONG TY STUVIN',
      amount: 500000,
      paymentCode: 'STV123ABCXYZ',
      template: 'compact2',
    })

    expect(url).not.toBeNull()
    expect(url).toContain('https://img.vietqr.io/image/VCB-123456789-compact2.png')
    expect(url).toContain('amount=500000')
    expect(url).toContain('addInfo=STV123ABCXYZ')
    expect(url).toContain('accountName=CONG%20TY%20STUVIN')
  })

  it('returns null if bankCode or bankAccount is missing', () => {
    expect(generateVietQRUrl({ bankCode: '', bankAccount: '123', amount: 100, paymentCode: 'STV1' })).toBeNull()
    expect(generateVietQRUrl({ bankCode: 'VCB', bankAccount: '', amount: 100, paymentCode: 'STV1' })).toBeNull()
  })
})
