#!/usr/bin/env tsx
/**
 * scripts/seed-app-activations.ts
 *
 * Operational script to seed initial AppActivations across all organizations
 * based on their PlanTier.
 *
 * Usage:
 *   pnpm tsx scripts/seed-app-activations.ts
 */

import { platformPrisma } from '../packages/db/src/index.ts'

const TIER_DEFAULT_APPS: Record<string, string[]> = {
  FREE: [
    'app-classes',
    'app-appointments',
    'app-pos',
    'app-self-checkin',
  ],
  STARTER: [
    'app-classes',
    'app-appointments',
    'app-pos',
    'app-self-checkin',
    'app-community',
    'app-memberships',
    'app-inbox',
    'app-payroll',
    'app-leads',
  ],
  PROFESSIONAL: [
    'app-classes',
    'app-appointments',
    'app-pos',
    'app-self-checkin',
    'app-community',
    'app-memberships',
    'app-inbox',
    'app-payroll',
    'app-leads',
    'app-marketing-automations',
    'app-analytics-pro',
  ],
  ENTERPRISE: [
    'app-classes',
    'app-appointments',
    'app-pos',
    'app-self-checkin',
    'app-community',
    'app-memberships',
    'app-inbox',
    'app-payroll',
    'app-leads',
    'app-marketing-automations',
    'app-analytics-pro',
  ],
}

async function main() {
  console.log('============================================================')
  console.log('STUVIN APPS & MARKETPLACE — SEED APP ACTIVATIONS')
  console.log('============================================================\n')

  const orgs = await platformPrisma.organization.findMany({
    select: {
      id: true,
      name: true,
      slug: true,
      planTier: true,
    },
  })

  console.log(`Found ${orgs.length} organizations.\n`)

  let totalInserted = 0

  for (const org of orgs) {
    const tier = (org.planTier || 'FREE').toUpperCase()
    const appIds = TIER_DEFAULT_APPS[tier] ?? TIER_DEFAULT_APPS.FREE

    // Find system or owner user for activatedBy
    const firstAdmin = await platformPrisma.membership.findFirst({
      where: { organizationId: org.id, deletedAt: null },
      select: { userId: true },
    })
    const activatedBy = firstAdmin?.userId ?? 'system'

    for (const appId of appIds) {
      const existing = await platformPrisma.appActivation.findUnique({
        where: {
          organizationId_appId: {
            organizationId: org.id,
            appId,
          },
        },
      })

      if (!existing) {
        await platformPrisma.appActivation.create({
          data: {
            organizationId: org.id,
            appId,
            activatedBy,
            activatedAt: new Date(),
          },
        })
        totalInserted++
        console.log(`  [+ Activated] ${org.slug} (${tier}) -> ${appId}`)
      }
    }
  }

  console.log('\n============================================================')
  console.log(`Successfully seeded ${totalInserted} app activations across ${orgs.length} orgs.`)
  console.log('============================================================\n')
}

main()
  .catch((err) => {
    console.error('Seed error:', err)
    process.exit(1)
  })
  .finally(() => {
    platformPrisma.$disconnect().catch(() => {})
  })
