import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

let mockCheckRateLimitResult = true
let mockVerificationRecord: { id: string; value: string; createdAt: Date } | null = null
let mockCreatedVerification: { identifier: string; value: string } | null = null
const mockDeleteVerification = vi.fn(async () => undefined)
const mockDeleteManyVerification = vi.fn(async () => ({ count: 0 }))

vi.mock('@stuvin/redis', () => ({
  checkRateLimit: vi.fn(async () => mockCheckRateLimitResult),
}))

vi.mock('@stuvin/notification', () => ({
  renderStuvinEmail: vi.fn(() => ({
    subject: 'STUVIN Verification Code',
    html: '<p>Code</p>',
    text: 'Code',
  })),
}))

vi.mock('@stuvin/db', () => ({
  prisma: {
    verification: {
      findFirst: vi.fn(async () => mockVerificationRecord),
      deleteMany: mockDeleteManyVerification,
      create: vi.fn(async ({ data }: { data: { identifier: string; value: string } }) => {
        mockCreatedVerification = data
        return { id: 'ver_1', ...data }
      }),
      delete: mockDeleteVerification,
    },
  },
}))

describe('Auth Signup OTP Security Hardening', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv }
    mockCheckRateLimitResult = true
    mockVerificationRecord = null
    mockCreatedVerification = null
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    vi.restoreAllMocks()
  })

  it('generates a 5-digit OTP and never logs OTP or email in production', async () => {
    ;(process.env as Record<string, string | undefined>).NODE_ENV = 'production'
    delete process.env.RESEND_API_KEY
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    const { POST } = await import('../app/api/auth/send-verification-code/route')
    const req = new NextRequest('http://localhost:4000/api/auth/send-verification-code', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'founder@example.invalid', locale: 'vi' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(mockCreatedVerification?.value).toMatch(/^\d{5}$/)
    expect(logSpy).not.toHaveBeenCalled()
  })

  it('enforces per-email rate limiting (429) on OTP verification', async () => {
    mockCheckRateLimitResult = false

    const { POST } = await import('../app/api/auth/verify-code/route')
    const req = new NextRequest('http://localhost:4000/api/auth/verify-code', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'founder@example.invalid', code: '12345' }),
    })

    const res = await POST(req)
    expect(res.status).toBe(429)
  })

  it('verifies matching OTP with constant-time comparison and deletes record once used', async () => {
    mockVerificationRecord = {
      id: 'ver_abc',
      value: '54321',
      createdAt: new Date(),
    }

    const { POST } = await import('../app/api/auth/verify-code/route')

    const wrongRes = await POST(
      new NextRequest('http://localhost:4000/api/auth/verify-code', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'founder@example.invalid', code: '99999' }),
      }),
    )
    expect(wrongRes.status).toBe(400)
    expect(mockDeleteVerification).not.toHaveBeenCalled()

    const okRes = await POST(
      new NextRequest('http://localhost:4000/api/auth/verify-code', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'founder@example.invalid', code: '54321' }),
      }),
    )
    expect(okRes.status).toBe(200)
    const body = await okRes.json()
    expect(body.verified).toBe(true)
    expect(mockDeleteVerification).toHaveBeenCalledWith({ where: { id: 'ver_abc' } })
  })
})
