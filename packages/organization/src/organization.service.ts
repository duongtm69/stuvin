import { prisma, withTenantContext, type Prisma } from '@stuvin/db'
import type { OrganizationPreferences } from './organization.types'
import { DEFAULT_ORG_PREFERENCES } from './organization.types'

export class OrganizationService {
  /**
   * Get organization preferences
   */
  static async getPreferences(organizationId: string): Promise<OrganizationPreferences> {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId, deletedAt: null },
      select: {
        locale: true,
        timezone: true,
        currency: true,
        settings: true,
      },
    })

    if (!org) {
      throw new Error(`Organization ${organizationId} not found`)
    }

    const settingsObj = (org.settings && typeof org.settings === 'object' ? org.settings : {}) as Record<string, unknown>

    // Map to OrganizationPreferences format, using defaults for any un-migrated fields
    return {
      country: (settingsObj.country as string) || DEFAULT_ORG_PREFERENCES.country,
      locale: org.locale || DEFAULT_ORG_PREFERENCES.locale,
      timezone: org.timezone || DEFAULT_ORG_PREFERENCES.timezone,
      currency: org.currency || DEFAULT_ORG_PREFERENCES.currency,
      dateFormat: (settingsObj.dateFormat as OrganizationPreferences['dateFormat']) || DEFAULT_ORG_PREFERENCES.dateFormat,
      timeFormat: (settingsObj.timeFormat as OrganizationPreferences['timeFormat']) || DEFAULT_ORG_PREFERENCES.timeFormat,
      numberLocale: org.locale || DEFAULT_ORG_PREFERENCES.numberLocale,
      terminology: {
        ...DEFAULT_ORG_PREFERENCES.terminology,
        preset: (settingsObj.terminologyPreset as OrganizationPreferences['terminology']['preset']) || DEFAULT_ORG_PREFERENCES.terminology.preset,
      },
    }
  }

  /**
   * Update organization preferences
   */
  static async updatePreferences(
    organizationId: string,
    data: Partial<OrganizationPreferences>,
  ): Promise<OrganizationPreferences> {
    const updateData: Record<string, unknown> = {}

    if (data.country) updateData.country = data.country
    if (data.locale) updateData.locale = data.locale
    if (data.timezone) updateData.timezone = data.timezone
    if (data.currency) updateData.currency = data.currency
    if (data.dateFormat) updateData.dateFormat = data.dateFormat
    if (data.timeFormat) updateData.timeFormat = data.timeFormat
    if (data.terminology?.preset) updateData.terminologyPreset = data.terminology.preset

    await withTenantContext(organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: updateData,
      })
    })

    return this.getPreferences(organizationId)
  }

  /**
   * Get organization details (for studio settings)
   */
  static async getOrganization(organizationId: string) {
    return prisma.organization.findUnique({
      where: { id: organizationId, deletedAt: null },
      select: {
        id: true,
        slug: true,
        name: true,
        logo: true,
        country: true,
        timezone: true,
        currency: true,
        locale: true,
        dateFormat: true,
        timeFormat: true,
        weekStartsOn: true,
        terminologyPreset: true,
        planTier: true,
        settings: true,
      },
    })
  }

  /**
   * Update organization configuration and audit currency changes
   */
  static async updateOrganization(
    organizationId: string,
    actorId: string,
    data: {
      name?: string | undefined
      logo?: string | null | undefined
      country?: string | undefined
      currency?: string | undefined
      timezone?: string | undefined
      locale?: string | undefined
      dateFormat?: string | undefined
      timeFormat?: string | undefined
      weekStartsOn?: number | undefined
      terminologyPreset?: string | undefined
      settings?: Record<string, unknown> | undefined
    },
  ) {
    const beforeOrg = await prisma.organization.findUnique({
      where: { id: organizationId, deletedAt: null },
      select: {
        id: true,
        name: true,
        currency: true,
        weekStartsOn: true,
        settings: true,
      },
    })

    if (!beforeOrg) {
      return null
    }

    let mergedSettings: Record<string, unknown> | undefined = undefined
    if (data.settings) {
      const currentSettings = (typeof beforeOrg.settings === 'object' && beforeOrg.settings !== null ? beforeOrg.settings : {}) as Record<string, unknown>
      mergedSettings = {
        ...currentSettings,
        ...data.settings,
        business: {
          ...((typeof currentSettings.business === 'object' && currentSettings.business !== null ? currentSettings.business : {}) as Record<string, unknown>),
          ...((typeof data.settings.business === 'object' && data.settings.business !== null ? data.settings.business : {}) as Record<string, unknown>),
        },
        brand: {
          ...((typeof currentSettings.brand === 'object' && currentSettings.brand !== null ? currentSettings.brand : {}) as Record<string, unknown>),
          ...((typeof data.settings.brand === 'object' && data.settings.brand !== null ? data.settings.brand : {}) as Record<string, unknown>),
        },
      }
    }

    const updatedOrg = await withTenantContext(organizationId, async (tx) => {
      const org = await tx.organization.update({
        where: { id: organizationId },
        data: {
          ...(data.name ? { name: data.name } : {}),
          ...(data.logo !== undefined ? { logo: data.logo } : {}),
          ...(data.country ? { country: data.country } : {}),
          ...(data.currency ? { currency: data.currency } : {}),
          ...(data.timezone ? { timezone: data.timezone } : {}),
          ...(data.locale ? { locale: data.locale } : {}),
          ...(data.dateFormat ? { dateFormat: data.dateFormat } : {}),
          ...(data.timeFormat ? { timeFormat: data.timeFormat } : {}),
          ...(data.weekStartsOn ? { weekStartsOn: data.weekStartsOn } : {}),
          ...(data.terminologyPreset ? { terminologyPreset: data.terminologyPreset } : {}),
          ...(mergedSettings ? { settings: mergedSettings as object } : {}),
        },
        select: {
          id: true,
          slug: true,
          name: true,
          logo: true,
          country: true,
          timezone: true,
          currency: true,
          locale: true,
          dateFormat: true,
          timeFormat: true,
          weekStartsOn: true,
          terminologyPreset: true,
          planTier: true,
          settings: true,
        },
      })

      // Audit business log if currency changed
      if (data.currency && data.currency !== beforeOrg.currency) {
        await tx.auditLogBusiness.create({
          data: {
            entity: 'Organization',
            entityId: organizationId,
            action: 'updated',
            actorId,
            organizationId,
            before: { currency: beforeOrg.currency },
            after: { currency: org.currency },
            metadata: {
              field: 'currency',
              warning: 'Historical invoices, payments, and payrolls remain un-converted.',
            },
          },
        })
      }

      return org
    })

    return updatedOrg
  }

  /**
   * Update onboarding settings on organization
   */
  static async updateOnboardingSettings(
    organizationId: string,
    onboardingUpdates: Record<string, unknown>,
  ) {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId, deletedAt: null },
      select: { settings: true },
    })

    if (!org) {
      return null
    }

    const currentSettings = (typeof org.settings === 'object' && org.settings !== null ? org.settings : {}) as Record<string, unknown>
    const currentOnboarding = (typeof currentSettings.onboarding === 'object' && currentSettings.onboarding !== null ? currentSettings.onboarding : {}) as Record<string, unknown>

    const updatedOnboarding = {
      ...currentOnboarding,
      ...(typeof onboardingUpdates.zoomConnected === 'boolean' ? { zoomConnected: onboardingUpdates.zoomConnected } : {}),
      ...(typeof onboardingUpdates.taxConfigured === 'boolean' ? { taxConfigured: onboardingUpdates.taxConfigured } : {}),
      ...(typeof onboardingUpdates.hideOnboarding === 'boolean' ? { hideOnboarding: onboardingUpdates.hideOnboarding } : {}),
      ...(typeof onboardingUpdates.hidePendingTasks === 'boolean' ? { hidePendingTasks: onboardingUpdates.hidePendingTasks } : {}),
      ...(typeof onboardingUpdates.showMoreAnalytics === 'boolean' ? { showMoreAnalytics: onboardingUpdates.showMoreAnalytics } : {}),
    }

    const updatedSettings = {
      ...currentSettings,
      onboarding: updatedOnboarding,
    }

    await withTenantContext(organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: { settings: updatedSettings },
      })
    })

    return updatedOnboarding
  }

  /**
   * Get organization studio policies
   */
  static async getPolicies(organizationId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const org = await tx.organization.findFirst({
        where: { id: organizationId, deletedAt: null },
        select: { settings: true },
      })
      if (!org) return null
      const settings = (org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)
        ? org.settings : {}) as Record<string, unknown>
      const savedSection = (key: string) => {
        const value = settings[key]
        return value && typeof value === 'object' && !Array.isArray(value) ? value : null
      }
      return {
        freezePolicy: savedSection('freezePolicy'),
        cancellationPolicy: savedSection('cancellationPolicy'),
        waivers: savedSection('waivers'),
        taxAndTipping: savedSection('taxAndTipping'),
      }
    })
  }

  /**
   * Update organization studio policies
   */
  static async updatePolicies(
    organizationId: string,
    body: {
      freezePolicy?: unknown
      cancellationPolicy?: unknown
      waivers?: unknown
      taxAndTipping?: unknown
    },
  ) {
    return withTenantContext(organizationId, async (tx) => {
      const org = await tx.organization.findFirst({
        where: { id: organizationId, deletedAt: null },
        select: { settings: true },
      })
      if (!org) return null
      const currentSettings = (org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)
        ? org.settings : {}) as Record<string, unknown>
      const updatedSettings: Record<string, unknown> = { ...currentSettings }
      for (const key of ['freezePolicy', 'cancellationPolicy', 'waivers', 'taxAndTipping'] as const) {
        const incoming = body[key]
        if (incoming === undefined) continue
        if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
          throw new Error('Invalid policy section')
        }
        const existing = currentSettings[key]
        const existingFields = existing && typeof existing === 'object' && !Array.isArray(existing)
          ? existing as Record<string, unknown> : {}
        updatedSettings[key] = { ...existingFields, ...incoming }
      }
      await tx.organization.update({
        where: { id: organizationId },
        data: {
          settings: updatedSettings as Prisma.InputJsonValue,
        },
      })
      return updatedSettings
    })
  }
}

