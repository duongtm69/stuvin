/**
 * apps/web/lib/config/navigation-data.ts
 *
 * STUVIN NAVIGATION V2 CONFIGURATION — STUVIN EXACT SPECIFICATION
 */

import type { Icon } from '@phosphor-icons/react'

export interface NavBadge {
  type: 'count' | 'status' | 'dot'
  value?: string | number | undefined
  variant?: 'primary' | 'danger' | 'warning' | 'success' | 'neutral' | undefined
}

export interface NavItemConfig {
  id: string
  labelKey: string
  label?: string | undefined
  icon?: Icon | string | undefined
  route: string
  requiredPermissions?: string[] | undefined
  permissionMode?: 'all' | 'any' | undefined
  featureFlag?: string | undefined
  entitlement?: string | undefined
  badge?: NavBadge | undefined
  children?: NavItemConfig[] | undefined
  aliases?: string[] | undefined
  isPinnedBottom?: boolean | undefined
  hasDividerAfter?: boolean | undefined
  sectionHeader?: string | undefined
  /** If set, this nav item is only shown when the corresponding app is active */
  appId?: string | undefined
}

export const NAV_ITEMS_V2: NavItemConfig[] = [
  // ── ONBOARDING STEPS (STUVIN EXACT) ──
  {
    id: 'onboarding',
    labelKey: 'onboarding',
    label: 'Onboarding steps',
    icon: 'House',
    route: '/onboarding',
    requiredPermissions: ['org.settings.read'],
  },

  // ── GROUP 1: CORE ──
  {
    id: 'dashboard',
    labelKey: 'dashboard',
    label: 'Dashboard',
    icon: 'GridFour',
    route: '/dashboard',
    requiredPermissions: [],
  },
  {
    id: 'inbox',
    labelKey: 'inbox',
    label: 'Inbox',
    icon: 'Tray',
    route: '/inbox',
    requiredPermissions: ['inbox.manage'],
    appId: 'app-inbox',
  },
  {
    id: 'pos',
    labelKey: 'pos',
    label: 'Point of Sale',
    icon: 'Storefront',
    route: '/pos',
    requiredPermissions: ['pos.read'],
    hasDividerAfter: true,
    appId: 'app-pos',
  },

  // ── GROUP 2: SCHEDULING (CLASSES & APPOINTMENTS) ──
  {
    id: 'classes',
    labelKey: 'classes',
    label: 'Classes',
    icon: 'CalendarBlank',
    route: '/classes',
    requiredPermissions: ['class.read'],
    appId: 'app-classes',
    aliases: ['/schedule', '/attendance', '/checkin'],
    children: [
      {
        id: 'classes-schedule',
        sectionHeader: 'SCHEDULING',
        labelKey: 'schedule',
        label: 'Schedule',
        icon: 'CalendarDots',
        route: '/schedule',
      },
      {
        id: 'classes-checkin',
        sectionHeader: 'SCHEDULING',
        labelKey: 'checkinKiosk',
        label: 'Self Check-in Kiosk',
        icon: 'CheckSquare',
        route: '/checkin',
        appId: 'app-self-checkin',
      },
      {
        id: 'classes-tuition',
        sectionHeader: 'BILLING',
        labelKey: 'classTuition',
        label: 'Class tuition',
        icon: 'Receipt',
        route: '/classes?tab=tuition',
      },
    ],
  },
  {
    id: 'tuitions',
    labelKey: 'tuitionLedgers',
    label: 'Tuition Ledgers',
    icon: 'Receipt',
    route: '/tuition-ledgers',
    requiredPermissions: ['class.read', 'finance.read'],
    permissionMode: 'any',
    appId: 'app-tuitions',
  },
  {
    id: 'appointments',
    labelKey: 'appointments',
    label: 'Appointments',
    icon: 'Clock',
    route: '/appointments',
    requiredPermissions: ['appointment.manage'],
    hasDividerAfter: true,
    appId: 'app-appointments',
    children: [
      {
        id: 'appointments-schedule',
        sectionHeader: 'SCHEDULING',
        labelKey: 'schedule',
        label: 'Schedule',
        icon: 'CalendarDots',
        route: '/appointments',
        aliases: ['/appointments/schedule', '/appointments?tab=schedule'],
      },
      {
        id: 'appointments-reservations',
        sectionHeader: 'SCHEDULING',
        labelKey: 'reservations',
        label: 'Reservations',
        icon: 'CheckSquare',
        route: '/appointments/reservations',
        aliases: ['/appointments?tab=reservations'],
      },
      {
        id: 'appointments-requests',
        sectionHeader: 'SCHEDULING',
        labelKey: 'requests',
        label: 'Requests',
        icon: 'Tray',
        route: '/appointments/requests',
        aliases: ['/appointments?tab=requests'],
      },
      {
        id: 'appointments-services',
        sectionHeader: 'SETUP',
        labelKey: 'servicesAndAddons',
        label: 'Services & Add-ons',
        icon: 'Tag',
        route: '/appointments/services',
        aliases: ['/appointments?tab=services'],
      },
      {
        id: 'appointments-boards',
        sectionHeader: 'SETUP',
        labelKey: 'boards',
        label: 'Boards',
        icon: 'GridFour',
        route: '/appointments/boards',
        aliases: ['/appointments?tab=boards'],
      },
    ],
  },

  // ── GROUP 3: CLIENTS & WORKFORCE ──
  {
    id: 'customers',
    labelKey: 'customers',
    label: 'Customers',
    icon: 'Users',
    route: '/customers',
    requiredPermissions: ['student.read'],
    aliases: ['/students'],
    children: [
      {
        id: 'customers-list',
        sectionHeader: 'CRM',
        labelKey: 'customerList',
        label: 'Customer List',
        icon: 'Users',
        route: '/customers',
      },
      {
        id: 'customers-fields',
        sectionHeader: 'ORGANIZATION',
        labelKey: 'customFields',
        label: 'Custom Fields',
        icon: 'SlidersHorizontal',
        route: '/customers/fields',
        aliases: ['/customers?tab=fields'],
      },
      {
        id: 'customers-tags',
        sectionHeader: 'ORGANIZATION',
        labelKey: 'tags',
        label: 'Tags',
        icon: 'Tag',
        route: '/customers/tags',
        aliases: ['/customers?tab=tags'],
      },
      {
        id: 'customers-notes',
        sectionHeader: 'ORGANIZATION',
        labelKey: 'notes',
        label: 'Notes',
        icon: 'FileText',
        route: '/customers/notes',
        aliases: ['/customers?tab=notes'],
      },
      {
        id: 'customers-payment-plans',
        sectionHeader: 'BILLING',
        labelKey: 'paymentPlans',
        label: 'Payment Plans',
        icon: 'CreditCard',
        route: '/customers/payment-plans',
        aliases: ['/customers?tab=payment-plans'],
      },
    ],
  },
  {
    id: 'memberships',
    labelKey: 'memberships',
    label: 'Memberships',
    icon: 'IdentificationCard',
    route: '/memberships',
    requiredPermissions: ['membership.read'],
    appId: 'app-memberships',
    children: [
      {
        id: 'memberships-subs-packs',
        labelKey: 'subscriptionsPacks',
        label: 'Subscriptions / Packs',
        icon: 'IdentificationCard',
        route: '/memberships',
      },
    ],
  },
  {
    id: 'team',
    labelKey: 'team',
    label: 'Team',
    icon: 'ChalkboardTeacher',
    route: '/team',
    requiredPermissions: ['staff.manage'],
    aliases: ['/teachers', '/tasks', '/payroll'],
    hasDividerAfter: true,
    children: [
      {
        id: 'team-instructors',
        sectionHeader: 'PEOPLE',
        labelKey: 'instructors',
        label: 'Instructors',
        icon: 'ChalkboardTeacher',
        route: '/teachers',
      },
      {
        id: 'team-staff',
        sectionHeader: 'PEOPLE',
        labelKey: 'staff',
        label: 'Staff',
        icon: 'Users',
        route: '/team/staff-accounts',
      },
      {
        id: 'team-tasks',
        sectionHeader: 'WORKFORCE',
        labelKey: 'staffTasks',
        label: 'Staff Tasks',
        icon: 'CheckSquare',
        route: '/tasks',
      },
      {
        id: 'team-payroll',
        sectionHeader: 'COMPENSATION',
        labelKey: 'payroll',
        label: 'Instructor Payroll',
        icon: 'Receipt',
        route: '/payroll',
        appId: 'app-payroll',
      },
      {
        id: 'team-hours',
        sectionHeader: 'COMPENSATION',
        labelKey: 'staffHours',
        label: 'Staff Hours',
        icon: 'Clock',
        route: '/payroll/hours',
        aliases: ['/payroll?tab=hours', '/payroll/timesheets'],
        appId: 'app-payroll',
      },
      {
        id: 'team-pay-rates',
        sectionHeader: 'COMPENSATION',
        labelKey: 'payRates',
        label: 'Pay Rates',
        icon: 'Receipt',
        route: '/payroll/pay-rates',
        aliases: ['/payroll?tab=pay-rates'],
        appId: 'app-payroll',
      },
      {
        id: 'team-hourly-rates',
        sectionHeader: 'COMPENSATION',
        labelKey: 'hourlyRates',
        label: 'Hourly Rates',
        icon: 'Wallet',
        route: '/payroll/hourly-rates',
        aliases: ['/payroll?tab=hourly-rates', '/payroll/hourly-roles'],
        appId: 'app-payroll',
      },
    ],
  },

  // ── GROUP 4: GROWTH & ENGAGEMENT ──
  {
    id: 'marketing',
    labelKey: 'marketing',
    label: 'Marketing',
    icon: 'Megaphone',
    route: '/marketing',
    requiredPermissions: ['marketing.manage'],
    aliases: [
      '/marketing/leads',
      '/marketing/campaigns',
      '/marketing/segments',
      '/marketing/templates',
      '/marketing/automations',
      '/marketing/revenue',
      '/marketing/retention',
      '/marketing/webchat',
      '/marketing/ads',
      '/marketing/reviews',
      '/marketing/spotfiller',
    ],
    children: [
      {
        id: 'marketing-leads',
        sectionHeader: 'LEAD GENERATION',
        labelKey: 'leads',
        label: 'Leads',
        icon: 'Funnel',
        route: '/marketing/leads',
        appId: 'app-leads',
      },
      {
        id: 'marketing-webchat',
        sectionHeader: 'LEAD GENERATION',
        labelKey: 'webchat',
        label: 'Lead widget',
        icon: 'ChatCircleDots',
        route: '/marketing/webchat',
        aliases: ['/marketing?tab=webchat'],
      },
      {
        id: 'marketing-ads',
        sectionHeader: 'LEAD GENERATION',
        labelKey: 'adsManager',
        label: 'Ads manager',
        icon: 'Megaphone',
        route: '/marketing/ads',
        badge: {
          type: 'status',
          value: 'New',
          variant: 'primary',
        },
      },
      {
        id: 'marketing-sequences',
        sectionHeader: 'NURTURE & CONVERT',
        labelKey: 'sequences',
        label: 'Sequences',
        icon: 'ArrowsClockwise',
        route: '/marketing/automations',
        appId: 'app-marketing-automations',
      },
      {
        id: 'marketing-one-off',
        sectionHeader: 'NURTURE & CONVERT',
        labelKey: 'oneOffMessages',
        label: 'One-off messages',
        icon: 'EnvelopeSimple',
        route: '/marketing/campaigns',
      },
      {
        id: 'marketing-referrals',
        sectionHeader: 'ORGANIC GROWTH',
        labelKey: 'referrals',
        label: 'Customer referrals',
        icon: 'ShareNetwork',
        route: '/customer-referrals',
        appId: 'app-referrals',
      },
      {
        id: 'marketing-reviews',
        sectionHeader: 'ORGANIC GROWTH',
        labelKey: 'reviews',
        label: 'Reviews',
        icon: 'Star',
        route: '/marketing/reviews',
        appId: 'app-reviews',
      },
      {
        id: 'marketing-spotfiller',
        sectionHeader: 'DEMAND GENERATION',
        labelKey: 'spotfiller',
        label: 'Spotfiller',
        icon: 'Sparkle',
        route: '/marketing/spotfiller',
        badge: {
          type: 'status',
          value: 'New',
          variant: 'primary',
        },
        appId: 'app-spotfiller',
      },
    ],
  },
  {
    id: 'community',
    labelKey: 'community',
    label: 'Community',
    icon: 'ChatsTeardrop',
    route: '/community',
    requiredPermissions: ['community.manage'],
    hasDividerAfter: true,
    appId: 'app-community',
    children: [
      {
        id: 'community-posts',
        sectionHeader: 'CONTENT',
        labelKey: 'yourPosts',
        label: 'Your Posts',
        icon: 'FileText',
        route: '/community',
      },
      {
        id: 'community-tiers',
        sectionHeader: 'ACCESS',
        labelKey: 'accessTiers',
        label: 'Access Tiers',
        icon: 'ShieldCheck',
        route: '/community/tiers',
      },
    ],
  },

  // ── GROUP 5: INSIGHTS & FINANCIALS ──
  {
    id: 'analytics',
    labelKey: 'analytics',
    label: 'Analytics',
    icon: 'ChartLineUp',
    route: '/analytics',
    requiredPermissions: ['finance.read'],
    appId: 'app-analytics-pro',
    children: [
      {
        id: 'analytics-insights',
        labelKey: 'insights',
        label: 'Insights',
        icon: 'TrendUp',
        route: '/analytics',
      },
      {
        id: 'analytics-funnels',
        labelKey: 'funnels',
        label: 'Funnels',
        icon: 'Funnel',
        route: '/analytics/funnels',
      },
      {
        id: 'analytics-reports',
        labelKey: 'reports',
        label: 'Reports',
        icon: 'FileText',
        route: '/analytics/reports',
      },
    ],
  },
  {
    id: 'financials',
    labelKey: 'financials',
    label: 'Financials',
    icon: 'Wallet',
    route: '/finance',
    requiredPermissions: ['finance.read'],
    aliases: ['/finance'],
    hasDividerAfter: true,
    children: [
      {
        id: 'financials-bookkeeping',
        labelKey: 'bookkeeping',
        label: 'Bookkeeping',
        icon: 'Wallet',
        route: '/finance',
        appId: 'app-automated-bookkeeping',
      },
    ],
  },
  {
    id: 'apps',
    labelKey: 'appsAndIntegrations',
    label: 'Apps & Integrations',
    icon: 'CirclesFour',
    route: '/apps',
    requiredPermissions: ['org.settings.read'],
    hasDividerAfter: true,
    children: [
      {
        id: 'apps-marketplace',
        labelKey: 'apps',
        label: 'Apps Marketplace',
        icon: 'CirclesFour',
        route: '/apps',
      },
      {
        id: 'apps-integrations',
        labelKey: 'integrations',
        label: 'Integrations',
        icon: 'ShareNetwork',
        route: '/apps/integrations',
        aliases: ['/apps?tab=integrations'],
      },
    ],
  },

  // ── PINNED BOTTOM: REFER & EARN (STUVIN PARITY) ──
  {
    id: 'refer-and-earn',
    labelKey: 'referAndEarn',
    label: 'Refer and Earn',
    icon: 'Gift',
    route: '/refer-stuvin',
    requiredPermissions: ['org.settings.read'],
    isPinnedBottom: true,
  },

  // ── PINNED BOTTOM: SETTINGS ──
  {
    id: 'settings',
    labelKey: 'settings',
    label: 'Settings',
    icon: 'Gear',
    route: '/settings',
    requiredPermissions: ['org.settings.read'],
    isPinnedBottom: true,
  },
]

