import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { dbMock, sessionMock, resetIssuerRequest } = vi.hoisted(() => {
  const session = {
    user: {
      id: 'usr_stuvin_cust',
      name: 'Anh Tuan',
      email: 'chinesegirl78@gmail.com',
      twoFactorEnabled: false,
    },
  }

  const db = {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    verification: {
      findFirst: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
    customerProfile: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    membership: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    userNotificationPreference: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    accountNotificationSettings: { findUnique: vi.fn(), upsert: vi.fn() },
  }

  return { dbMock: db, sessionMock: session, resetIssuerRequest: vi.fn() }
})

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn().mockImplementation(() => Promise.resolve(sessionMock)),
    },
  },
}))

vi.mock('@stuvin/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@stuvin/db')>()),
  platformPrisma: {
    ...dbMock,
    customerProfile: {
      ...dbMock.customerProfile,
      findMany: vi.fn(async (args: { select?: { organizationId?: boolean } }) => args.select?.organizationId ? [{ organizationId: 'org_pusq' }] : dbMock.customerProfile.findMany(args)),
    },
    membership: {
      ...dbMock.membership,
      findMany: vi.fn(async (args: { select?: { organizationId?: boolean } }) => args.select?.organizationId ? [] : dbMock.membership.findMany(args)),
    },
  },
  prisma: dbMock,
  withTenantContext: vi.fn(async (_organizationId: string, callback: (tx: typeof dbMock) => unknown) => callback(dbMock)),
  withUserContext: vi.fn(async (_userId: string, callback: (tx: typeof dbMock) => unknown) => callback(dbMock)),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
  cookies: vi.fn().mockResolvedValue({
    get: vi.fn((key: string) => {
      if (key === 'stuvin_locale') return { value: 'en' }
      if (key === 'stuvin_date_format') return { value: 'en' }
      return undefined
    }),
    set: vi.fn(),
  }),
}))

vi.mock('@/lib/tenant', () => ({
  getTenantContext: vi.fn().mockResolvedValue({
    organizationId: 'org_pusq',
    slug: 'pusq',
    locale: 'en',
    timezone: 'Asia/Ho_Chi_Minh',
  }),
}))

vi.mock('@/lib/email-delivery-service', async () => ({
  ...await vi.importActual<Record<string, unknown>>('@/lib/email-delivery-service'),
  sendStuvinEmail: vi.fn().mockResolvedValue({ success: true }),
}))

// Route delegation only. Real digest/journal/permission/HTTP behavior is covered by PostgreSQL suites.
vi.mock('@/lib/password-reset-issuer', async () => ({
  ...await vi.importActual<Record<string, unknown>>('@/lib/password-reset-issuer'),
  createPasswordResetIssuer: () => ({ request: resetIssuerRequest }),
}))

import { GET as getAccount } from '../app/api/customer/account/route'
import { PATCH as patchGeneral } from '../app/api/customer/account/general/route'
import { PUT as putNotifications } from '../app/api/customer/account/notifications/route'
import { POST as postResetPassword } from '../app/api/customer/account/reset-password/route'
import { POST as postDeleteAccount } from '../app/api/customer/account/delete/route'

