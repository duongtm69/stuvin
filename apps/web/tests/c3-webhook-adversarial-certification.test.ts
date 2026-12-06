import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { createHmac, generateKeyPairSync, sign } from 'crypto'

const telnyxKeys = generateKeyPairSync('ed25519')
const telnyxPublicKey = telnyxKeys.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')

const { dbMock, processInboundSmsCalls } = vi.hoisted(() => {
  const calls: any[] = []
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
  return { dbMock: db, processInboundSmsCalls: calls }
})

vi.mock('@stuvin/db', () => ({
  prisma: dbMock,
  platformPrisma: dbMock,
  withTenantContext: vi.fn(async (_organizationId: string, fn: (tx: typeof dbMock) => Promise<unknown>) => fn(dbMock)),
}))

vi.mock('@stuvin/inbox', () => ({
  decryptField: vi.fn((val: string) => `decrypted_${val}`),
}))

describe('Phase C3: Webhook Adversarial Certification (Twilio & Telnyx)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    processInboundSmsCalls.length = 0
  })

  describe('Telnyx Inbound Webhook Adversarial Suite', () => {
    const orgConfig = {
      organizationId: 'org_telnyx_cert',
      telnyxPhoneNumber: '+15550001111',
      telnyxEnabled: true,
      telnyxWebhookSecret: telnyxPublicKey,
    }

    it('rejects malformed signatures, empty signatures, and whitespace signatures', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/telnyx/route')

      dbMock.orgMessagingConfig.findFirst.mockResolvedValue(orgConfig)

      const payload = {
        data: {
          payload: {
            to: [{ phone_number: '+15550001111' }],
            from: { phone_number: '+15559998888' },
            text: 'Malformed sig attempt',
            id: 'msg_malformed_1',
          },
        },
      }

      const malformedSignatures = ['', '   ', 'invalid-hex-characters!@#$', 'short']

      for (const badSig of malformedSignatures) {
        const req = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/telnyx', {
          method: 'POST',
          body: JSON.stringify(payload),
          headers: {
            'telnyx-signature-ed25519': badSig,
            'telnyx-timestamp': `${Math.floor(Date.now() / 1000)}`,
          },
        })

        const res = await POST(req)
        expect(res.status).toBe(401)
        expect(dbMock.inboxMessage.create).not.toHaveBeenCalled()
        expect(dbMock.inboxConversation.update).not.toHaveBeenCalled()
      }
    })

    it('deduplicates duplicate delivery with same providerMessageId without side effects', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/telnyx/route')

      dbMock.orgMessagingConfig.findFirst.mockResolvedValue(orgConfig)

      // Existing message found in database with this providerMessageId
      dbMock.inboxMessage.findFirst.mockResolvedValue({
        id: 'msg_already_processed_1',
        organizationId: 'org_telnyx_cert',
      })

      const payload = {
        data: {
          payload: {
            to: [{ phone_number: '+15550001111' }],
            from: { phone_number: '+15559998888' },
            text: 'Duplicate delivery replay',
            id: 'msg_telnyx_dup_1',
          },
        },
      }
      const rawBody = JSON.stringify(payload)
      const timestamp = `${Math.floor(Date.now() / 1000)}`
      const validSig = sign(null, Buffer.from(`${timestamp}|${rawBody}`), telnyxKeys.privateKey).toString('base64')

      const req = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        body: rawBody,
        headers: {
          'telnyx-signature-ed25519': validSig,
          'telnyx-timestamp': timestamp,
        },
      })

      const res = await POST(req)
      expect(res.status).toBe(200)

      // Deduplication prevents creating another InboxMessage
      expect(dbMock.inboxMessage.create).not.toHaveBeenCalled()
    })
  })

  describe('Twilio Inbound Webhook Adversarial Suite', () => {
    const rawToken = 'decrypted_twilio_token_prod_456'
    const orgConfig = {
      organizationId: 'org_twilio_cert',
      twilioPhoneNumber: '+15550002222',
      twilioEnabled: true,
      twilioAuthTokenEnc: 'twilio_token_prod_456',
    }

    it('rejects request when signed for wrong URL/path (MITM URL rewrite)', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/twilio/route')

      dbMock.orgMessagingConfig.findFirst.mockResolvedValue(orgConfig)

      const legitimateUrl = 'https://studio.stuvin.com/api/webhooks/inbox/sms/twilio'
      const spoofedUrl = 'http://localhost:4000/api/webhooks/inbox/sms/twilio'

      const paramsObj = {
        Body: 'Hi studio',
        From: '+15559998888',
        MessageSid: 'SM_url_spoof_1',
        To: '+15550002222',
      }
      const sortedKeys = Object.keys(paramsObj).sort()
      const paramsStr = sortedKeys.map((k) => `${k}${(paramsObj as any)[k]}`).join('')

      // Signature created for legitimateUrl
      const sigForLegitUrl = createHmac('sha1', rawToken)
        .update(`${legitimateUrl}${paramsStr}`)
        .digest('base64')

      // But incoming request arrives at spoofedUrl
      const req = new NextRequest(spoofedUrl, {
        method: 'POST',
        body: new URLSearchParams(paramsObj).toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'x-twilio-signature': sigForLegitUrl,
        },
      })

      const res = await POST(req)
      expect(res.status).toBe(401)
      expect(dbMock.inboxMessage.create).not.toHaveBeenCalled()
    })

    it('proves rejected Twilio requests create 0 InboxMessage, 0 conversation updates, 0 delivery side effects', async () => {
      const { POST } = await import('@/app/api/webhooks/inbox/sms/twilio/route')

      dbMock.orgMessagingConfig.findFirst.mockResolvedValue(orgConfig)

      const badReq = new NextRequest('http://localhost:4000/api/webhooks/inbox/sms/twilio', {
        method: 'POST',
        body: new URLSearchParams({
          From: '+15559998888',
          To: '+15550002222',
          Body: 'Forged text',
          MessageSid: 'SM_forged_999',
        }).toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'x-twilio-signature': 'totally_invalid_signature',
        },
      })

      const res = await POST(badReq)
      expect(res.status).toBe(401)

      expect(dbMock.inboxMessage.create).not.toHaveBeenCalled()
      expect(dbMock.inboxConversation.create).not.toHaveBeenCalled()
      expect(dbMock.inboxConversation.update).not.toHaveBeenCalled()
      expect(dbMock.inboxParticipant.create).not.toHaveBeenCalled()
    })
  })
})
