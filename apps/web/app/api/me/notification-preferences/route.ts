import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { createNotificationService } from '@/lib/service-factory'
import { z } from 'zod'

const updatePreferenceSchema = z.object({
  notificationType: z.string().min(1).max(100),
  channel: z.enum(['IN_APP', 'EMAIL', 'ZALO', 'PUSH']),
  enabled: z.boolean(),
}).strict()
const mappedPreferencesSchema = z.record(z.string().min(1).max(100), z.object({
  inApp: z.boolean().optional(),
  email: z.boolean().optional(),
  zalo: z.boolean().optional(),
  push: z.boolean().optional(),
}).strict())
const channels = { inApp: 'IN_APP', email: 'EMAIL', zalo: 'ZALO', push: 'PUSH' } as const

async function selfContext() {
  const tenant = await requireTenant()
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return null
  await requirePermission(session.user.id, tenant.organizationId, 'notification.read')
  return {
    organizationId: tenant.organizationId, userId: session.user.id, role: 'MEMBER',
    permissions: ['notification.read'],
  }
}

export async function GET(_req: NextRequest) {
  try {
    const ctx = await selfContext()
    if (!ctx) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const prefs = await withTenantContext(ctx.organizationId, tx => createNotificationService(tx).getSelfPreferences(ctx))
    const data: Record<string, { inApp: boolean; email: boolean; zalo: boolean; push: boolean }> = Object.create(null)
    for (const pref of prefs) {
      const entry = data[pref.notificationType] ?? { inApp: true, email: true, zalo: true, push: true }
      for (const [key, channel] of Object.entries(channels)) {
        if (channel === pref.channel) entry[key as keyof typeof channels] = pref.enabled
      }
      data[pref.notificationType] = entry
    }
    return Response.json({ data, raw: prefs })
  } catch (error) {
    return handleApiError(error)
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await selfContext()
    if (!ctx) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const body: unknown = await req.json().catch(() => null)
    if (body && typeof body === 'object' && ('notificationType' in body || 'channel' in body)) {
      const input = updatePreferenceSchema.parse(body)
      const result = await withTenantContext(ctx.organizationId, tx => createNotificationService(tx).updateSelfPreference(ctx, input))
      return Response.json(result, { status: 200 })
    }

    // Validate the whole batch first and commit it together.
    const mapped = mappedPreferencesSchema.parse(body)
    await withTenantContext(ctx.organizationId, async tx => {
      const service = createNotificationService(tx)
      for (const [notificationType, preferences] of Object.entries(mapped)) {
        for (const [key, channel] of Object.entries(channels)) {
          const enabled = preferences[key as keyof typeof channels]
          if (typeof enabled === 'boolean') await service.updateSelfPreference(ctx, { notificationType, channel, enabled })
        }
      }
    })
    return Response.json({ success: true }, { status: 200 })
  } catch (error) {
    return handleApiError(error)
  }
}
