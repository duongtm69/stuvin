/**
 * upgrade-pilot.ts — Upgrades pilot-studio tenant to the highest SCALE tier with 100% features enabled
 */
import { PrismaClient } from '../src/index.js'
import { invalidateTenantCache } from '@stuvin/redis'

const prisma = new PrismaClient()

const ALL_FEATURE_FLAGS = [
  'feature_inbox_enabled',
  'feature_pos_enabled',
  'feature_appointments_enabled',
  'feature_memberships_enabled',
  'feature_marketing_enabled',
  'feature_community_enabled',
  'feature_analytics_enabled',
  'feature_apps_enabled',
  'feature_customer_portal_enabled',
  'feature_media_library_enabled',
  'feature_mobile_push_enabled',
  'feature_mobile_qr_attendance_enabled',
  'feature_spotfiller_enabled',
  'feature_automations_enabled',
  'feature_reviews_enabled',
  'feature_payroll_enabled',
  'feature_custom_fields_enabled',
  'feature_payment_plans_enabled',
  'feature_gift_cards_enabled',
  'feature_discounts_enabled',
  'feature_inventory_enabled',
  'feature_ai_assistant_enabled',
  'feature_advanced_reports_enabled',
]

async function main() {
  console.log('🚀 Upgrading pilot-studio to highest SCALE plan with all features...')

  const org = await prisma.organization.findUnique({
    where: { slug: 'pilot-studio' },
  })

  if (!org) {
    throw new Error('Organization pilot-studio not found')
  }

  // 1. Upgrade Organization model
  const updatedOrg = await prisma.organization.update({
    where: { id: org.id },
    data: {
      planTier: 'SCALE',
      settings: {
        ...(typeof org.settings === 'object' && org.settings !== null ? org.settings : {}),
        brand: {
          primaryColor: '#4F46E5',
          logoUrl: 'https://cdn.stuvin.com/assets/stuvin-logo.png',
        },
        payments: {
          bankName: 'MB Bank',
          accountNumber: '888899992026',
          accountName: 'STUVIN PILOT STUDIO',
          vietQrEnabled: true,
        },
        integrations: {
          sepay: true,
          resend: true,
          zaloZns: true,
          googleCalendar: true,
          metaPixel: true,
          tiktokPixel: true,
          googleReviews: true,
        },
        installedApps: [
          'app_pos_retail',
          'app_omnichannel_inbox',
          'app_community_feed',
          'app_automated_payroll',
          'app_marketing_drip',
          'app_yield_spotfiller',
          'app_advanced_analytics',
        ],
        webchat: {
          color: '#4F46E5',
          greeting: 'Xin chào! Studio có thể giúp bạn chọn lớp học hoặc tư vấn gói tập nào hôm nay?',
        },
        studioLaunched: true,
      },
    },
  })

  // 2. Upgrade PlatformSubscription
  const now = new Date()
  const farFuture = new Date('2099-12-31T23:59:59Z')

  await prisma.platformSubscription.upsert({
    where: { organizationId: org.id },
    update: {
      planTier: 'SCALE',
      status: 'ACTIVE',
      billingCycle: 'YEARLY',
      currentPeriodEnd: farFuture,
    },
    create: {
      organizationId: org.id,
      planTier: 'SCALE',
      status: 'ACTIVE',
      billingCycle: 'YEARLY',
      currentPeriodStart: now,
      currentPeriodEnd: farFuture,
    },
  })

  // 3. Upsert all FeatureFlags as true
  for (const flagKey of ALL_FEATURE_FLAGS) {
    await prisma.featureFlag.upsert({
      where: {
        organizationId_key: {
          organizationId: org.id,
          key: flagKey,
        },
      },
      update: {
        enabled: true,
        description: `Enterprise full access enabled for ${flagKey}`,
      },
      create: {
        organizationId: org.id,
        key: flagKey,
        enabled: true,
        description: `Enterprise full access enabled for ${flagKey}`,
      },
    })
  }

  // 4. Invalidate Redis Cache so middleware and layout immediately reflect the enterprise tier
  try {
    await invalidateTenantCache({ slug: 'pilot-studio' })
    console.log('✅ Redis tenant cache invalidated for pilot-studio')
  } catch (_err) {
    console.log('⚠️ Redis cache invalidation skipped (degraded mode)')
  }

  console.log('🎉 Upgrade Complete!')
  console.log(`- Studio: ${updatedOrg.name} (${updatedOrg.slug})`)
  console.log(`- Plan Tier: ${updatedOrg.planTier} (Max Tier)`)
  console.log(`- Active Feature Flags: ${ALL_FEATURE_FLAGS.length} flags enabled`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
