import { describe, it, expect } from 'vitest'

describe('Inbox Recipient Name Resolution', () => {
  it('correctly maps customer profile fullName from id and userId', () => {
    const customers = [
      {
        id: 'cp_pusw_mai',
        userId: 'usr_cust_mai',
        fullName: 'Bùi Tuyết Mai (Phụ Huynh)',
        email: 'mai.bui@stuvin.com',
        phone: '0908765432',
      },
    ]

    const customerMap = new Map<string, (typeof customers)[0]>()
    for (const c of customers) {
      customerMap.set(c.id, c)
      if (c.userId) customerMap.set(c.userId, c)
    }

    // Lookup by ID
    const byId = customerMap.get('cp_pusw_mai')
    expect(byId?.fullName).toBe('Bùi Tuyết Mai (Phụ Huynh)')

    // Lookup by userId
    const byUserId = customerMap.get('usr_cust_mai')
    expect(byUserId?.fullName).toBe('Bùi Tuyết Mai (Phụ Huynh)')
  })

  it('client-side resolveSubjectName replaces technical IDs with contact fullName', () => {
    const contacts = [
      {
        id: 'cp_pusw_mai',
        fullName: 'Bùi Tuyết Mai (Phụ Huynh)',
        email: 'mai.bui@stuvin.com',
        phone: '0908765432',
        type: 'CUSTOMER' as const,
      },
    ]
    const teachers: any[] = []

    const resolveSubjectName = (subjectId?: string, currentName?: string) => {
      if (currentName && !currentName.startsWith('cp_') && !currentName.startsWith('usr_') && !currentName.startsWith('cust_')) {
        return currentName
      }
      if (!subjectId) return currentName || ''
      const contact = contacts.find((c) => c.id === subjectId)
      if (contact?.fullName) return contact.fullName
      const teacher = teachers.find((t) => t.id === subjectId)
      if (teacher?.fullName) return teacher.fullName
      return currentName || subjectId
    }

    // If currentName is cp_pusw_mai
    expect(resolveSubjectName('cp_pusw_mai', 'cp_pusw_mai')).toBe('Bùi Tuyết Mai (Phụ Huynh)')

    // If currentName is already proper name
    expect(resolveSubjectName('cp_pusw_mai', 'Bùi Tuyết Mai (Phụ Huynh)')).toBe('Bùi Tuyết Mai (Phụ Huynh)')

    // If currentName is undefined
    expect(resolveSubjectName('cp_pusw_mai', undefined)).toBe('Bùi Tuyết Mai (Phụ Huynh)')
  })
})
