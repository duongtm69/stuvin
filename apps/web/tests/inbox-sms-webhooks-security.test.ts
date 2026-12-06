import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { generateKeyPairSync, sign } from 'node:crypto'

const telnyxKeys = generateKeyPairSync('ed25519')
const telnyxPublicKey = telnyxKeys.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')

const { dbMock } = vi.hoisted(() => {
  const db = {
    orgMessagingConfig: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    inboxMessage: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    inboxConversation: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    inboxParticipant: {
      create: vi.fn(),
    },
    customerProfile: {
      findFirst: vi.fn(),
    },
    lead: {
      findFirst: vi.fn(),
    },
  }
  db.orgMessagingConfig.findMany.mockImplementation(async () => {
    const config = await db.orgMessagingConfig.findFirst()
    return config ? [config] : []
  })
  return {
    dbMock: db,
    processInboundSmsMock: vi.fn().mockResolvedValue({ success: true, conversationId: 'conv_123' }),
  }
})

vi.mock('@stuvin/db', () => ({
  prisma: dbMock,
  platformPrisma: dbMock,
  withTenantContext: vi.fn(async (_organizationId: string, fn: (tx: typeof dbMock) => Promise<unknown>) => fn(dbMock)),
}))

vi.mock('@stuvin/inbox', () => ({
  decryptField: vi.fn((val: string) => `decrypted_${val}`),
}))

