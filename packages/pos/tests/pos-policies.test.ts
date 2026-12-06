import { describe, expect, it } from 'vitest'
import { PosPolicies } from '../src/policies.ts'
import type { TenantContext } from '../src/types.ts'

const tenant = { organizationId: 'org_1', userId: 'staff_1' } as TenantContext

describe('POS permission policies', () => {
  it('fails closed when a tenant context has no permissions', () => {
    for (const check of [
      PosPolicies.assertCanReadPos,
      PosPolicies.assertCanWritePos,
      PosPolicies.assertCanRefundPos,
      PosPolicies.assertCanReadInventory,
      PosPolicies.assertCanManageInventory,
      PosPolicies.assertCanManageGiftCards,
    ]) {
      expect(() => check.call(PosPolicies, tenant)).toThrowError()
    }
    expect(() => PosPolicies.assertCanWritePos(null as unknown as TenantContext)).toThrowError()
  })

  it('allows only the granted action', () => {
    const cashier: TenantContext = { ...tenant, permissions: ['pos.write'] }
    expect(() => PosPolicies.assertCanWritePos(cashier)).not.toThrow()
    expect(() => PosPolicies.assertCanRefundPos(cashier)).toThrowError()
  })
})
