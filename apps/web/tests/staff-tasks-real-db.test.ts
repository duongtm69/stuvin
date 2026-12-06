import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname
  } catch {
    return false
  }
})()

let currentOrganizationId = ''
let currentUserId = ''

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId })),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: currentUserId } })) } },
}))

import { GET } from '../app/api/staff/tasks/route'
import { PATCH } from '../app/api/staff/tasks/[id]/route'

describe.skipIf(!isolatedDatabase)('Staff assigned tasks with real PostgreSQL', () => {
  const db = new PrismaClient()
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `staff_tasks_a_${nonce}`
  const orgB = `staff_tasks_b_${nonce}`
  const userA = `staff_tasks_user_a_${nonce}`
  const userB = `staff_tasks_user_b_${nonce}`
  let staffAId = ''
  let staffBId = ''
  let ownTaskId = ''
  let otherTaskId = ''
  let sharedTaskId = ''
  let foreignTaskId = ''

  beforeAll(async () => {
    currentOrganizationId = orgA
    currentUserId = userA
    await db.organization.createMany({
      data: [
        { id: orgA, slug: orgA, name: 'Staff Tasks A' },
        { id: orgB, slug: orgB, name: 'Staff Tasks B' },
      ],
    })
    await db.user.createMany({
      data: [
        { id: userA, email: `${userA}@test.local`, name: 'Staff A' },
        { id: userB, email: `${userB}@test.local`, name: 'Staff B' },
      ],
    })
    const staffA = await db.staffProfile.create({ data: { organizationId: orgA, userId: userA, fullName: 'Staff A' } })
    const staffB = await db.staffProfile.create({ data: { organizationId: orgA, userId: userB, fullName: 'Staff B' } })
    staffAId = staffA.id
    staffBId = staffB.id
    ownTaskId = (await db.staffTask.create({ data: { organizationId: orgA, assigneeId: staffAId, title: 'Own task' } })).id
    otherTaskId = (await db.staffTask.create({ data: { organizationId: orgA, assigneeId: staffBId, title: 'Other task' } })).id
    sharedTaskId = (await db.staffTask.create({ data: { organizationId: orgA, title: 'Shared task' } })).id
    foreignTaskId = (await db.staffTask.create({ data: { organizationId: orgB, title: 'Foreign task' } })).id
  }, 30_000)

  afterAll(async () => {
    const taskIds = [ownTaskId, otherTaskId, sharedTaskId, foreignTaskId].filter(Boolean)
    await db.auditLogBusiness.deleteMany({ where: { organizationId: { in: [orgA, orgB] }, entity: 'StaffTask', entityId: { in: taskIds } } })
    await db.staffTask.deleteMany({ where: { id: { in: taskIds } } })
    await db.staffProfile.deleteMany({ where: { id: { in: [staffAId, staffBId].filter(Boolean) } } })
    await db.user.deleteMany({ where: { id: { in: [userA, userB] } } })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await db.$disconnect()
  }, 30_000)

  async function changeStatus(id: string, status: 'TODO' | 'DONE') {
    return PATCH(new NextRequest(`http://localhost/api/staff/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }), { params: Promise.resolve({ id }) })
  }

  it('lists only assigned and shared tasks in the current studio', async () => {
    const response = await GET()
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result.staffLinked).toBe(true)
    expect(result.tasks.map((task: { id: string }) => task.id).sort()).toEqual([ownTaskId, sharedTaskId].sort())
  })

  it('rejects changing another staff task or another studio task', async () => {
    expect((await changeStatus(otherTaskId, 'DONE')).status).toBe(404)
    expect((await changeStatus(foreignTaskId, 'DONE')).status).toBe(404)
  })

  it('persists an own status change and writes one audit record', async () => {
    expect((await changeStatus(ownTaskId, 'DONE')).status).toBe(200)
    expect((await changeStatus(ownTaskId, 'DONE')).status).toBe(200)
    const task = await db.staffTask.findUniqueOrThrow({ where: { id: ownTaskId } })
    expect(task.status).toBe('DONE')
    const audits = await db.auditLogBusiness.findMany({
      where: { organizationId: orgA, entity: 'StaffTask', entityId: ownTaskId, action: 'task_status_changed' },
    })
    expect(audits).toHaveLength(1)
    expect(audits[0]?.actorId).toBe(userA)
  })
})
