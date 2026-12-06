import { describe, it, expect, beforeEach } from 'vitest'
import { FinanceService } from '../src/finance.service.ts'
import { InvoiceRepository, PaymentRepository, PaymentProviderAccountRepository } from '../src/finance.repository.ts'
import { TenantContext } from '../src/finance.types.ts'

describe('PaymentProviderAccount Uniqueness & Isolation', () => {
  let mockDb: any
  let service: FinanceService
  let accountMap: Map<string, any>

  const ctxOrg1: TenantContext = {
    organizationId: 'org-111',
    userId: 'user-1',
    role: 'ADMIN',
    permissions: ['finance.read', 'finance.write'],
  }

  const ctxOrg2: TenantContext = {
    organizationId: 'org-222',
    userId: 'user-2',
    role: 'ADMIN',
    permissions: ['finance.read', 'finance.write'],
  }

  beforeEach(() => {
    accountMap = new Map()
    mockDb = {
      paymentProviderAccount: {
        upsert: async (args: { where: any; create: any; update: any }) => {
          const orgId = args.where.organizationId_provider?.organizationId ?? args.create.organizationId
          const provider = args.where.organizationId_provider?.provider ?? args.create.provider
          const existing = Array.from(accountMap.values()).find(
            (a) => a.organizationId === orgId && a.provider === provider,
          )
          if (existing) {
            Object.assign(existing, args.update, { updatedAt: new Date() })
            return existing
          }
          return mockDb.paymentProviderAccount.create({ data: args.create })
        },
        create: async (args: { data: any }) => {
          const key = `${args.data.provider}:${args.data.bankCode ?? ''}:${args.data.bankAccount ?? ''}`
          if (accountMap.has(key)) {
            const err = new Error('Unique constraint failed')
            ;(err as any).code = 'P2002'
            ;(err as any).constructor = { name: 'PrismaClientKnownRequestError' }
            throw err
          }
          const record = {
            id: `acc-${Math.random().toString(36).slice(2, 9)}`,
            organizationId: args.data.organizationId,
            provider: args.data.provider,
            bankAccount: args.data.bankAccount ?? null,
            bankCode: args.data.bankCode ?? null,
            encryptedSecret: args.data.encryptedSecret ?? null,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
          accountMap.set(key, record)
          return record
        },
        findMany: async (args: { where: { organizationId: string }; select?: any }) => {
          return Array.from(accountMap.values())
            .filter((acc) => acc.organizationId === args.where.organizationId)
            .map((acc) => {
              if (args.select) {
                const safe: any = {}
                for (const key of Object.keys(args.select)) {
                  if (args.select[key]) safe[key] = acc[key]
                }
                return safe
              }
              return acc
            })
        },
        findFirst: async (args: { where: any }) => {
          return (
            Array.from(accountMap.values()).find((acc) => {
              if (args.where.organizationId && acc.organizationId !== args.where.organizationId) return false
              if (args.where.provider && acc.provider !== args.where.provider) return false
              if (args.where.bankAccount && acc.bankAccount !== args.where.bankAccount) return false
              return true
            }) ?? null
          )
        },
      },
    }

    const accountRepo = new PaymentProviderAccountRepository(mockDb)
    service = new FinanceService(
      new InvoiceRepository(mockDb),
      new PaymentRepository(mockDb),
      accountRepo,
      null as any,
      null as any,
      Buffer.from('00'.repeat(32), 'hex'),
    )
  })

  it('a. rejects same provider + bankCode + bankAccount across different orgs', async () => {
    await service.createProviderAccount(ctxOrg1, {
      provider: 'SEPAY',
      bankCode: 'MB',
      bankAccount: '99998888',
    })

    await expect(
      service.createProviderAccount(ctxOrg2, {
        provider: 'SEPAY',
        bankCode: 'MB',
        bankAccount: '99998888',
      }),
    ).rejects.toThrow('Account already configured')
  })

  it('b. allows same account number with different bankCode', async () => {
    const acc1 = await service.createProviderAccount(ctxOrg1, {
      provider: 'SEPAY',
      bankCode: 'MB',
      bankAccount: '99998888',
    })

    const acc2 = await service.createProviderAccount(ctxOrg2, {
      provider: 'SEPAY',
      bankCode: 'VCB',
      bankAccount: '99998888',
    })

    expect(acc1.bankCode).toBe('MB')
    expect(acc2.bankCode).toBe('VCB')
    expect(acc1.organizationId).toBe('org-111')
    expect(acc2.organizationId).toBe('org-222')
  })

  it('c. allows only 1 success during concurrent creation of same provider/bank/account', async () => {
    const results = await Promise.allSettled([
      service.createProviderAccount(ctxOrg1, { provider: 'SEPAY', bankCode: 'TCB', bankAccount: '11112222' }),
      service.createProviderAccount(ctxOrg2, { provider: 'SEPAY', bankCode: 'TCB', bankAccount: '11112222' }),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)
  })

  it('d. cross-tenant lookup does not leak provider account config', async () => {
    await service.createProviderAccount(ctxOrg1, {
      provider: 'SEPAY',
      bankCode: 'MB',
      bankAccount: '99998888',
      webhookSecret: 'org1-secret',
    })

    const org2Accounts = await service.listProviderAccounts(ctxOrg2)
    expect(org2Accounts).toEqual([])

    const org1Accounts = await service.listProviderAccounts(ctxOrg1)
    expect(org1Accounts.length).toBe(1)
    expect(org1Accounts[0]?.organizationId).toBe('org-111')
    expect((org1Accounts[0] as any).encryptedSecret).toBeUndefined()
  })
})
