import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest'
import { FinanceService } from '../src/finance.service.ts'
import {
  InvoiceRepository,
  PaymentRepository,
  PaymentTransactionRepository,
  PaymentProviderAccountRepository,
} from '../src/finance.repository.ts'
import { SepayAdapter } from '../src/sepay.adapter.ts'
import { EventBus } from '@stuvin/events'
import { prisma, platformPrisma } from '@stuvin/db'

const mockEncryptionKey = Buffer.alloc(32, 'test-encryption-key-must-be-32-b')
const mockEventBus = {
  publish: async () => {},
  subscribe: () => {},
} as unknown as EventBus

describe('PaymentProviderAccount Settings & Secrets', () => {
  let service: FinanceService

  beforeAll(async () => {
    await platformPrisma.paymentProviderAccount.deleteMany()
  })

  afterAll(async () => {
    await platformPrisma.paymentProviderAccount.deleteMany()
  })

  beforeEach(() => {
    const accountRepo = new PaymentProviderAccountRepository(prisma as any)
    const invoiceRepo = new InvoiceRepository(prisma as any)
    const paymentRepo = new PaymentRepository(prisma as any)
    const transactionRepo = new PaymentTransactionRepository(prisma as any)
    const sepayAdapter = new SepayAdapter()

    service = new FinanceService(
      invoiceRepo,
      paymentRepo,
      accountRepo,
      sepayAdapter,
      mockEventBus,
      mockEncryptionKey,
      transactionRepo as any,
    )
  })

  it('preserves existing encrypted credential if secret is blank/absent', async () => {
    const orgId = 'org_settings_1'
    const initialConfig = await service.createProviderAccount(
      { organizationId: orgId, userId: 'u1', role: 'OWNER', permissions: [] },
      {
        provider: 'SEPAY',
        bankAccount: '111',
        bankCode: 'VCB',
        webhookSecret: 'secret_v1',
      },
    )

    expect(initialConfig.hasSecret).toBe(true)
    expect((initialConfig as any).encryptedSecret).toBeUndefined()

    // Peek in DB to capture exact ciphertext
    const dbRow1 = await platformPrisma.paymentProviderAccount.findFirstOrThrow({
      where: { organizationId: orgId },
    })

    // Blank update
    const updatedConfig = await service.createProviderAccount(
      { organizationId: orgId, userId: 'u1', role: 'OWNER', permissions: [] },
      {
        provider: 'SEPAY',
        bankAccount: '222', // changing account
        bankCode: 'VCB',
      }, // webhookSecret is absent
    )

    expect(updatedConfig.bankAccount).toBe('222')
    expect(updatedConfig.hasSecret).toBe(true)

    // Verify ciphertext did NOT change
    const dbRow2 = await platformPrisma.paymentProviderAccount.findFirstOrThrow({
      where: { organizationId: orgId },
    })
    expect(dbRow2.encryptedSecret).toBe(dbRow1.encryptedSecret)
  })

  it('replaces credential when new secret is provided', async () => {
    const orgId = 'org_settings_2'
    await service.createProviderAccount(
      { organizationId: orgId, userId: 'u2', role: 'OWNER', permissions: [] },
      {
        provider: 'SEPAY',
        bankAccount: '111',
        bankCode: 'MB',
        webhookSecret: 'secret_old',
      },
    )

    const dbRow1 = await platformPrisma.paymentProviderAccount.findFirstOrThrow({
      where: { organizationId: orgId },
    })

    // Update with new secret
    await service.createProviderAccount(
      { organizationId: orgId, userId: 'u2', role: 'OWNER', permissions: [] },
      {
        provider: 'SEPAY',
        bankAccount: '111',
        bankCode: 'MB',
        webhookSecret: 'secret_new',
      },
    )

    const dbRow2 = await platformPrisma.paymentProviderAccount.findFirstOrThrow({
      where: { organizationId: orgId },
    })

    expect(dbRow2.encryptedSecret).not.toBeNull()
    expect(dbRow2.encryptedSecret).not.toBe(dbRow1.encryptedSecret)

    // Prove decrypting with the SAME key yields the plain secret
    const { decrypt } = await import('@stuvin/crypto')
    const decrypted = decrypt(dbRow2.encryptedSecret!, mockEncryptionKey, {
      organizationId: orgId,
      providerAccountId: dbRow2.id,
      provider: 'SEPAY'
    })
    expect(decrypted).toBe('secret_new')
  })

  it('never returns secret in GET listProviderAccounts safe DTO', async () => {
    const orgId = 'org_settings_3'
    await service.createProviderAccount(
      { organizationId: orgId, userId: 'u3', role: 'OWNER', permissions: [] },
      {
        provider: 'SEPAY',
        bankAccount: '999',
        bankCode: 'TPB',
        webhookSecret: 'top_secret',
      },
    )

    const safeList = await service.listProviderAccounts({
      organizationId: orgId,
      userId: 'u3',
      role: 'OWNER',
      permissions: [],
    })

    expect(safeList.length).toBe(1)
    const dto = safeList[0]!

    expect(dto.bankAccount).toBe('999')
    expect(dto.bankCode).toBe('TPB')
    expect(dto.hasSecret).toBe(true)

    expect((dto as any).encryptedSecret).toBeUndefined()
    expect((dto as any).webhookSecret).toBeUndefined()
    expect((dto as any).secretKey).toBeUndefined()
    expect(JSON.stringify(dto)).not.toContain('top_secret')
  })

  it('enforces tenant isolation — Org A cannot see/update Org B', async () => {
    const orgA = 'orgA'
    const orgB = 'orgB'

    await service.createProviderAccount(
      { organizationId: orgA, userId: 'uA', role: 'OWNER', permissions: [] },
      { provider: 'SEPAY', bankAccount: 'A1', bankCode: 'A' },
    )
    await service.createProviderAccount(
      { organizationId: orgB, userId: 'uB', role: 'OWNER', permissions: [] },
      { provider: 'SEPAY', bankAccount: 'B1', bankCode: 'B' },
    )

    // Org A lists -> sees only A1
    const listA = await service.listProviderAccounts({
      organizationId: orgA,
      userId: 'uA',
      role: 'OWNER',
      permissions: [],
    })
    expect(listA.length).toBe(1)
    expect(listA[0]!.bankAccount).toBe('A1')

    // Forged update attempt (A tries to update B by injecting B's bankAccount into payload but context is A)
    // The service uses ctx.organizationId, so it just upserts A's configuration.
    await service.createProviderAccount(
      { organizationId: orgA, userId: 'uA', role: 'OWNER', permissions: [] },
      { provider: 'SEPAY', bankAccount: 'B1', bankCode: 'A' },
    )

    // B1 was assigned to A in A's namespace, but Org B's namespace is untouched.
    const listB = await service.listProviderAccounts({
      organizationId: orgB,
      userId: 'uB',
      role: 'OWNER',
      permissions: [],
    })
    expect(listB[0]!.bankCode).toBe('B') // B's bankCode remains B, not overwritten to A
  })
})
