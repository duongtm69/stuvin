import { describe, it, expect, beforeEach } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import { SearchService } from '../src/index'

describe('Global Search Domain Service Tests', () => {
  const orgId = 'test_org_search_service'
  let searchService: SearchService

  beforeEach(async () => {
    searchService = new SearchService()

    await platformPrisma.organization.upsert({
      where: { id: orgId },
      create: { id: orgId, name: 'Search Test Org', slug: 'search-test' },
      update: {},
    })

    // Seed test records
    await platformPrisma.customerProfile.upsert({
      where: { id: 'cust_search_01' },
      create: {
        id: 'cust_search_01',
        organizationId: orgId,
        fullName: 'Nguyễn Văn Tìm Kiếm',
        code: 'CUST-SEARCH-01',
        phone: '0988776655',
        email: 'timkiem@stuvin.test',
      },
      update: {},
    })

    await platformPrisma.staffProfile.upsert({
      where: { id: 'staff_search_01' },
      create: {
        id: 'staff_search_01',
        organizationId: orgId,
        fullName: 'Trần Thị Giảng Viên',
        phone: '0911223344',
      },
      update: {},
    })

    await platformPrisma.instructorProfile.upsert({
      where: { id: 'teacher_search_01' },
      create: {
        id: 'teacher_search_01',
        organizationId: orgId,
        staffProfileId: 'staff_search_01',
        fullName: 'Trần Thị Giảng Viên',
      },
      update: {},
    })

    await platformPrisma.classSchedule.upsert({
      where: { id: 'class_search_01' },
      create: {
        id: 'class_search_01',
        organizationId: orgId,
        instructorProfileId: 'teacher_search_01',
        name: 'Lớp Nhảy Hiện Đại Kpop Cơ Bản',
        startAt: new Date(),
        endAt: new Date(Date.now() + 3600000),
        recurringRule: 'FREQ=WEEKLY',
        maxCapacity: 20,
      },
      update: {},
    })
  })

  it('1. Searches across multiple entity types with a common term', async () => {
    const results = await searchService.search(orgId, 'Nguyễn')
    expect(results.length).toBeGreaterThan(0)
    const customerResult = results.find((r) => r.type === 'customer')
    expect(customerResult).toBeDefined()
    expect(customerResult?.title).toContain('Nguyễn')
    expect(customerResult?.url).toBeDefined()
  })

  it('2. Finds class schedule by class name keyword', async () => {
    const results = await searchService.search(orgId, 'Kpop')
    expect(results.length).toBeGreaterThan(0)
    const classResult = results.find((r) => r.type === 'class')
    expect(classResult).toBeDefined()
    expect(classResult?.title).toContain('Kpop')
  })

  it('3. Finds teacher by teacher name keyword', async () => {
    const results = await searchService.search(orgId, 'Giảng Viên')
    expect(results.length).toBeGreaterThan(0)
    const teacherResult = results.find((r) => r.type === 'teacher')
    expect(teacherResult).toBeDefined()
    expect(teacherResult?.title).toContain('Giảng Viên')
  })

  it('4. Filters search by specific entity types', async () => {
    const results = await searchService.search(orgId, 'Nguyễn', { types: ['class'] })
    expect(results.every((r) => r.type === 'class')).toBe(true)
  })

  it('5. Returns empty array for blank or whitespace query', async () => {
    const results = await searchService.search(orgId, '   ')
    expect(results).toEqual([])
  })
})
