/**
 * packages/db/src/seed-plan-quotas.ts
 *
 * Single Canonical Plan Quota Seeder — STUVIN Open-Core + Cloud Pricing v2.0
 * Synced 1:1 with CANONICAL_PLAN_CATALOG_V1 (@stuvin/auth) and /pricing:
 * - FREE    (0đ / $0):          locations=1,  active_students=50, classes_per_month=30, instructors=2,  staff_accounts=2,  membership_types=3,  automation_workflows=0,  payroll_instructors=0
 * - STARTER (249,000đ / $19):   locations=1,  active_students=-1, classes_per_month=-1, instructors=5,  staff_accounts=5,  membership_types=-1, automation_workflows=3,  payroll_instructors=0
 * - PRO     (599,000đ / $49):   locations=3,  active_students=-1, classes_per_month=-1, instructors=-1, staff_accounts=15, membership_types=-1, automation_workflows=-1, payroll_instructors=-1
 * - SCALE   (1,199,000đ / $99): locations=10, active_students=-1, classes_per_month=-1, instructors=-1, staff_accounts=-1, membership_types=-1, automation_workflows=-1, payroll_instructors=-1
 *
 * Strict invariant: Unlimited Locations (-1) is removed across all plans.
 */

import { PrismaClient } from '@prisma/client'

export interface CanonicalPlanQuotaRow {
  planId: 'FREE' | 'STARTER' | 'PRO' | 'SCALE'
  resourceKey:
    | 'locations'
    | 'active_students'
    | 'classes_per_month'
    | 'instructors'
    | 'staff_accounts'
    | 'membership_types'
    | 'automation_workflows'
    | 'payroll_instructors'
  limit: number
}

export const CANONICAL_PLAN_QUOTA_SEED: CanonicalPlanQuotaRow[] = [
  // FREE (0đ / $0)
  { planId: 'FREE', resourceKey: 'locations', limit: 1 },
  { planId: 'FREE', resourceKey: 'active_students', limit: 50 },
  { planId: 'FREE', resourceKey: 'classes_per_month', limit: 30 },
  { planId: 'FREE', resourceKey: 'instructors', limit: 2 },
  { planId: 'FREE', resourceKey: 'staff_accounts', limit: 2 },
  { planId: 'FREE', resourceKey: 'membership_types', limit: 3 },
  { planId: 'FREE', resourceKey: 'automation_workflows', limit: 0 },
  { planId: 'FREE', resourceKey: 'payroll_instructors', limit: 0 },

  // STARTER (249,000đ / $19)
  { planId: 'STARTER', resourceKey: 'locations', limit: 1 },
  { planId: 'STARTER', resourceKey: 'active_students', limit: -1 },
  { planId: 'STARTER', resourceKey: 'classes_per_month', limit: -1 },
  { planId: 'STARTER', resourceKey: 'instructors', limit: 5 },
  { planId: 'STARTER', resourceKey: 'staff_accounts', limit: 5 },
  { planId: 'STARTER', resourceKey: 'membership_types', limit: -1 },
  { planId: 'STARTER', resourceKey: 'automation_workflows', limit: 3 },
  { planId: 'STARTER', resourceKey: 'payroll_instructors', limit: 0 },

  // PRO (599,000đ / $49)
  { planId: 'PRO', resourceKey: 'locations', limit: 3 },
  { planId: 'PRO', resourceKey: 'active_students', limit: -1 },
  { planId: 'PRO', resourceKey: 'classes_per_month', limit: -1 },
  { planId: 'PRO', resourceKey: 'instructors', limit: -1 },
  { planId: 'PRO', resourceKey: 'staff_accounts', limit: 15 },
  { planId: 'PRO', resourceKey: 'membership_types', limit: -1 },
  { planId: 'PRO', resourceKey: 'automation_workflows', limit: -1 },
  { planId: 'PRO', resourceKey: 'payroll_instructors', limit: -1 },

  // SCALE (1,199,000đ / $99 — 10 locations included; extra locations via Add-on 149k / $10)
  { planId: 'SCALE', resourceKey: 'locations', limit: 10 },
  { planId: 'SCALE', resourceKey: 'active_students', limit: -1 },
  { planId: 'SCALE', resourceKey: 'classes_per_month', limit: -1 },
  { planId: 'SCALE', resourceKey: 'instructors', limit: -1 },
  { planId: 'SCALE', resourceKey: 'staff_accounts', limit: -1 },
  { planId: 'SCALE', resourceKey: 'membership_types', limit: -1 },
  { planId: 'SCALE', resourceKey: 'automation_workflows', limit: -1 },
  { planId: 'SCALE', resourceKey: 'payroll_instructors', limit: -1 },
]

const LEGACY_KEYS = ['teacher', 'instructor', 'staff', 'student', 'customer', 'class_schedule', 'location', 'max_locations']
const LEGACY_PLAN_IDS = ['PROFESSIONAL', 'ENTERPRISE']

/**
 * Idempotently seeds canonical plan quotas and cleans up legacy alias rows.
 */
export async function seedCanonicalPlanQuotas(externalPrisma?: PrismaClient): Promise<void> {
  const client = externalPrisma ?? new PrismaClient()
  const ownsClient = !externalPrisma
  try {
    // Clean legacy resource keys & legacy plan aliases so no stale Unlimited location row lingers
    await client.planQuota.deleteMany({
      where: {
        OR: [
          { resourceKey: { in: LEGACY_KEYS } },
          { planId: { in: LEGACY_PLAN_IDS } },
        ],
      },
    })

    for (const row of CANONICAL_PLAN_QUOTA_SEED) {
      await client.planQuota.upsert({
        where: {
          planId_resourceKey: {
            planId: row.planId,
            resourceKey: row.resourceKey,
          },
        },
        update: { limit: row.limit },
        create: {
          planId: row.planId,
          resourceKey: row.resourceKey,
          limit: row.limit,
        },
      })
    }
    console.log('✅ Canonical STUVIN plan quotas seeded (32 rows: FREE=1, STARTER=1, PRO=3, SCALE=10 locations)')
  } finally {
    if (ownsClient) {
      await client.$disconnect()
    }
  }
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('seed-plan-quotas.ts') || process.argv[1].endsWith('seed-plan-quotas.js'))

if (isDirectRun) {
  seedCanonicalPlanQuotas().catch((err) => {
    console.error('❌ Failed to seed canonical plan quotas:', err)
    process.exit(1)
  })
}
