/**
 * apps/web/app/api/messaging-config/status/route.ts
 *
 * GET — Kiểm tra trạng thái kết nối thực của từng provider
 * Không gửi tin nhắn — chỉ ping API để kiểm tra credentials hợp lệ
 */

import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { platformPrisma as prisma } from '@stuvin/db'
import { decryptField, AndroidGatewayProvider, ZaloOaProvider } from '@stuvin/inbox'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'
import { isTelnyxPublicKey } from '@/lib/telnyx-webhook-signature'

export const runtime = 'nodejs'

interface ProviderStatus {
  enabled: boolean
  configured: boolean
  status: 'CONNECTED' | 'ERROR' | 'NOT_CONFIGURED' | 'DISABLED'
  detail?: string
  checkedAt?: string
  // Android specific
  battery?: number
  signal?: number
  carrier?: string
  // Zalo specific
  followerCount?: number
  oaName?: string
  tokenExpiresAt?: string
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
        telnyx: { enabled: false, configured: false, status: 'NOT_CONFIGURED' },
        twilio: { enabled: false, configured: false, status: 'NOT_CONFIGURED' },
        androidGw: { enabled: false, configured: false, status: 'NOT_CONFIGURED' },
        zalo: { enabled: false, configured: false, status: 'NOT_CONFIGURED' },
      })
    }

    const now = new Date().toISOString()

    // Kiểm tra tất cả providers song song
    const [telnyxStatus, twilioStatus, androidStatus, zaloStatus] = await Promise.all([
      // Telnyx: ping balance API
      checkTelnyx(config.telnyxEnabled, config.telnyxApiKeyEnc, config.telnyxWebhookSecret, now),
      // Twilio: ping account API
      checkTwilio(config.twilioEnabled, config.twilioAccountSid, config.twilioAuthTokenEnc, now),
      // Android: health check endpoint
      checkAndroid(config.androidGwEnabled, config.androidGwUrl, config.androidGwApiKeyEnc, now),
      // Zalo: getoa API
      checkZalo(config.zaloEnabled, config.zaloOaId, config.zaloAccessTokenEnc, config.zaloTokenExpiresAt, now),
    ])

    return NextResponse.json({
      telnyx: telnyxStatus,
      twilio: twilioStatus,
      androidGw: androidStatus,
      zalo: zaloStatus,
    })
  } catch (err) {
    return handleApiError(err)
  }
}

async function checkTelnyx(
  enabled: boolean,
  apiKeyEnc: string | null,
  webhookPublicKey: string | null,
  now: string,
): Promise<ProviderStatus> {
  if (!enabled) return { enabled: false, configured: !!apiKeyEnc && isTelnyxPublicKey(webhookPublicKey), status: 'DISABLED' }
  if (!apiKeyEnc) return { enabled: true, configured: false, status: 'NOT_CONFIGURED' }
  if (!isTelnyxPublicKey(webhookPublicKey)) {
    return { enabled: true, configured: false, status: 'NOT_CONFIGURED', detail: 'Thiếu Webhook Signing Public Key của Telnyx', checkedAt: now }
  }

  try {
    const apiKey = decryptField(apiKeyEnc)
    const res = await fetch('https://api.telnyx.com/v2/balance', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5000),
    })
    if (res.ok) {
      const data = (await res.json()) as { data?: { available_credit?: string } }
      const balance = data.data?.available_credit
      return {
        enabled: true,
        configured: true,
        status: 'CONNECTED',
        detail: balance ? `Số dư: $${parseFloat(balance).toFixed(2)}` : 'Đã kết nối',
        checkedAt: now,
      }
    }
    return { enabled: true, configured: true, status: 'ERROR', detail: `HTTP ${res.status}`, checkedAt: now }
  } catch (err) {
    return { enabled: true, configured: true, status: 'ERROR', detail: String(err), checkedAt: now }
  }
}

