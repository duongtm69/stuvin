import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import {
  GET as getTasksRoute,
  POST as postTasksRoute,
  PATCH as patchTasksRoute,
  DELETE as deleteTasksRoute,
} from '../app/api/dashboard/tasks/route'
import { auth, requirePermission, ForbiddenError } from '@stuvin/auth'
import { requireTenant } from '../lib/tenant'
import { StaffTaskService } from '@stuvin/team'

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('../lib/tenant', () => ({
  requireTenant: vi.fn(),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
  requirePermission: vi.fn(),
  ForbiddenError: class ForbiddenError extends Error {
    constructor(perm: string) {
      super(`Permission denied: "${perm}" required`)
      this.name = 'ForbiddenError'
    }
  },
}))

vi.mock('@stuvin/team', () => ({
  StaffTaskService: {
    listTasks: vi.fn(),
    createTask: vi.fn(),
    updateTask: vi.fn(),
    deleteTask: vi.fn(),
  },
}))

describe('Wave 2C-3A: StaffTaskService CRUD & Security Suite', () => {
  const tenantCtx = {
    organizationId: 'org_pilot',
    slug: 'pilot',
    name: 'Pilot Studio',
    timezone: 'Asia/Ho_Chi_Minh',
    currency: 'VND',
    planTier: 'PRO',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireTenant).mockResolvedValue(tenantCtx)
  })

  describe('GET /api/dashboard/tasks', () => {
    it('TASK-01: Rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const res = await getTasksRoute()
      expect(res.status).toBe(401)
    })

    it('TASK-02: Rejects user without team.read with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_no_perm' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('team.read'))
      const res = await getTasksRoute()
      expect(res.status).toBe(403)
    })

    it('TASK-03: Delegates list to StaffTaskService with organizationId', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      vi.mocked(StaffTaskService.listTasks).mockResolvedValue([
        { id: 'tsk_1', title: 'Follow up lead', status: 'TODO' } as any,
      ])

      const res = await getTasksRoute()
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.tasks.length).toBe(1)
      expect(StaffTaskService.listTasks).toHaveBeenCalledWith('org_pilot')
    })
  })

  describe('POST /api/dashboard/tasks', () => {
    it('TASK-04: Rejects empty title with 400 INVALID_REQUEST', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/dashboard/tasks', {
        method: 'POST',
        body: JSON.stringify({ title: '' }),
      })
      const res = await postTasksRoute(req)
      expect(res.status).toBe(400)
      const json = await res.json()
      expect(json.code).toBe('INVALID_REQUEST')
    })

    it('TASK-05: Delegates create to StaffTaskService', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      vi.mocked(StaffTaskService.createTask).mockResolvedValue({
        id: 'tsk_new',
        title: 'Check inventory',
        status: 'TODO',
      } as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/dashboard/tasks', {
        method: 'POST',
        body: JSON.stringify({ title: 'Check inventory', description: 'Count mats' }),
      })
      const res = await postTasksRoute(req)
      expect(res.status).toBe(201)
      const json = await res.json()
      expect(json.task.id).toBe('tsk_new')
      expect(StaffTaskService.createTask).toHaveBeenCalledWith(
        'org_pilot',
        {
          title: 'Check inventory',
          description: 'Count mats',
          dueDate: null,
        },
        'usr_staff',
      )
    })
  })

  describe('PATCH /api/dashboard/tasks', () => {
    it('TASK-06: Returns 404 TASK_NOT_FOUND if task not found or cross-tenant', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      vi.mocked(StaffTaskService.updateTask).mockResolvedValue(null)

      const req = new NextRequest('http://pilot.localhost:4000/api/dashboard/tasks', {
        method: 'PATCH',
        body: JSON.stringify({ id: 'tsk_foreign', status: 'DONE' }),
      })
      const res = await patchTasksRoute(req)
      expect(res.status).toBe(404)
      const json = await res.json()
      expect(json.code).toBe('TASK_NOT_FOUND')
      expect(StaffTaskService.updateTask).toHaveBeenCalledWith(
        'org_pilot',
        'tsk_foreign',
        {
          status: 'DONE',
          title: undefined,
        },
        'usr_staff',
      )
    })

    it('TASK-07: Successfully updates task and returns 200', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      vi.mocked(StaffTaskService.updateTask).mockResolvedValue({
        id: 'tsk_1',
        title: 'Updated title',
        status: 'DONE',
      } as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/dashboard/tasks', {
        method: 'PATCH',
        body: JSON.stringify({ id: 'tsk_1', title: 'Updated title', status: 'DONE' }),
      })
      const res = await patchTasksRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.task.status).toBe('DONE')
    })
  })

  describe('DELETE /api/dashboard/tasks', () => {
    it('TASK-08: Returns 404 TASK_NOT_FOUND when deleting foreign/non-existent task', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      vi.mocked(StaffTaskService.deleteTask).mockResolvedValue(false)

      const req = new NextRequest('http://pilot.localhost:4000/api/dashboard/tasks?id=tsk_foreign', {
        method: 'DELETE',
      })
      const res = await deleteTasksRoute(req)
      expect(res.status).toBe(404)
      const json = await res.json()
      expect(json.code).toBe('TASK_NOT_FOUND')
    })

    it('TASK-09: Successfully soft-deletes task and returns 200', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      vi.mocked(StaffTaskService.deleteTask).mockResolvedValue(true)

      const req = new NextRequest('http://pilot.localhost:4000/api/dashboard/tasks?id=tsk_1', {
        method: 'DELETE',
      })
      const res = await deleteTasksRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(StaffTaskService.deleteTask).toHaveBeenCalledWith('org_pilot', 'tsk_1', 'usr_staff')
    })
  })
})