describe('STUVIN Parity: Customer Account Profile Test Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    dbMock.customerProfile.findFirst.mockResolvedValue({ id: 'customer_current_studio' })
    dbMock.membership.findFirst.mockResolvedValue(null)
    dbMock.organization.findFirst.mockResolvedValue({ id: 'org_pusq' })
    dbMock.accountNotificationSettings.findUnique.mockResolvedValue({ feedEmailEnabled: true })
    dbMock.accountNotificationSettings.upsert.mockResolvedValue({})
  })

  describe('1. GET /api/customer/account', () => {
    it('returns user details with first/last name split, parent accounts, host notifications, and open accounts', async () => {
      dbMock.user.findUnique.mockResolvedValueOnce({
        id: 'usr_stuvin_cust',
        name: 'Anh Tuan',
        email: 'chinesegirl78@gmail.com',
        image: null,
        studioTwoFactorEnabled: false,
        createdAt: new Date('2026-01-01'),
      })

      dbMock.verification.findFirst.mockResolvedValueOnce(null)

      dbMock.customerProfile.findMany.mockResolvedValueOnce([
        {
          id: 'cp_1',
          userId: 'usr_stuvin_cust',
          organization: {
            id: 'org_pusq',
            name: 'PUSQ',
            slug: 'pusq',
            logo: null,
            settings: { business: { email: 'contact@pusq.com' } },
          },
          relationships: [
            {
              id: 'rel_parent_1',
              effectiveDate: new Date('2026-09-02T15:39:00.000Z'),
              createdAt: new Date('2026-09-02T15:39:00.000Z'),
              relatedCustomer: {
                id: 'cp_parent_1',
                fullName: 'Duong trinh',
                email: 'duongtm69@hotmail.com',
                avatarUrl: null,
                user: null,
              },
            },
          ],
          relatedRelationships: [],
        },
      ])

      dbMock.membership.findMany.mockResolvedValueOnce([])

      dbMock.userNotificationPreference.findMany.mockResolvedValueOnce([
        {
          organizationId: 'org_pusq',
          notificationType: 'MARKETING',
          channel: 'EMAIL',
          enabled: true,
        },
        {
          organizationId: 'org_pusq',
          notificationType: 'TRANSACTIONAL',
          channel: 'EMAIL',
          enabled: true,
        },
      ])

      const req = new NextRequest('http://localhost:4000/api/customer/account')
      const resp = await getAccount(req)
      expect(resp.status).toBe(200)

      const json = await resp.json()
      expect(json.success).toBe(true)
      expect(json.data.user.firstName).toBe('Anh')
      expect(json.data.user.lastName).toBe('Tuan')
      expect(json.data.user.email).toBe('chinesegirl78@gmail.com')
      expect(json.data.user.twoFactorEnabled).toBe(false)

      // Parent accounts
      expect(json.data.parentAccounts).toHaveLength(1)
      expect(json.data.parentAccounts[0].name).toBe('Duong trinh')
      expect(json.data.parentAccounts[0].email).toBe('duongtm69@hotmail.com')

      // Host settings & notification
      expect(json.data.feedNotification).toBe(true)
      expect(json.data.hosts).toHaveLength(1)
      expect(json.data.hosts[0].name).toBe('PUSQ')
      expect(json.data.hosts[0].marketingEnabled).toBe(true)
      expect(json.data.hosts[0].transactionalEnabled).toBe(true)

      // Open member accounts
      expect(json.data.openMemberAccounts).toHaveLength(1)
      expect(json.data.openMemberAccounts[0].name).toBe('PUSQ')
    })
  })

  describe('2. PATCH /api/customer/account/general', () => {
    it('updates user name, customer profiles, and sets persistent locale cookies', async () => {
      dbMock.user.update.mockResolvedValueOnce({
        id: 'usr_stuvin_cust',
        name: 'Duong Trinh',
        email: 'chinesegirl78@gmail.com',
        image: null,
      })
      dbMock.customerProfile.updateMany.mockResolvedValueOnce({ count: 1 })

      const req = new NextRequest('http://localhost:4000/api/customer/account/general', {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: 'Duong',
          lastName: 'Trinh',
          dateFormat: 'en',
          language: 'vi',
        }),
      })

      const resp = await patchGeneral(req)
      expect(resp.status).toBe(200)

      const json = await resp.json()
      expect(json.success).toBe(true)
      expect(json.data.firstName).toBe('Duong')
      expect(json.data.lastName).toBe('Trinh')

      expect(dbMock.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'usr_stuvin_cust' },
          data: { name: 'Duong Trinh' },
        }),
      )
      expect(dbMock.customerProfile.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'usr_stuvin_cust' },
          data: { fullName: 'Duong Trinh' },
        }),
      )
    })
  })

  describe('3. PUT /api/customer/account/notifications', () => {
    it('updates feed notification toggle', async () => {
      dbMock.userNotificationPreference.upsert.mockResolvedValueOnce({})

      const req = new NextRequest('http://localhost:4000/api/customer/account/notifications', {
        method: 'PUT',
        body: JSON.stringify({
          feedNotification: false,
        }),
      })

      const resp = await putNotifications(req)
      expect(resp.status).toBe(200)
      const json = await resp.json()
      expect(json.success).toBe(true)

      expect(dbMock.accountNotificationSettings.upsert).toHaveBeenCalledWith({
        where: { userId: 'usr_stuvin_cust' }, update: { feedEmailEnabled: false },
        create: { userId: 'usr_stuvin_cust', feedEmailEnabled: false },
      })
      expect(dbMock.userNotificationPreference.upsert).not.toHaveBeenCalled()
    })

    it('updates host marketing notification toggle', async () => {
      dbMock.userNotificationPreference.upsert.mockResolvedValueOnce({})

      const req = new NextRequest('http://localhost:4000/api/customer/account/notifications', {
        method: 'PUT',
        body: JSON.stringify({
          organizationId: 'org_pusq',
          notificationType: 'MARKETING',
          enabled: false,
        }),
      })

      const resp = await putNotifications(req)
      expect(resp.status).toBe(200)
      const json = await resp.json()
      expect(json.success).toBe(true)

      expect(dbMock.userNotificationPreference.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            organizationId_userId_notificationType_channel: {
              organizationId: 'org_pusq',
              userId: 'usr_stuvin_cust',
              notificationType: 'MARKETING',
              channel: 'EMAIL',
            },
          },
          update: { enabled: false },
        }),
      )
    })
  })

  describe('4. POST /api/customer/account/reset-password', () => {
    it('delegates only the authenticated account to the atomic issuer without returning credentials', async () => {
      vi.stubEnv('BETTER_AUTH_URL', 'http://localhost:4000')
      resetIssuerRequest.mockResolvedValueOnce({ outcome: 'QUEUED', dispatchId: 'unit-command' })

      const req = new NextRequest('http://localhost:4000/api/customer/account/reset-password', {
        method: 'POST',
      })

      const resp = await postResetPassword(req)
      expect(resp.status).toBe(200)
      const json = await resp.json()
      expect(json.success).toBe(true)
      expect(json.message).toContain('Hướng dẫn đặt lại mật khẩu')
      expect(json).not.toHaveProperty('resetUrl')
      expect(json).not.toHaveProperty('token')

      expect(resetIssuerRequest).toHaveBeenCalledWith(
        { kind: 'ACCOUNT', userId: sessionMock.user.id },
        'local-unattributed',
      )
      vi.unstubAllEnvs()
    })
  })

  describe('5. POST /api/customer/account/delete', () => {
    it('blocks deletion when user still has active open member accounts', async () => {
      dbMock.customerProfile.findMany.mockResolvedValueOnce([
        { id: 'cp_1', organization: { id: 'org_pusq', name: 'PUSQ' } },
      ])
      dbMock.membership.findMany.mockResolvedValueOnce([])

      const req = new NextRequest('http://localhost:4000/api/customer/account/delete', {
        method: 'POST',
      })

      const resp = await postDeleteAccount(req)
      expect(resp.status).toBe(400)
      const json = await resp.json()
      expect(json.hasOpenAccounts).toBe(true)
      expect(json.openCount).toBe(1)
      expect(json.error).toContain('You still have active member accounts open with hosts')
    })

    it('allows deletion when user has zero active member accounts', async () => {
      dbMock.customerProfile.findMany.mockResolvedValueOnce([])
      dbMock.membership.findMany.mockResolvedValueOnce([])
      dbMock.user.update.mockResolvedValueOnce({ id: 'usr_stuvin_cust' })

      const req = new NextRequest('http://localhost:4000/api/customer/account/delete', {
        method: 'POST',
      })

      const resp = await postDeleteAccount(req)
      expect(resp.status).toBe(200)
      const json = await resp.json()
      expect(json.success).toBe(true)
      expect(json.message).toBe('Account deleted successfully')
    })
  })
})