/**
 * Set of all unique normalized pathnames configured across NAV_ITEMS_V2 routes and aliases.
 * Used to avoid false positive prefix matches (e.g. /appointments matching when user is on /appointments/reservations).
 */
const ALL_NAV_PATHNAMES: string[] = []

function collectAllNavPathnames(items: NavItemConfig[]) {
  for (const item of items) {
    if (item.route) {
      const p = item.route.split('?')[0]?.replace(/\/+$/, '')
      if (p && !ALL_NAV_PATHNAMES.includes(p)) {
        ALL_NAV_PATHNAMES.push(p)
      }
    }
    if (item.aliases) {
      for (const alias of item.aliases) {
        const p = alias.split('?')[0]?.replace(/\/+$/, '')
        if (p && !ALL_NAV_PATHNAMES.includes(p)) {
          ALL_NAV_PATHNAMES.push(p)
        }
      }
    }
    if (item.children) {
      collectAllNavPathnames(item.children)
    }
  }
}

collectAllNavPathnames(NAV_ITEMS_V2)

/**
 * Check if a route matches a navigation item (including children, query params, and aliases).
 */
export function isRouteActive(currentUrl: string, item: NavItemConfig): boolean {
  if (!currentUrl || !item) return false

  // Parse currentUrl
  const [rawCurrentPathname = '', currentQueryString = ''] = currentUrl.split('?')
  const currentPathname = rawCurrentPathname || ''
  const currentParams = new URLSearchParams(currentQueryString)

  const matchesSingleRoute = (targetRoute: string): boolean => {
    const [rawTargetPathname = '', targetQueryString = ''] = targetRoute.split('?')
    const targetPathname = rawTargetPathname || ''
    const targetParams = new URLSearchParams(targetQueryString)

    // Check pathname match:
    // 1. Exact match (e.g. /apps === /apps)
    // 2. Sub-path prefix match (e.g. /marketing/leads/123 starts with /marketing/leads/)
    const isExactMatch = currentPathname === targetPathname
    const isPrefixMatch = targetPathname !== '/' && currentPathname.startsWith(targetPathname + '/')

    if (!isExactMatch && !isPrefixMatch) {
      return false
    }

    // If it is only a prefix match (not exact match):
    // If there is another navigation route whose pathname is a longer, more specific match for currentPathname,
    // this less specific route should not be active (e.g. /appointments when currentUrl is /appointments/reservations).
    if (!isExactMatch && isPrefixMatch) {
      const hasMoreSpecificRoute = ALL_NAV_PATHNAMES.some(
        (other) =>
          other.length > targetPathname.length &&
          (currentPathname === other || currentPathname.startsWith(other + '/'))
      )
      if (hasMoreSpecificRoute) {
        return false
      }
    }

    // If targetRoute specified query parameters (e.g., ?tab=integrations or ?tab=products):
    if (targetQueryString) {
      // Every query param specified in targetRoute MUST match in currentUrl
      for (const [key, value] of targetParams.entries()) {
        if (currentParams.get(key) !== value) {
          return false
        }
      }
      return true
    }

    // If targetRoute does NOT have query parameters:
    // If this is a leaf child item in a multi-item submenu (e.g. Apps Marketplace /apps vs Integrations /apps?tab=integrations):
    const isTopLevelStandalone = item.id === 'settings' || item.id === 'dashboard' || item.id === 'onboarding' || Boolean(item.isPinnedBottom)
    const isLeaf = (!item.children || item.children.length === 0) && !isTopLevelStandalone

    if (isLeaf) {
      // If the currentUrl has a specific tab query param (e.g. tab=integrations, tab=discounts, etc.),
      // then a leaf item without any tab query param is NOT active (the specific child with tab=... is active instead).
      if (currentParams.has('tab') && currentParams.get('tab')) {
        return false
      }
    }

    return true
  }

  // 1. Direct match on item.route
  if (matchesSingleRoute(item.route)) {
    return true
  }

  // 2. Match on any alias
  if (item.aliases) {
    for (const alias of item.aliases) {
      if (matchesSingleRoute(alias)) {
        return true
      }
    }
  }

  // 3. If item has children, it is active if ANY child is active
  if (item.children && item.children.length > 0) {
    for (const child of item.children) {
      if (isRouteActive(currentUrl, child)) {
        return true
      }
    }
  }

  return false
}
