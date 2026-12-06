import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(process.cwd(), '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

describe('D08-S02 team, staff and payroll regression guards', () => {
  it('uses the canonical invitation authority on every team invitation surface', () => {
    const acceptRoute = read('apps/web/app/api/organization/team/accept/route.ts')
    const inviteRoute = read('apps/web/app/api/organization/team/invite/route.ts')
    const staffRoute = read('apps/web/app/api/staff-accounts/route.ts')

    expect(acceptRoute).toContain('acceptInvitation(')
    expect(acceptRoute).not.toContain('teamInvitation')
    expect(inviteRoute).not.toContain('teamInvitation')
    expect(staffRoute).not.toContain('teamInvitation')
  })

  it('removes undefined staff.read permission literals from teacher routes', () => {
    const listRoute = read('apps/web/app/api/teachers/route.ts')
    const detailRoute = read('apps/web/app/api/teachers/[id]/route.ts')
    expect(listRoute).toContain("'team.read'")
    expect(detailRoute).toContain("'team.read'")
    expect(`${listRoute}\n${detailRoute}`).not.toContain("'staff.read'")
  })

  it('keeps historical pay rates forward-only and tenant-contextualized', () => {
    const service = read('packages/team/src/pay-rate.service.ts')
    const route = read('apps/web/app/api/payroll/pay-rates/route.ts')
    expect(service).toContain('withTenantContext(')
    expect(service).toContain('type: data.type')
    expect(service).toContain('effectiveTo: effectiveFrom')
    expect(route).toContain('PayRateService.setEffectiveRates(')
    expect(route).not.toContain('tx.payRate.update(')
    expect(route).not.toContain('Auto-seed')
  })

  it('uses AttendanceRecord PRESENT/LATE as the sole payroll headcount authority', () => {
    const payroll = read('packages/payroll/src/payroll.service.ts')
    expect(payroll).toContain("status: { in: ['PRESENT', 'LATE'] }")
    expect(payroll).not.toContain('Math.max(attendedEnrollmentsCount')
    expect(payroll).not.toContain("status: 'ATTENDED'")
  })

  it('does not overload StaffHour.payRateId and does not mutate on GET', () => {
    const hoursRoute = read('apps/web/app/api/payroll/hours/route.ts')
    const schema = read('packages/db/prisma/schema.prisma')
    expect(schema).toContain('status StaffHourStatus @default(PENDING)')
    expect(hoursRoute).toContain("status: 'APPROVED'")
    expect(hoursRoute).not.toContain('payRateId: status')
    expect(hoursRoute).not.toContain('Auto-seed')
  })

  it('serves instructor earnings from live API data without hardcoded financial figures', () => {
    const page = read('apps/web/app/teacher/payroll/page.tsx')
    const route = read('apps/web/app/api/instructor/payroll/route.ts')
    expect(page).toContain("fetch('/api/instructor/payroll'")
    expect(page).not.toContain('12650000')
    expect(route).toContain('sessionPayrollRecord.findMany')
  })

  it('neutralizes spreadsheet formulas in CSV text fields', () => {
    const reportsRoute = read('apps/web/app/api/analytics/reports/route.ts')
    expect(reportsRoute).toContain("/^[=+\\-@]/")
    expect(reportsRoute).toContain('csvCell(t.name)')
    expect(reportsRoute).toContain('csvCell(t.role)')
  })

  it('keeps hourly rates truthful, tenant-scoped and historically versioned', () => {
    const route = read('apps/web/app/api/payroll/hourly-rates/route.ts')
    expect(route).toContain('withTenantContext(')
    expect(route).toContain('PayRateService.setEffectiveRate(')
    expect(route).toContain('PayRateService.retireEffectiveRate(')
    expect(route).not.toContain('hr-default-')
    expect(route).not.toContain('instructorProfile.create(')
    expect(route).not.toContain('payRate.update(')
  })

  it('uses tenant transactions across workforce services and payroll component replacement', () => {
    const workforce = [
      'packages/team/src/staff-hour.service.ts',
      'packages/team/src/staff-shift.service.ts',
      'packages/team/src/staff-task.service.ts',
      'packages/team/src/staff.service.ts',
    ].map(read).join('\n')
    const repository = read('packages/payroll/src/payroll.repository.ts')
    expect(workforce.match(/withTenantContext\(/g)?.length).toBeGreaterThanOrEqual(4)
    expect(repository).toContain('tx.payrollComponent.deleteMany(')
    expect(repository).not.toContain('prisma.payrollComponent.deleteMany(')
  })

  it('fails closed when a dashboard user has no instructor profile', () => {
    const route = read('apps/web/app/api/instructor/dashboard/route.ts')
    expect(route).toContain('withTenantContext(')
    expect(route).toContain('if (!instructorProfileId)')
    expect(route).not.toContain('.catch(() => [])')
  })

  it('keeps task GET handlers pure and all task/dashboard reads tenant-contextualized', () => {
    const taskRoutes = [
      'apps/web/app/api/tasks/route.ts',
      'apps/web/app/api/tasks/[id]/route.ts',
      'apps/web/app/api/dashboard/tasks/route.ts',
      'apps/web/app/api/dashboard/tasks/[id]/route.ts',
    ].map(read).join('\n')
    const dashboardRoute = read('apps/web/app/api/dashboard/route.ts')
    expect(taskRoutes).not.toContain('Auto-seed')
    expect(taskRoutes).not.toContain('Gọi điện xác nhận lịch tập')
    expect(taskRoutes).not.toMatch(/prisma\.(staffTask|staffProfile)/)
    expect(dashboardRoute).toMatch(/withTenantContext\(\s*orgId/)
    expect(dashboardRoute).not.toMatch(/prisma\.(staffTask|staffProfile)/)
  })
})
