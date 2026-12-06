/**
 * apps/web/app/api/messaging-config/route.ts
 *
 * GET  — Lấy cấu hình messaging provider của org hiện tại (keys đã được mask)
 * PUT  — Cập nhật cấu hình (keys mới sẽ được mã hóa trước khi lưu)
 */

import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { platformPrisma as prisma } from '@stuvin/db'
import { encryptField, decryptField } from '@stuvin/inbox'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'
import { isTelnyxPublicKey } from '@/lib/telnyx-webhook-signature'

export const runtime = 'nodejs'

// Mask sensitive field: chỉ hiện 4 ký tự cuối
function maskSecret(value: string | null | undefined): string | null {
  if (!value) return null
  const decrypted = decryptField(value)
  if (!decrypted) return null
  return `••••••${decrypted.slice(-4)}`
}

export async function GET(_req: NextRequest) {
  void _req
  try {
    const { organizationId } = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await requirePermission(session.user.id, organizationId, 'org.settings.read')

    const config = await prisma.orgMessagingConfig.findUnique({
      where: { organizationId },
    })

    if (!config) {
      return NextResponse.json({
        exists: false,
        routingStrategy: 'AUTO',
        telnyx: { enabled: false },
        twilio: { enabled: false },
        androidGw: { enabled: false },
        zalo: { enabled: false },
      })
    }

    // Trả về config với keys đã được mask
    return NextResponse.json({
      exists: true,
      routingStrategy: config.routingStrategy,
      telnyx: {
        enabled: config.telnyxEnabled,
        apiKey: maskSecret(config.telnyxApiKeyEnc),
        phoneNumber: config.telnyxPhoneNumber,
        webhookPublicKey: isTelnyxPublicKey(config.telnyxWebhookSecret) ? config.telnyxWebhookSecret : null,
      },
      twilio: {
        enabled: config.twilioEnabled,
        accountSid: config.twilioAccountSid,
        authToken: maskSecret(config.twilioAuthTokenEnc),
        phoneNumber: config.twilioPhoneNumber,
        webhookSecret: maskSecret(config.twilioWebhookSecret),
      },
      androidGw: {
        enabled: config.androidGwEnabled,
        url: config.androidGwUrl,
        apiKey: maskSecret(config.androidGwApiKeyEnc),
        phoneNumber: config.androidGwPhoneNumber,
      },
      zalo: {
        enabled: config.zaloEnabled,
        oaId: config.zaloOaId,
        appId: config.zaloAppId,
        appSecret: maskSecret(config.zaloAppSecretEnc),
        tokenExpiresAt: config.zaloTokenExpiresAt?.toISOString() ?? null,
        hasAccessToken: !!config.zaloAccessTokenEnc,
        webhookSecret: maskSecret(config.zaloWebhookSecret),
      },
      updatedAt: config.updatedAt.toISOString(),
    })
  } catch (err) {
    return handleApiError(err)
  }
}

