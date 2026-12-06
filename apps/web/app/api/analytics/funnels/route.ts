import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { prisma } from '@stuvin/db'

const percent = (numerator: number, denominator: number) =>
  denominator > 0 ? Math.round((numerator / denominator) * 100) : 0

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }
    await requirePermission(session.user.id, webCtx.organizationId, 'analytics.read')

    const rawDays = req.nextUrl.searchParams.get('days') ?? '30'
    const days = Number(rawDays)
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      return Response.json({ error: 'days phải từ 1 đến 365' }, { status: 400 })
    }

    const organizationId = webCtx.organizationId
    const sinceDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    // All stages use the same acquired-lead cohort. A later stage is only counted
    // when the lead can be linked to the preceding stage by customer identity.
    const leads = await prisma.lead.findMany({
      where: { organizationId, deletedAt: null, createdAt: { gte: sinceDate } },
      select: { id: true, source: true, convertedCustomerProfileId: true },
    })
    const customerIds = [...new Set(leads.flatMap((lead) =>
      lead.convertedCustomerProfileId ? [lead.convertedCustomerProfileId] : []))]

    const [trials, paidInvoices] = await Promise.all([
      prisma.enrollment.findMany({
        where: {
          organizationId,
          customerProfileId: { in: customerIds },
          isTrial: true,
          deletedAt: null,
          status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED', 'NO_SHOW', 'COMPLETED'] },
        },
        select: { id: true, customerProfileId: true, status: true },
      }),
      prisma.invoice.findMany({
        where: {
          organizationId,
          customerProfileId: { in: customerIds },
          status: 'PAID',
          amount: { gt: 0 },
        },
        select: { id: true, customerProfileId: true },
      }),
    ])

    const attended = trials.length > 0 ? await prisma.attendanceRecord.findMany({
      where: {
        organizationId,
        enrollmentId: { in: trials.map((trial) => trial.id) },
        status: { in: ['PRESENT', 'LATE'] },
        deletedAt: null,
      },
      select: { enrollmentId: true },
    }) : []
    const attendedEnrollmentIds = new Set(attended.map((record) => record.enrollmentId))
    const bookedCustomers = new Set(trials.map((trial) => trial.customerProfileId))
    const attendedCustomers = new Set(trials.filter((trial) =>
      trial.status === 'ATTENDED' || attendedEnrollmentIds.has(trial.id))
      .map((trial) => trial.customerProfileId))
    const invoiceCounts = new Map<string, number>()
    for (const invoice of paidInvoices) {
      if (invoice.customerProfileId) {
        invoiceCounts.set(invoice.customerProfileId, (invoiceCounts.get(invoice.customerProfileId) || 0) + 1)
      }
    }

    const stageCounts = [
      leads.length,
      leads.filter((lead) => lead.convertedCustomerProfileId && bookedCustomers.has(lead.convertedCustomerProfileId)).length,
      leads.filter((lead) => lead.convertedCustomerProfileId && attendedCustomers.has(lead.convertedCustomerProfileId)).length,
      leads.filter((lead) => lead.convertedCustomerProfileId && attendedCustomers.has(lead.convertedCustomerProfileId)
        && (invoiceCounts.get(lead.convertedCustomerProfileId) || 0) >= 1).length,
      leads.filter((lead) => lead.convertedCustomerProfileId && attendedCustomers.has(lead.convertedCustomerProfileId)
        && (invoiceCounts.get(lead.convertedCustomerProfileId) || 0) >= 2).length,
    ]
    const stageMeta = [
      ['LEADS', 'Khách hàng tiềm năng', 'Leads', '#4F46E5'],
      ['TRIAL_BOOKED', 'Đặt lịch tập thử', 'Trial booked', '#6366F1'],
      ['ATTENDED', 'Đã tham gia tập thử', 'Trial attended', '#0EA5E9'],
      ['PURCHASED', 'Đã thanh toán đơn hàng', 'Paid order', '#10B981'],
      ['REPEAT_PURCHASE', 'Thanh toán từ 2 đơn', 'Two paid orders', '#8B5CF6'],
    ] as const
    const stages = stageMeta.map(([key, name, nameEn, color], index) => ({
      id: `stage-${index + 1}`,
      key,
      name,
      nameEn,
      count: stageCounts[index] ?? 0,
      conversionRate: percent(stageCounts[index] ?? 0, stageCounts[0] ?? 0),
      dropoffRate: index === 0 ? 0 : percent(
        (stageCounts[index - 1] ?? 0) - (stageCounts[index] ?? 0),
        stageCounts[index - 1] ?? 0,
      ),
      color,
    }))

    const sourceGroups = new Map<string, { count: number; paid: number }>()
    for (const lead of leads) {
      const channel = lead.source || 'DIRECT'
      const group = sourceGroups.get(channel) || { count: 0, paid: 0 }
      group.count++
      if (lead.convertedCustomerProfileId && attendedCustomers.has(lead.convertedCustomerProfileId)
        && (invoiceCounts.get(lead.convertedCustomerProfileId) || 0) >= 1) group.paid++
      sourceGroups.set(channel, group)
    }
    const channels = [...sourceGroups.entries()].map(([channel, group]) => ({
      channel,
      count: group.count,
      convPct: percent(group.paid, group.count),
    }))

    return Response.json({ data: {
      periodDays: days,
      overallConversionRate: percent(stageCounts[3] ?? 0, stageCounts[0] ?? 0),
      retentionRate: percent(stageCounts[4] ?? 0, stageCounts[3] ?? 0),
      stages,
      channels,
    } })
  } catch (err) {
    return handleApiError(err)
  }
}
