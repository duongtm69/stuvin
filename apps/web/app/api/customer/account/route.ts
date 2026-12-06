import { NextRequest, NextResponse } from 'next/server'
import { headers, cookies } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma, withTenantContext, type Prisma } from '@stuvin/db'
import { findAccountStudioIds, requireAccountStudio, getAccountFeedEmailEnabled } from '@/lib/account-notification-settings'

export const dynamic = 'force-dynamic'

function getOrganizationContactEmail(org: { settings: Prisma.JsonValue }): string {
  const settings = org.settings
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return ''
  for (const key of ['business', 'brand']) {
    const nested = settings[key]
    if (nested && typeof nested === 'object' && !Array.isArray(nested) && typeof nested.email === 'string') return nested.email
  }
  return typeof settings.email === 'string' ? settings.email : ''
}

export async function GET(_req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id, disabledAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        studioTwoFactorEnabled: true,
        createdAt: true,
      },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    // Split first name and last name cleanly
    const cleanName = (user.name || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim()
    const nameParts = cleanName.split(/\s+/).filter(Boolean)
    let firstName = ''
    let lastName = ''
    if (nameParts.length === 0) {
      firstName = ''
      lastName = ''
    } else if (nameParts.length === 1) {
      firstName = nameParts[0] || ''
      lastName = ''
    } else {
      firstName = nameParts[0] || ''
      lastName = nameParts.slice(1).join(' ') || ''
    }

    const twoFactorEnabled = user.studioTwoFactorEnabled
    const organizationIds = await findAccountStudioIds(user.id)
    // Fetch each studio sequentially so multiple interactive transactions do not contend on pool connections or hit P2028 during dev compilation.
    const loadStudioAccountData = (organizationId: string) =>
      withTenantContext(organizationId, async tx => {
        await requireAccountStudio(tx, user.id, organizationId)
        const profiles = await tx.customerProfile.findMany({
          where: {
            userId: user.id,
            organizationId,
            status: { not: 'ARCHIVED' },
            deletedAt: null,
          },
          include: {
            organization: {
              select: {
                id: true,
                name: true,
                slug: true,
                logo: true,
                settings: true,
              },
            },
            relationships: {
              where: {
                relationshipType: { in: ['PARENT', 'GUARDIAN'] },
                deletedAt: null,
                status: 'ACTIVE',
              },
              include: {
                relatedCustomer: {
                  include: {
                    user: {
                      select: { id: true, name: true, email: true, image: true },
                    },
                  },
                },
              },
            },
            relatedRelationships: {
              where: {
                relationshipType: 'DEPENDENT',
                deletedAt: null,
                status: 'ACTIVE',
              },
              include: {
                customer: {
                  include: {
                    user: {
                      select: { id: true, name: true, email: true, image: true },
                    },
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        })
        const [memberships, preferences] = await Promise.all([
          tx.membership.findMany({
            where: { organizationId, userId: user.id, deletedAt: null },
            include: { organization: { select: { id: true, name: true, slug: true, logo: true, settings: true } } },
          }),
          tx.userNotificationPreference.findMany({ where: { organizationId, userId: user.id } }),
        ])
        return { profiles, memberships, preferences }
      })

    const studioData: Array<Awaited<ReturnType<typeof loadStudioAccountData>>> = []
    for (const organizationId of organizationIds) {
      studioData.push(await loadStudioAccountData(organizationId))
    }

    const feedNotification = await getAccountFeedEmailEnabled(user.id)
    const customerProfiles = studioData.flatMap(studio => studio.profiles)
    const memberships = studioData.flatMap(studio => studio.memberships)
    const prefs = studioData.flatMap(studio => studio.preferences)

    // Extract unique hosts
    const hostMap = new Map<string, { id: string; name: string; slug: string; logo: string | null; email: string }>()

    for (const cp of customerProfiles) {
      if (cp.organization && !hostMap.has(cp.organization.id)) {
        hostMap.set(cp.organization.id, {
          id: cp.organization.id,
          name: cp.organization.name,
          slug: cp.organization.slug,
          logo: cp.organization.logo,
          email: getOrganizationContactEmail(cp.organization),
        })
      }
    }

    for (const m of memberships) {
      if (m.organization && !hostMap.has(m.organization.id)) {
        hostMap.set(m.organization.id, {
          id: m.organization.id,
          name: m.organization.name,
          slug: m.organization.slug,
          logo: m.organization.logo,
          email: getOrganizationContactEmail(m.organization),
        })
      }
    }

    const hosts = Array.from(hostMap.values())

    // Extract Parent Accounts
    const parentAccounts: Array<{
      id: string
      name: string
      email: string
      since: string
      avatar: string | null
    }> = []

    const seenParentIds = new Set<string>()

    for (const profile of customerProfiles) {
      for (const rel of profile.relationships || []) {
        const parent = rel.relatedCustomer
        if (parent && !parent.deletedAt && parent.status !== 'ARCHIVED' && !seenParentIds.has(parent.id)) {
          seenParentIds.add(parent.id)
          parentAccounts.push({
            id: parent.id,
            name: parent.fullName || parent.user?.name || 'Parent',
            email: parent.email || parent.user?.email || '',
            since: (rel.effectiveDate || rel.createdAt || profile.createdAt).toISOString(),
            avatar: parent.avatarUrl || parent.user?.image || null,
          })
        }
      }

      for (const rel of profile.relatedRelationships || []) {
        const parent = rel.customer
        if (parent && !seenParentIds.has(parent.id)) {
          seenParentIds.add(parent.id)
          parentAccounts.push({
            id: parent.id,
            name: parent.fullName || parent.user?.name || 'Parent',
            email: parent.email || parent.user?.email || '',
            since: (rel.effectiveDate || rel.createdAt || profile.createdAt).toISOString(),
            avatar: parent.avatarUrl || parent.user?.image || null,
          })
        }
      }
    }

    const hostSettings = hosts.map((host) => {
      const marketingPref = prefs.find(
        (p) =>
          p.organizationId === host.id &&
          p.notificationType === 'MARKETING' &&
          p.channel === 'EMAIL',
      )
      const transactionalPref = prefs.find(
        (p) =>
          p.organizationId === host.id &&
          p.notificationType === 'TRANSACTIONAL' &&
          p.channel === 'EMAIL',
      )

      return {
        organizationId: host.id,
        name: host.name,
        slug: host.slug,
        logo: host.logo,
        email: host.email,
        marketingEnabled: marketingPref ? marketingPref.enabled : true,
        transactionalEnabled: transactionalPref ? transactionalPref.enabled : true,
      }
    })

    // Open Member Accounts for Account Deletion block
    const openMemberAccounts = hosts.map((host) => ({
      organizationId: host.id,
      name: host.name,
      logo: host.logo,
      email: host.email,
    }))

    const cookieStore = await cookies()
    const currentLocale = cookieStore.get('stuvin_locale')?.value || 'en'
    const currentDateFormat = cookieStore.get('stuvin_date_format')?.value || (currentLocale === 'vi' ? 'vi' : 'en')

    return NextResponse.json({
      success: true,
      data: {
        user: {
          id: user.id,
          firstName,
          lastName,
          name: user.name,
          email: user.email,
          image: user.image,
          language: currentLocale,
          dateFormat: currentDateFormat,
          twoFactorEnabled,
          createdAt: user.createdAt,
        },
        parentAccounts,
        feedNotification,
        hosts: hostSettings,
        openMemberAccounts,
      },
    })
  } catch (error: unknown) {
    console.error('[API Customer Account] Error getting account details:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 },
    )
  }
}
