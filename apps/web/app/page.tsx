import { getTenantContext } from '@/lib/tenant'
import { getLocale } from 'next-intl/server'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicHero } from '@/components/marketing/hero'
import { PublicStudioGallery } from '@/components/marketing/studio-gallery'
import { PublicStatsSection } from '@/components/marketing/stats-section'
import { PublicFeaturesBento } from '@/components/marketing/features-bento'
import { PublicTestimonialQuote } from '@/components/marketing/testimonial-quote'
import { PublicOpenSourceSection } from '@/components/marketing/open-source-section'
import { PublicSolutionsGrid } from '@/components/marketing/solutions-grid'
import { PublicPricingSection } from '@/components/marketing/pricing-section'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicStudioPage } from '@/components/public/public-studio-page'
import { prisma, withTenantContext } from '@stuvin/db'
import { listBlogPosts } from '@stuvin/blog'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const activeLocale = await getLocale()
  const isVi = activeLocale !== 'en'
  // If request is from a tenant subdomain (e.g. pilot-studio.localhost:4000)
  const tenant = await getTenantContext()
  if (tenant) {
    // Preload studio data and today's sessions for instant public page render
    const org = await prisma.organization.findUnique({
      where: { id: tenant.organizationId },
      select: {
        id: true,
        name: true,
        slug: true,
        logo: true,
        timezone: true,
        locale: true,
        currency: true,
        settings: true,
        planTier: true,
      },
    })

    if (org) {
      const orgTimezone = org.timezone || 'Asia/Ho_Chi_Minh'
      const todayStr = (() => {
        try {
          return new Intl.DateTimeFormat('en-CA', {
            timeZone: orgTimezone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date())
        } catch {
          return new Date().toISOString().slice(0, 10)
        }
      })()

      const initialData = await withTenantContext(org.id, async (tx) => {
        const targetMid = new Date(`${todayStr}T12:00:00.000Z`)
        const windowStart = new Date(targetMid.getTime() - 36 * 3600 * 1000)
        const windowEnd = new Date(targetMid.getTime() + 36 * 3600 * 1000)

        const todayStartUtc = new Date(`${todayStr}T00:00:00.000Z`)
        const upcomingWindowStart = new Date(todayStartUtc.getTime() - 14 * 3600 * 1000)

        const [
          rawInstructors,
          locations,
          candidateSessions,
          upcomingRaw,
          monthDotsRaw,
          rawOfferings,
          allStudioSchedules,
          customerTags,
        ] = await Promise.all([
          tx.instructorProfile.findMany({
            where: { organizationId: org.id, deletedAt: null },
            include: { staffProfile: true },
            orderBy: { createdAt: 'asc' },
          }),
          tx.location.findMany({
            where: { organizationId: org.id, status: 'ACTIVE', deletedAt: null },
            select: { id: true, name: true, address: true },
            orderBy: { name: 'asc' },
          }),
          tx.classSession.findMany({
            where: {
              organizationId: org.id,
              deletedAt: null,
              status: { not: 'CANCELLED' },
              startsAt: { gte: windowStart, lte: windowEnd },
            },
            include: {
              enrollments: {
                where: { status: { in: ['ACTIVE', 'BOOKED'] }, deletedAt: null },
                select: { id: true },
              },
              checkoutSessions: {
                where: { status: 'HELD', holdExpiresAt: { gt: new Date() } },
                select: { id: true },
              },
            },
            orderBy: { startsAt: 'asc' },
          }),
          tx.classSession.findMany({
            where: {
              organizationId: org.id,
              deletedAt: null,
              status: { not: 'CANCELLED' },
              startsAt: { gte: upcomingWindowStart },
            },
            include: {
              enrollments: {
                where: { status: { in: ['ACTIVE', 'BOOKED'] }, deletedAt: null },
                select: { id: true },
              },
              checkoutSessions: {
                where: { status: 'HELD', holdExpiresAt: { gt: new Date() } },
                select: { id: true },
              },
            },
            orderBy: { startsAt: 'asc' },
            take: 500,
          }),
          tx.classSession.findMany({
            where: {
              organizationId: org.id,
              deletedAt: null,
              status: { not: 'CANCELLED' },
              startsAt: {
                gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
                lte: new Date(new Date().getFullYear(), new Date().getMonth() + 3, 0),
              },
            },
            select: { startsAt: true },
          }),
          tx.offering.findMany({
            where: { organizationId: org.id, status: 'ACTIVE', deletedAt: null },
            include: {
              prices: {
                where: { status: 'ACTIVE', deletedAt: null },
                orderBy: { effectiveFrom: 'desc' },
                take: 1,
              },
            },
            orderBy: { createdAt: 'asc' },
          }),
          tx.classSchedule.findMany({
            where: { organizationId: org.id, deletedAt: null },
            select: { id: true, classType: true, tags: true },
          }),
          tx.customerTagDefinition.findMany({
            where: { organizationId: org.id, status: 'ACTIVE', deletedAt: null },
            select: { name: true },
          }),
        ])

        const availableClassTypes = Array.from(
          new Set(allStudioSchedules.map((s) => s.classType || 'CLASS')),
        )

        const allTags = Array.from(
          new Set(
            [
              ...customerTags.map((t) => t.name.trim()),
              ...allStudioSchedules.flatMap((s) => (Array.isArray(s.tags) ? s.tags : []).map((t) => t.trim())),
            ].filter(Boolean),
          ),
        )

        const formatLocalDate = (date: Date) => {
          try {
            return new Intl.DateTimeFormat('en-CA', {
              timeZone: orgTimezone,
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(date)
          } catch {
            return date.toISOString().slice(0, 10)
          }
        }

        const sessions = candidateSessions.filter(
          (s) => formatLocalDate(s.startsAt) === todayStr,
        )

        const allScheduleIds = Array.from(
          new Set([
            ...sessions.map((s) => s.classScheduleId),
            ...upcomingRaw.map((s) => s.classScheduleId),
          ]),
        )

        const schedules = await tx.classSchedule.findMany({
          where: { id: { in: allScheduleIds }, organizationId: org.id, deletedAt: null },
          include: {
            location: true,
            enrollments: {
              where: { status: 'ACTIVE', deletedAt: null },
              select: { id: true },
            },
          },
        })

        const scheduleMap = new Map(schedules.map((s) => [s.id, s]))
        const teachers = rawInstructors.map((i) => ({
          id: i.id,
          fullName: i.staffProfile?.fullName ?? (isVi ? 'Huấn luyện viên' : 'Instructor'),
          avatarUrl: i.staffProfile?.avatarUrl ?? null,
          specialties: i.specialties,
        }))
        const teacherMap = new Map(teachers.map((t) => [t.id, t]))

        const orgSettings = (typeof org.settings === 'object' && org.settings !== null ? org.settings : {}) as Record<string, unknown>
        const businessInfo = (typeof orgSettings.business === 'object' && orgSettings.business !== null ? orgSettings.business : {}) as Record<string, unknown>
        const brandInfo = (typeof orgSettings.brand === 'object' && orgSettings.brand !== null ? orgSettings.brand : {}) as Record<string, unknown>
        const removeBrandingConfigured = brandInfo.removeBranding === true
        const canRemoveBranding = org.planTier === 'SCALE' || org.planTier === 'PRO' || org.planTier === 'ENTERPRISE' || org.planTier === 'PROFESSIONAL'
        const hideBranding = Boolean(removeBrandingConfigured && canRemoveBranding)

        const formatSession = (session: typeof candidateSessions[0]) => {
          const schedule = scheduleMap.get(session.classScheduleId)
          if (!schedule) return null

          const teacherId = session.overrideInstructorProfileId || schedule.instructorProfileId || (session as any).overrideTeacherId || (schedule as any).teacherId
          const teacher = teacherId ? teacherMap.get(teacherId) : null
          const teacherName = teacher?.fullName || (isVi ? 'Đội ngũ Huấn luyện viên' : 'Instructor Team')
          const teacherAvatar = teacher?.avatarUrl || null

          const maxCap = schedule.maxCapacity ?? 15
          const confirmedCount = session.enrollments?.length ?? 0
          const holdCount = (session as any).checkoutSessions?.length ?? 0
          const enrolledCount = confirmedCount + holdCount
          const spotsLeft = Math.max(0, maxCap - enrolledCount)

          const startMs = new Date(session.startsAt).getTime()
          const endMs = new Date(session.endsAt).getTime()
          const durationMinutes = Math.max(15, Math.round((endMs - startMs) / 60000))

          const priceAmount = schedule.enrollmentFeeAmount
            ? Number(schedule.enrollmentFeeAmount)
            : 0

          return {
            id: session.id,
            classScheduleId: schedule.id,
            name: schedule.name,
            description: schedule.description || (isVi ? 'Lớp học chất lượng cao cùng huấn luyện viên chuyên nghiệp tại studio.' : 'High-quality studio class led by experienced instructors.'),
            startsAt: session.startsAt.toISOString(),
            endsAt: session.endsAt.toISOString(),
            durationMinutes,
            teacherId,
            teacherName,
            teacherAvatar,
            teacherBio: teacher?.specialties ? teacher.specialties.join(', ') : null,
            locationId: schedule.locationId || null,
            locationName: schedule.location?.name || (isVi ? 'Studio chính' : 'Main Studio'),
            locationAddress: schedule.location?.address || (businessInfo.address as string | undefined) || '',
            priceAmount,
            currency: schedule.enrollmentFeeCurrency || org.currency || 'VND',
            maxCapacity: maxCap,
            enrolledCount,
            spotsLeft,
            status: session.status,
            classType: schedule.classType || 'CLASS',
            tags: Array.isArray(schedule.tags) ? schedule.tags : [],
            bannerImageUrl: (schedule as any).bannerImageUrl || null,
          }
        }

        const formattedSessions = sessions.map(formatSession).filter(Boolean)
        const upcomingFiltered = upcomingRaw.filter(
          (s) => formatLocalDate(s.startsAt) >= todayStr,
        )
        const formattedUpcoming = upcomingFiltered.map(formatSession).filter(Boolean)

        const datesWithSessions = Array.from(
          new Set(monthDotsRaw.map((s) => formatLocalDate(s.startsAt))),
        )

        const offerings = rawOfferings.map((off) => ({
          id: off.id,
          name: off.name,
          description: off.description || '',
          type: off.type,
          price: off.prices[0] ? Number(off.prices[0].amount) : 0,
          currency: off.prices[0]?.currency || org.currency || 'VND',
        }))

        const appointmentServices = rawOfferings
          .filter((off) => off.type === 'SERVICE')
          .map((off) => {
            let category = 'Appointments'
            let cleanDesc = off.description || ''
            const matchCategory = cleanDesc.match(/^\[(.*?)\]\s*(.*)$/s)
            if (matchCategory && matchCategory[1]) {
              category = matchCategory[1].trim()
              cleanDesc = matchCategory[2] ? matchCategory[2].trim() : ''
            } else if (cleanDesc.includes('Corporate Event') || off.name.includes('Corporate')) {
              category = 'Corporate Event'
            } else if (cleanDesc.includes('Space Rental') || off.name.includes('Rental')) {
              category = 'Space Rental'
            } else if (cleanDesc.includes('Private Yoga') || off.name.includes('Yoga') || cleanDesc.includes('Pilates') || off.name.includes('Pilates')) {
              category = 'Private Yoga (1-on-1 or group)'
            } else {
              category = 'Private 1-on-1'
            }

            let durationMinutes = 60
            const matchDurationMin = (off.name + ' ' + cleanDesc).match(/(\d+)\s*(?:min|phút)/i)
            const matchDurationHr = (off.name + ' ' + cleanDesc).match(/(\d+)\s*(?:hr|hour|giờ)/i)
            if (matchDurationMin && matchDurationMin[1]) {
              durationMinutes = parseInt(matchDurationMin[1], 10)
            } else if (matchDurationHr && matchDurationHr[1]) {
              durationMinutes = parseInt(matchDurationHr[1], 10) * 60
            }

            return {
              id: off.id,
              name: off.name,
              description: cleanDesc,
              category,
              durationMinutes,
              price: off.prices[0] ? Number(off.prices[0].amount) : 0,
              currency: off.prices[0]?.currency || org.currency || 'VND',
            }
          })

        return {
          organization: {
            id: org.id,
            name: org.name,
            slug: org.slug,
            logo: org.logo || (brandInfo.logoUrl as string | undefined) || null,
            bio: ((businessInfo.bio as string | undefined)?.trim() || (businessInfo.description as string | undefined)?.trim()) || null,
            address: (businessInfo.address as string | undefined) || '',
            phone: (businessInfo.phone as string | undefined) || '',
            email: (businessInfo.email as string | undefined) || '',
            openingHours: (businessInfo.openingHours as string | undefined) || '',
            website: (businessInfo.website as string | undefined) || '',
            instagram: (businessInfo.instagram as string | undefined) || '',
            facebook: (businessInfo.facebook as string | undefined) || '',
            amenities: Array.isArray(businessInfo.amenities) ? (businessInfo.amenities as string[]) : [],
            timezone: orgTimezone,
            locale: org.locale || 'vi-VN',
            currency: org.currency || 'VND',
            hideBranding,
          },
          selectedDate: todayStr,
          teachers,
          locations,
          sessions: formattedSessions,
          upcomingSessions: formattedUpcoming,
          datesWithSessions,
          offerings,
          appointmentServices,
          availableClassTypes,
          allTags,
        }
      })

      return <PublicStudioPage initialData={initialData as any} slug={tenant.slug} />
    }
  }

  // Preload latest 3 posts from Guides & Tools for the solutions grid
  let latestGuides: Array<{
    id: string
    title: string
    slug: string
    excerpt: string | null
    coverImage: string | null
    readingTimeMinutes: number | null
    category: { name: string; slug: string } | null
  }> = []

  try {
    const { posts } = await listBlogPosts({
      categorySlug: 'guides-tools',
      limit: 3,
      page: 1,
      status: 'PUBLISHED',
    })
    latestGuides = posts.map((p) => ({
      id: p.id,
      title: p.title,
      slug: p.slug,
      excerpt: p.excerpt || null,
      coverImage: p.featuredImage || null,
      readingTimeMinutes: p.readingTimeMinutes || null,
      category: p.category ? { name: p.category.name, slug: p.category.slug } : null,
    }))
  } catch (err) {
    console.error('Failed to load latest guides for homepage:', err)
  }

  // Root domain (stuvin.com or localhost:4000) — render STUVIN Public Marketing Landing Page
  return (
    <div style={{ backgroundColor: '#0F172A', color: '#F8FAFC', minHeight: '100dvh' }}>
      <PublicNavbar />
      <main>
        {/* Upper Curtain Sheet: Has higher z-index and rounded bottom corners in PublicSolutionsGrid */}
        <div id="curtain-upper" style={{ position: 'relative', zIndex: 10 }}>
          <PublicHero />
          <PublicStudioGallery />
          <PublicStatsSection />
          <PublicFeaturesBento />
          <PublicTestimonialQuote />
          <PublicOpenSourceSection />
          <PublicSolutionsGrid articles={latestGuides} />
        </div>

        {/* Sticky Reveal Wrapper: Stays stuck to bottom of viewport while upper curtain lifts off */}
        <div
          id="wrap-footer-reveal"
          style={{
            position: 'sticky',
            bottom: 0,
            zIndex: 1,
          }}
        >
          <PublicPricingSection />
        </div>

        {/* Attached Footer: in normal flow right below the reveal, moving together without covering the photo */}
        <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
          <PublicFooter />
        </div>
      </main>
    </div>
  )
}
