import { isAiProviderConfigured } from '@stuvin/ai'
import { Prisma, withTenantContext } from '@stuvin/db'
import type { z } from 'zod'
import { resolveStudioAiAgentSettings, type StudioAiAgentSettings } from './ai-agent-engine'
import { studioAiAgentSettingsPatchSchema } from './ai-agent-settings-validation'

export class InvalidAiAgentSettingsError extends Error {}

export async function saveStudioAiAgentSettings(
  organizationId: string,
  patch: z.infer<typeof studioAiAgentSettingsPatchSchema>,
): Promise<StudioAiAgentSettings> {
  return withTenantContext(organizationId, async (tx) => {
    await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    })
    if (!organization) throw new Error('Studio not found')
    const existing = organization.settings && typeof organization.settings === 'object' && !Array.isArray(organization.settings)
      ? organization.settings as Record<string, unknown>
      : {}
    const current = resolveStudioAiAgentSettings(existing.aiAgent)
    const next = resolveStudioAiAgentSettings({ ...current, ...patch })

    if (!current.enabled && next.enabled) {
      if (!isAiProviderConfigured()) {
        throw new InvalidAiAgentSettingsError('Dịch vụ AI chưa được cấu hình. Vui lòng liên hệ quản trị STUVIN.')
      }
      const activation = await tx.appActivation.findFirst({
        where: { organizationId, appId: 'app-ai-support', deactivatedAt: null },
        select: { id: true },
      })
      if (!activation) throw new InvalidAiAgentSettingsError('Cần kích hoạt ứng dụng AI Support Agent trước khi bật trả lời tự động.')
    }
    if (next.enabled && next.operatingHours === 'OUTSIDE_HOURS' && !next.businessHours) {
      throw new InvalidAiAgentSettingsError('Vui lòng cấu hình giờ làm việc trước khi bật trả lời ngoài giờ.')
    }

    const nextJson: Prisma.InputJsonObject = {
      enabled: next.enabled,
      operatingHours: next.operatingHours,
      businessHours: next.businessHours ? { ...next.businessHours, days: [...next.businessHours.days] } : null,
      tone: next.tone,
      escalateOnRefund: next.escalateOnRefund,
      escalateLowConfidence: next.escalateLowConfidence,
      confidenceThreshold: next.confidenceThreshold,
      handoffMessage: next.handoffMessage,
      customPromptInstructions: next.customPromptInstructions,
      faqs: next.faqs.map((faq) => ({ ...faq })),
    }
    await tx.organization.update({
      where: { id: organizationId },
      data: { settings: { ...existing, aiAgent: nextJson } },
    })
    return next
  })
}