interface MessagingConfigUpdateBody {
  routingStrategy?: string
  telnyx?: {
    enabled?: boolean
    apiKey?: string          // Nếu chuỗi bắt đầu bằng "••" → không thay đổi
    phoneNumber?: string
    webhookPublicKey?: string
    webhookSecret?: string // Legacy request field; value must still be a Telnyx public key.
  }
  twilio?: {
    enabled?: boolean
    accountSid?: string
    authToken?: string
    phoneNumber?: string
    webhookSecret?: string
  }
  androidGw?: {
    enabled?: boolean
    url?: string
    apiKey?: string
    phoneNumber?: string
  }
  zalo?: {
    enabled?: boolean
    oaId?: string
    appId?: string
    appSecret?: string
    accessToken?: string
    refreshToken?: string
    webhookSecret?: string
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { organizationId } = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await requirePermission(session.user.id, organizationId, 'org.settings.write')

    const body = (await req.json()) as MessagingConfigUpdateBody

    // Helper: chỉ mã hóa nếu là giá trị mới (không bắt đầu bằng "••")
    const maybeEncrypt = (
      newValue: string | undefined,
    ): string | undefined => {
      if (!newValue) return undefined                   // Không truyền → giữ nguyên
      if (newValue.startsWith('••')) return undefined   // Masked value → giữ nguyên
      return encryptField(newValue)
    }

    const updateData: Record<string, unknown> = {
      ...(session.user ? { updatedByUserId: (session.user as { id?: string }).id ?? null } : {}),
    }

    if (body.routingStrategy) {
      updateData['routingStrategy'] = body.routingStrategy
    }

    // Telnyx
    if (body.telnyx) {
      const t = body.telnyx
      if (t.enabled !== undefined) updateData.telnyxEnabled = t.enabled
      if (t.phoneNumber !== undefined) updateData.telnyxPhoneNumber = t.phoneNumber || null
      const webhookPublicKey = t.webhookPublicKey ?? t.webhookSecret
      if (webhookPublicKey !== undefined) {
        if (webhookPublicKey && !isTelnyxPublicKey(webhookPublicKey)) {
          return NextResponse.json({ error: 'Telnyx public key must be a 32-byte base64 Ed25519 key' }, { status: 400 })
        }
        updateData.telnyxWebhookSecret = webhookPublicKey || null
      }
      const encKey = maybeEncrypt(t.apiKey)
      if (encKey !== undefined) updateData.telnyxApiKeyEnc = encKey
    }

    // Twilio
    if (body.twilio) {
      const tw = body.twilio
      if (tw.enabled !== undefined) updateData.twilioEnabled = tw.enabled
      if (tw.accountSid !== undefined) updateData.twilioAccountSid = tw.accountSid || null
      if (tw.phoneNumber !== undefined) updateData.twilioPhoneNumber = tw.phoneNumber || null
      if (tw.webhookSecret !== undefined && !tw.webhookSecret.startsWith('••')) {
        updateData.twilioWebhookSecret = tw.webhookSecret || null
      }
      const encAuth = maybeEncrypt(tw.authToken)
      if (encAuth !== undefined) updateData.twilioAuthTokenEnc = encAuth
    }

    // Android Gateway
    if (body.androidGw) {
      const ag = body.androidGw
      if (ag.enabled !== undefined) updateData.androidGwEnabled = ag.enabled
      if (ag.url !== undefined) updateData.androidGwUrl = ag.url || null
      if (ag.phoneNumber !== undefined) updateData.androidGwPhoneNumber = ag.phoneNumber || null
      const encKey = maybeEncrypt(ag.apiKey)
      if (encKey !== undefined) updateData.androidGwApiKeyEnc = encKey
    }

    // Zalo OA
    if (body.zalo) {
      const z = body.zalo
      if (z.enabled !== undefined) updateData.zaloEnabled = z.enabled
      if (z.oaId !== undefined) updateData.zaloOaId = z.oaId || null
      if (z.appId !== undefined) updateData.zaloAppId = z.appId || null
      if (z.webhookSecret !== undefined && !z.webhookSecret.startsWith('••')) {
        updateData.zaloWebhookSecret = z.webhookSecret || null
      }
      const encSecret = maybeEncrypt(z.appSecret)
      if (encSecret !== undefined) updateData.zaloAppSecretEnc = encSecret
      const encAccess = maybeEncrypt(z.accessToken)
      if (encAccess !== undefined) updateData.zaloAccessTokenEnc = encAccess
      const encRefresh = maybeEncrypt(z.refreshToken)
      if (encRefresh !== undefined) updateData.zaloRefreshTokenEnc = encRefresh
    }

    const updated = await prisma.orgMessagingConfig.upsert({
      where: { organizationId },
      create: {
        organizationId,
        ...updateData,
      },
      update: updateData,
    })

    return NextResponse.json({ success: true, updatedAt: updated.updatedAt.toISOString() })
  } catch (err) {
    return handleApiError(err)
  }
}
