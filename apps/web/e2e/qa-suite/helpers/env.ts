import type { BrowserContext } from '@playwright/test'

/**
 * Isolated QA Environment Configuration for STUVIN Opaque-Box E2E Suite.
 *
 * CRITICAL: Never target live ports :4000 or :4001.
 * Defaults to isolated QA ports :4010 (apps/web) and :4011 (apps/admin).
 */
export const WEB_PORT = process.env.STUVIN_TEST_SERVER_PORT || '4010'
export const ADMIN_PORT = process.env.STUVIN_TEST_ADMIN_SERVER_PORT || '4011'

export const WEB_BASE_URL = `http://localhost:${WEB_PORT}`
export const ADMIN_BASE_URL = `http://localhost:${ADMIN_PORT}`

export function webUrl(path = '/'): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${WEB_BASE_URL}${normalized}`
}

export function studioUrl(slug: string, path = '/'): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `http://${slug}.localhost:${WEB_PORT}${normalized}`
}

export function adminUrl(path = '/'): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${ADMIN_BASE_URL}${normalized}`
}

export const SEED_PASSWORD = process.env.STUVIN_DEMO_SEED_PASSWORD || 'Stuvin2026!@#'

export const STUDIOS = {
  // eslint-disable-next-line turbo/no-undeclared-env-vars
  yogaFlow: process.env.STUVIN_QA_STUDIO_SLUG || 'yoga-flow',
  saigonDance: 'saigon-dance',
  zenPilates: 'zen-pilates',
} as const

export const STUDIO_ORG_IDS = {
  yogaFlow: 'org_yoga_flow',
  saigonDance: 'org_saigon_dance',
  zenPilates: 'org_zen_pilates',
} as const

export interface PersonaSpec {
  readonly key: string
  readonly email: string
  readonly password: string
  readonly studioSlug?: string
  readonly portalType: 'PUBLIC' | 'STUDIO' | 'STAFF' | 'TEACHER' | 'CUSTOMER' | 'ADMIN'
}

export const PERSONAS = {
  owner: {
    key: 'owner_yf',
    email: 'owner@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'STUDIO',
  },
  ownerDance: {
    key: 'owner_sd',
    email: 'owner.dance@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.saigonDance,
    portalType: 'STUDIO',
  },
  ownerPilates: {
    key: 'owner_zp',
    email: 'owner.pilates@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.zenPilates,
    portalType: 'STUDIO',
  },
  multirole: {
    key: 'multirole',
    email: 'multirole@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'STUDIO',
  },
  operator: {
    key: 'operator_yf',
    email: 'operator@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'STAFF',
  },
  frontdesk: {
    key: 'frontdesk_yf',
    email: 'frontdesk@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'STAFF',
  },
  teacher1: {
    key: 'teacher1_yf',
    email: 'instructor1@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'TEACHER',
  },
  teacher2: {
    key: 'teacher2_yf',
    email: 'instructor2@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'TEACHER',
  },
  teacherDance: {
    key: 'teacher_sd',
    email: 'instructor.dance@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.saigonDance,
    portalType: 'TEACHER',
  },
  customer1: {
    key: 'customer1',
    email: 'customer1@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'CUSTOMER',
  },
  customer2: {
    key: 'customer2',
    email: 'customer2@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'CUSTOMER',
  },
  customer3NoWaiver: {
    key: 'customer3_nowaiver',
    email: 'customer3@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'CUSTOMER',
  },
  customer4Expired: {
    key: 'customer4_expired',
    email: 'customer4@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'CUSTOMER',
  },
  customer5Guardian: {
    key: 'customer5_guardian',
    email: 'customer5@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'CUSTOMER',
  },
  customer6Frozen: {
    key: 'customer6_frozen',
    email: 'customer6@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'CUSTOMER',
  },
  customer7Pack1: {
    key: 'customer7_pack1',
    email: 'customer7@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'CUSTOMER',
  },
  customer8ZeroCredits: {
    key: 'customer8_zero',
    email: 'customer8@stuvin.com',
    password: SEED_PASSWORD,
    studioSlug: STUDIOS.yogaFlow,
    portalType: 'CUSTOMER',
  },
  adminMaker: {
    key: 'admin_maker',
    email: 'admin@stuvin.com',
    password: SEED_PASSWORD,
    portalType: 'ADMIN',
  },
  adminChecker: {
    key: 'admin_checker',
    email: 'superadmin@stuvin.com',
    password: SEED_PASSWORD,
    portalType: 'ADMIN',
  },
  adminFinance: {
    key: 'admin_finance',
    email: 'finance@stuvin.com',
    password: SEED_PASSWORD,
    portalType: 'ADMIN',
  },
  adminSupport: {
    key: 'admin_support',
    email: 'support@stuvin.com',
    password: SEED_PASSWORD,
    portalType: 'ADMIN',
  },
} as const satisfies Record<string, PersonaSpec>

export type PersonaKey = keyof typeof PERSONAS

export const SEEDED_IDS = {
  marketingStudioSlug: 'yoga-studio-software',
  featureSlug: 'classes',
  classScheduleId: 'cs_yf_vinyasa_morning',
  upcomingSessionIds: [
    'sess_yf_fut_d1_2',
    'sess_yf_fut_d2_1',
    'sess_yf_fut_d3_1',
    'sess_yf_fut_d4_1',
    'sess_yf_fut_d5_1',
    'sess_yf_fut_d6_1',
    'sess_yf_fut_d7_1',
  ],
  customerProfileId: 'cp_yf_cust_1',
  instructorProfileId: 'ins_yf_huong',
  blogPostSlug: '5-buoc-tu-dong-hoa-check-in-vietqr-studio-yoga',
  intakeFormId: 'form_yf_intake_1',
  leadId: 'lead_yf_1',
  communityPostId: 'post_yf_001',
  mediaItemId: 'med_yf_vinyasa_15m',
  supportCaseIds: ['scase_stuvin_1', 'scase_stuvin_2', 'scase_stuvin_3'],
  adminOrgId: 'org_yoga_flow',
  adminUserId: 'usr_yf_owner',
  platformInvoices: {
    yfCurrent: 'pinv_yf_current',
    sdCurrent: 'pinv_sd_current',
    zpUpcoming: 'pinv_zp_upcoming',
  },
  tuitionLedgers: {
    kidsMovement: 'tl_yf_kids_movement',
    pilatesTtc: 'tl_yf_pilates_ttc',
  },
  requestedAppointmentIds: ['apt_yf_009', 'apt_yf_010'],
  locations: {
    q1: 'loc_yf_q1',
    q2: 'loc_yf_q2',
  },
  rooms: {
    lotus: 'room_yf_lotus',
    reformer: 'room_yf_reformer',
    vip: 'room_yf_vip',
    zen: 'room_yf_zen',
  },
  offerings: {
    goldUnlimited: 'off_yf_gold_unlimited',
    pack10Yoga: 'off_yf_pack_10_yoga',
  },
  referralCodes: {
    yen: 'YENFLOW2026',
    minh: 'MINHYOGA88',
    mai: 'MAIFLOW99',
  },
} as const

/**
 * Blocks any outbound HTTP/HTTPS traffic to non-localhost targets,
 * matching scripts/block-test-http-egress.cjs at the browser network layer.
 */
export async function installLocalhostOnlyRouteGuard(context: BrowserContext): Promise<void> {
  await context.route('**/*', async (route) => {
    const rawUrl = route.request().url()
    if (
      rawUrl.startsWith('data:') ||
      rawUrl.startsWith('blob:') ||
      rawUrl.startsWith('about:')
    ) {
      await route.continue()
      return
    }
    try {
      const parsed = new URL(rawUrl)
      const host = parsed.hostname.toLowerCase()
      const isLocal =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === '[::1]' ||
        host.endsWith('.localhost')
      if (isLocal) {
        await route.continue()
      } else {
        await route.abort('blockedbyclient')
      }
    } catch {
      await route.abort('blockedbyclient')
    }
  })
}