async function checkTwilio(
  enabled: boolean,
  accountSid: string | null,
  authTokenEnc: string | null,
  now: string,
): Promise<ProviderStatus> {
  if (!enabled) return { enabled: false, configured: !!(accountSid && authTokenEnc), status: 'DISABLED' }
  if (!accountSid || !authTokenEnc) return { enabled: true, configured: false, status: 'NOT_CONFIGURED' }

  try {
    const authToken = decryptField(authTokenEnc)
    const credentials = Buffer.from(`${accountSid}:${authToken}`).toString('base64')
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}.json`, {
      headers: { Authorization: `Basic ${credentials}` },
      signal: AbortSignal.timeout(5000),
    })
    if (res.ok) {
      const data = (await res.json()) as { friendly_name?: string; status?: string }
      return {
        enabled: true,
        configured: true,
        status: 'CONNECTED',
        detail: data.friendly_name ?? 'Đã kết nối',
        checkedAt: now,
      }
    }
    return { enabled: true, configured: true, status: 'ERROR', detail: `HTTP ${res.status}`, checkedAt: now }
  } catch (err) {
    return { enabled: true, configured: true, status: 'ERROR', detail: String(err), checkedAt: now }
  }
}

async function checkAndroid(
  enabled: boolean,
  url: string | null,
  apiKeyEnc: string | null,
  now: string,
): Promise<ProviderStatus> {
  if (!enabled) return { enabled: false, configured: !!(url && apiKeyEnc), status: 'DISABLED' }
  if (!url || !apiKeyEnc) return { enabled: true, configured: false, status: 'NOT_CONFIGURED' }

  try {
    const apiKey = decryptField(apiKeyEnc)
    const provider = new AndroidGatewayProvider(url, apiKey)
    const health = await provider.checkHealth()
    if (health.isOnline) {
      return {
        enabled: true,
        configured: true,
        status: 'CONNECTED' as const,
        detail: `Pin: ${health.battery ?? '?'}% · Sóng: ${health.signal ?? '?'}/5 · ${health.carrier ?? 'N/A'}`,
        ...(health.battery !== undefined ? { battery: health.battery } : {}),
        ...(health.signal !== undefined ? { signal: health.signal } : {}),
        ...(health.carrier !== undefined ? { carrier: health.carrier } : {}),
        checkedAt: now,
      }
    }
    return {
      enabled: true,
      configured: true,
      status: 'ERROR',
      detail: health.error ?? 'Máy Android offline hoặc không kết nối được',
      checkedAt: now,
    }
  } catch (err) {
    return { enabled: true, configured: true, status: 'ERROR', detail: String(err), checkedAt: now }
  }
}

async function checkZalo(
  enabled: boolean,
  oaId: string | null,
  accessTokenEnc: string | null,
  tokenExpiresAt: Date | null,
  now: string,
): Promise<ProviderStatus> {
  if (!enabled) return { enabled: false, configured: !!(oaId && accessTokenEnc), status: 'DISABLED' }
  if (!oaId || !accessTokenEnc) return { enabled: true, configured: false, status: 'NOT_CONFIGURED' }

  // Kiểm tra token hết hạn
  if (tokenExpiresAt && tokenExpiresAt < new Date()) {
    return {
      enabled: true,
      configured: true,
      status: 'ERROR',
      detail: `Access token hết hạn lúc ${tokenExpiresAt.toISOString()}. Vui lòng đăng nhập lại.`,
      tokenExpiresAt: tokenExpiresAt.toISOString(),
      checkedAt: now,
    }
  }

  try {
    const accessToken = decryptField(accessTokenEnc)
    const provider = new ZaloOaProvider()
    const info = await provider.getOaInfo(accessToken, oaId)
    if (!info.error) {
      return {
        enabled: true,
        configured: true,
        status: 'CONNECTED' as const,
        detail: `${info.name ?? 'OA'} · ${info.followerCount?.toLocaleString() ?? '0'} followers`,
        ...(info.followerCount !== undefined ? { followerCount: info.followerCount } : {}),
        ...(info.name !== undefined ? { oaName: info.name } : {}),
        ...(tokenExpiresAt ? { tokenExpiresAt: tokenExpiresAt.toISOString() } : {}),
        checkedAt: now,
      }
    }
    return {
      enabled: true,
      configured: true,
      status: 'ERROR',
      detail: `Zalo error: ${info.error}`,
      checkedAt: now,
    }
  } catch (err) {
    return { enabled: true, configured: true, status: 'ERROR', detail: String(err), checkedAt: now }
  }
}
