import { withTenantContext } from '@stuvin/db'
import type { UnifiedSearchResult } from './search.types'

export class SearchRepository {

  async searchCustomers(organizationId: string, query: string, limit: number): Promise<UnifiedSearchResult[]> {
    const records = await withTenantContext(organizationId, async (tx) => {
      return tx.customerProfile.findMany({
        where: {
          organizationId,
          deletedAt: null,
          OR: [
            { fullName: { contains: query, mode: 'insensitive' } },
            { phone: { contains: query, mode: 'insensitive' } },
            { email: { contains: query, mode: 'insensitive' } },
            { code: { contains: query, mode: 'insensitive' } },
          ],
        },
        take: limit,
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
          code: true,
          status: true,
        },
      })
    })

    return records.map((r) => ({
      id: r.id,
      type: 'customer',
      title: r.fullName,
      subtitle: [r.code, r.phone, r.email].filter(Boolean).join(' • ') || undefined,
      meta: { status: r.status, code: r.code },
      url: `/customers/${r.id}`,
    }))
  }

  async searchTeachers(organizationId: string, query: string, limit: number): Promise<UnifiedSearchResult[]> {
    const records = await withTenantContext(organizationId, async (tx) => {
      return tx.instructorProfile.findMany({
        where: {
          organizationId,
          deletedAt: null,
          OR: [
            { fullName: { contains: query, mode: 'insensitive' } },
            { staffProfile: { fullName: { contains: query, mode: 'insensitive' } } },
            { staffProfile: { phone: { contains: query, mode: 'insensitive' } } },
            { staffProfile: { email: { contains: query, mode: 'insensitive' } } },
          ],
        },
        take: limit,
        select: {
          id: true,
          fullName: true,
          status: true,
          staffProfile: {
            select: {
              fullName: true,
              phone: true,
              email: true,
            },
          },
        },
      })
    })

    return records.map((r) => {
      const name = r.staffProfile?.fullName || r.fullName
      const phone = r.staffProfile?.phone
      const email = r.staffProfile?.email
      return {
        id: r.id,
        type: 'teacher' as const,
        title: name,
        subtitle: [phone, email].filter(Boolean).join(' • ') || undefined,
        meta: { status: r.status },
        url: `/team?tab=instructors&instructorId=${r.id}`,
      }
    })
  }

  async searchClasses(organizationId: string, query: string, limit: number): Promise<UnifiedSearchResult[]> {
    const records = await withTenantContext(organizationId, async (tx) => {
      return tx.classSchedule.findMany({
        where: {
          organizationId,
          deletedAt: null,
          name: { contains: query, mode: 'insensitive' },
        },
        take: limit,
        select: {
          id: true,
          name: true,
          status: true,
          maxCapacity: true,
        },
      })
    })

    return records.map((r) => ({
      id: r.id,
      type: 'class',
      title: r.name,
      subtitle: `Sĩ số tối đa: ${r.maxCapacity}`,
      meta: { status: r.status },
      url: `/classes/${r.id}`,
    }))
  }

  async searchLeads(organizationId: string, query: string, limit: number): Promise<UnifiedSearchResult[]> {
    const records = await withTenantContext(organizationId, async (tx) => {
      return tx.lead.findMany({
        where: {
          organizationId,
          deletedAt: null,
          OR: [
            { displayName: { contains: query, mode: 'insensitive' } },
            { phone: { contains: query, mode: 'insensitive' } },
            { email: { contains: query, mode: 'insensitive' } },
          ],
        },
        take: limit,
        select: {
          id: true,
          displayName: true,
          phone: true,
          email: true,
          lifecycleStatus: true,
        },
      })
    })

    return records.map((r) => ({
      id: r.id,
      type: 'lead',
      title: r.displayName || 'Khách hàng tiềm năng',
      subtitle: [r.phone, r.email].filter(Boolean).join(' • ') || undefined,
      meta: { status: r.lifecycleStatus },
      url: `/marketing/leads/${r.id}`,
    }))
  }

  async searchInvoices(organizationId: string, query: string, limit: number): Promise<UnifiedSearchResult[]> {
    const records = await withTenantContext(organizationId, async (tx) => {
      return tx.invoice.findMany({
        where: {
          organizationId,
          paymentCode: { contains: query, mode: 'insensitive' },
        },
        take: limit,
        select: {
          id: true,
          paymentCode: true,
          amount: true,
          status: true,
        },
      })
    })

    return records.map((r) => ({
      id: r.id,
      type: 'invoice',
      title: `Mã hóa đơn: ${r.paymentCode}`,
      subtitle: `${r.amount.toLocaleString()} VNĐ • ${r.status}`,
      meta: { amount: r.amount, status: r.status },
      url: `/finance?invoice=${r.id}`,
    }))
  }
}
