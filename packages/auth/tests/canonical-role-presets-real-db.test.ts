import { describe, expect, it } from 'vitest'
import { prisma } from '@stuvin/db'
import { DEFAULT_ROLE_PERMISSIONS, SETTINGS_PERMISSIONS, type FounderStudioRole } from '../src/permission'

const enabled = (() => {
  try {
    const url = new URL(process.env.APP_DATABASE_URL ?? '')
    return process.env.TEST_USE_APP_ROLE === 'true' && url.username === 'stuvin_app'
      && ['127.0.0.1', 'localhost'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)
  } catch { return false }
})()

describe.skipIf(!enabled)('Canonical built-in role presets persisted in PostgreSQL', () => {
  for (const role of Object.keys(DEFAULT_ROLE_PERMISSIONS) as FounderStudioRole[]) {
    it(`${role} has the complete canonical permission set after migrations`, async () => {
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
      const rows = await prisma.rolePermission.findMany({ where: { role }, select: { permissionKey: true } })
      expect(rows.map(row => row.permissionKey).sort()).toEqual([...new Set(DEFAULT_ROLE_PERMISSIONS[role])].sort())
      if (role !== 'ADMIN') expect(rows.some(row => (SETTINGS_PERMISSIONS as readonly string[]).includes(row.permissionKey))).toBe(false)
    })
  }
})