describe('MSG-R0-002: Fail-Closed SMS Webhook Security', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Telnyx Inbound Webhook', () => {
    it('rejects an ambiguous studio number before accepting any message', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/telnyx/route')
      dbMock.orgMessagingConfig.findMany.mockResolvedValueOnce([
        { organizationId: 'studio_a', telnyxPhoneNumber: '+15551234567', telnyxEnabled: true },
        { organizationId: 'studio_b', telnyxPhoneNumber: '+15551234567', telnyxEnabled: true },
      ])
      const res = await POST(new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        body: JSON.stringify({ data: { payload: {
          to: [{ phone_number: '+15551234567' }],
          from: { phone_number: '+15559876543' },
          text: 'Ambiguous recipient',
          id: 'msg_ambiguous',
        } } }),
      }))
      expect(res.status).toBe(409)
      expect(dbMock.inboxMessage.create).not.toHaveBeenCalled()
    })

    it('rejects with 401 when telnyxWebhookSecret is missing (fail-closed)', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/telnyx/route')

      // Config exists with telnyxEnabled = true, but secret is NULL/empty
      dbMock.orgMessagingConfig.findFirst.mockResolvedValue({
        organizationId: 'org_telnyx_1',
        telnyxPhoneNumber: '+15551234567',
        telnyxEnabled: true,
        telnyxWebhookSecret: null, // MISSING SECRET
      })

      const payload = {
        data: {
          payload: {
            to: [{ phone_number: '+15551234567' }],
            from: { phone_number: '+15559876543' },
            text: 'Malicious forged inbound SMS',
            id: 'msg_telnyx_fake_1',
          },
        },
      }

      const req = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        body: JSON.stringify(payload),
      })

      const res = await POST(req)
      expect(res.status).toBe(401)
      const json = await res.json()
      expect(json.error).toMatch(/public key|config/i)
    })

    it('rejects with 401 when signature header is missing or signature mismatch', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/telnyx/route')

      dbMock.orgMessagingConfig.findFirst.mockResolvedValue({
        organizationId: 'org_telnyx_1',
        telnyxPhoneNumber: '+15551234567',
        telnyxEnabled: true,
        telnyxWebhookSecret: telnyxPublicKey,
      })

      const payload = {
        data: {
          payload: {
            to: [{ phone_number: '+15551234567' }],
            from: { phone_number: '+15559876543' },
            text: 'Hello studio',
            id: 'msg_telnyx_valid_1',
          },
        },
      }

      const req = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: {
          'telnyx-signature-ed25519': 'invalid_signature_hex',
          'telnyx-timestamp': '1700000000',
        },
      })

      const res = await POST(req)
      expect(res.status).toBe(401)
      expect(dbMock.inboxMessage.create).not.toHaveBeenCalled()
      expect(dbMock.inboxConversation.update).not.toHaveBeenCalled()
    })

    it('accepts valid Telnyx signature and rejects if payload modified after signing', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/telnyx/route')
      dbMock.orgMessagingConfig.findFirst.mockResolvedValue({
        organizationId: 'org_telnyx_1',
        telnyxPhoneNumber: '+15551234567',
        telnyxEnabled: true,
        telnyxWebhookSecret: telnyxPublicKey,
      })

      const payload = {
        data: {
          payload: {
            to: [{ phone_number: '+15551234567' }],
            from: { phone_number: '+15559876543' },
            text: 'Original verified text',
            id: 'msg_telnyx_valid_1',
          },
        },
      }
      const rawBody = JSON.stringify(payload)
      const timestamp = `${Math.floor(Date.now() / 1000)}`
      const validSig = sign(null, Buffer.from(`${timestamp}|${rawBody}`), telnyxKeys.privateKey).toString('base64')

      // 1. Valid request
      const reqValid = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        body: rawBody,
        headers: {
          'telnyx-signature-ed25519': validSig,
          'telnyx-timestamp': timestamp,
        },
      })
      const resValid = await POST(reqValid)
      expect(resValid.status).toBe(200)

      // 2. Tampered payload with same signature
      const tamperedBody = JSON.stringify({
        ...payload,
        data: { payload: { ...payload.data.payload, text: 'Tampered malicious payload' } },
      })
      const reqTampered = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        body: tamperedBody,
        headers: {
          'telnyx-signature-ed25519': validSig,
          'telnyx-timestamp': timestamp,
        },
      })
      const resTampered = await POST(reqTampered)
      expect(resTampered.status).toBe(401)

      // The signature is valid for this body, but a delayed delivery must fail.
      const expiredTimestamp = `${Math.floor(Date.now() / 1000) - 301}`
      const expiredSig = sign(null, Buffer.from(`${expiredTimestamp}|${rawBody}`), telnyxKeys.privateKey).toString('base64')
      const reqExpired = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        body: rawBody,
        headers: {
          'telnyx-signature-ed25519': expiredSig,
          'telnyx-timestamp': expiredTimestamp,
        },
      })
      const resExpired = await POST(reqExpired)
      expect(resExpired.status).toBe(401)
    })
  })

  describe('Twilio Inbound Webhook', () => {
    it('rejects an ambiguous studio number before accepting any message', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/twilio/route')
      dbMock.orgMessagingConfig.findMany.mockResolvedValueOnce([
        { organizationId: 'studio_a', twilioPhoneNumber: '+15551234567', twilioEnabled: true },
        { organizationId: 'studio_b', twilioPhoneNumber: '+15551234567', twilioEnabled: true },
      ])
      const res = await POST(new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/twilio', {
        method: 'POST',
        body: new URLSearchParams({ From: '+15559876543', To: '+15551234567', Body: 'Ambiguous recipient', MessageSid: 'SM_ambiguous' }).toString(),
      }))
      expect(res.status).toBe(409)
      expect(dbMock.inboxMessage.create).not.toHaveBeenCalled()
    })

    it('rejects with 401 when twilioAuthTokenEnc is missing (fail-closed)', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/twilio/route')

      // Config exists with twilioEnabled = true, but auth token is NULL/empty
      dbMock.orgMessagingConfig.findFirst.mockResolvedValue({
        organizationId: 'org_twilio_1',
        twilioPhoneNumber: '+15551234567',
        twilioEnabled: true,
        twilioAuthTokenEnc: null, // MISSING TOKEN
      })

      const formData = new URLSearchParams({
        From: '+15559876543',
        To: '+15551234567',
        Body: 'Forged Twilio message',
        MessageSid: 'SM_fake_sid_1',
      }).toString()

      const req = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/twilio', {
        method: 'POST',
        body: formData,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      })

      const res = await POST(req)
      expect(res.status).toBe(401)
      const json = await res.json()
      expect(json.error).toMatch(/webhook.*auth|config/i)
      expect(dbMock.inboxMessage.create).not.toHaveBeenCalled()
    })

    it('rejects with 401 when twilio signature is invalid', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/twilio/route')

      dbMock.orgMessagingConfig.findFirst.mockResolvedValue({
        organizationId: 'org_twilio_1',
        twilioPhoneNumber: '+15551234567',
        twilioEnabled: true,
        twilioAuthTokenEnc: 'enc_secret_token',
      })

      const formData = new URLSearchParams({
        From: '+15559876543',
        To: '+15551234567',
        Body: 'Customer message',
        MessageSid: 'SM_real_sid_1',
      }).toString()

      const req = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/twilio', {
        method: 'POST',
        body: formData,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'x-twilio-signature': 'invalid_signature_base64',
        },
      })

      const res = await POST(req)
      expect(res.status).toBe(401)
      const json = await res.json()
      expect(json.error).toMatch(/signature/i)
      expect(dbMock.inboxMessage.create).not.toHaveBeenCalled()
    })

    it('accepts valid Twilio signature and rejects tampered params', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/twilio/route')
      const { createHmac } = await import('crypto')

      const rawAuthToken = 'decrypted_my_twilio_token'
      dbMock.orgMessagingConfig.findFirst.mockResolvedValue({
        organizationId: 'org_twilio_1',
        twilioPhoneNumber: '+15551234567',
        twilioEnabled: true,
        twilioAuthTokenEnc: 'my_twilio_token',
      })

      const url = 'http://localhost:4000/api/webhooks/inbox/sms/twilio'
      const paramsObj = {
        Body: 'Authentic customer SMS',
        From: '+15559876543',
        MessageSid: 'SM_authentic_sid',
        To: '+15551234567',
      }
      const sortedKeys = Object.keys(paramsObj).sort()
      const paramsStr = sortedKeys.map((k) => `${k}${(paramsObj as any)[k]}`).join('')
      const validTwilioSig = createHmac('sha1', rawAuthToken)
        .update(`${url}${paramsStr}`)
        .digest('base64')

      // 1. Valid request
      const reqValid = new NextRequest(url, {
        method: 'POST',
        body: new URLSearchParams(paramsObj).toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'x-twilio-signature': validTwilioSig,
        },
      })
      const resValid = await POST(reqValid)
      expect(resValid.status).toBe(200)

      // 2. Tampered Body param
      const tamperedParams = { ...paramsObj, Body: 'Altered text by attacker' }
      const reqTampered = new NextRequest(url, {
        method: 'POST',
        body: new URLSearchParams(tamperedParams).toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'x-twilio-signature': validTwilioSig,
        },
      })
      const resTampered = await POST(reqTampered)
      expect(resTampered.status).toBe(401)
    })
  })
})
