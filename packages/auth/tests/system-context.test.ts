/**
 * tests/system-context.test.ts
 *
 * Quan trọng nhất: test runtime guard khi organizationId rỗng.
 * TypeScript bắt buộc non-empty string ở compile time, nhưng runtime có thể bị
 * bypass (VD: event payload có organizationId: undefined cast thành string).
 *
 * Xem ARCHITECTURE.md § 13 cho thiết kế đầy đủ.
 */

import { describe, it, expect } from 'vitest'
import { createSystemContext } from '../src/system-context'

describe('createSystemContext()', () => {
  // ----------------------------------------------------------------
  // Happy path
  // ----------------------------------------------------------------

  it('creates valid SystemContext with correct shape', () => {
    const ctx = createSystemContext('org_studio1', 'payroll-worker', [
      'attendance.lock',
      'payroll.write',
    ])

    expect(ctx.organizationId).toBe('org_studio1')
    expect(ctx.userId).toBe('system:payroll-worker')
    expect(ctx.role).toBe('SYSTEM')
    expect(ctx.systemProcess).toBe('payroll-worker')
    expect(ctx.permissions).toContain('attendance.lock')
    expect(ctx.permissions).toContain('payroll.write')
  })

  it('userId format is "system:<processName>" for audit trail readability', () => {
    const ctx = createSystemContext('org_test', 'rrule-materializer', [])
    expect(ctx.userId).toBe('system:rrule-materializer')
    // Đọc được bởi con người — không phải UUID tối nghĩa
    expect(ctx.userId).toMatch(/^system:/)
  })

  it('organizationId comes from argument — each call gets its own org scope', () => {
    const ctxA = createSystemContext('org_a', 'payroll-worker', ['attendance.lock'])
    const ctxB = createSystemContext('org_b', 'payroll-worker', ['attendance.lock'])

    // Mỗi lần gọi = 1 tenant scope riêng — không bị lẫn
    expect(ctxA.organizationId).toBe('org_a')
    expect(ctxB.organizationId).toBe('org_b')
    expect(ctxA.organizationId).not.toBe(ctxB.organizationId)
  })

  // ----------------------------------------------------------------
  // Runtime guard — quan trọng nhất
  // ----------------------------------------------------------------

  it('throws when organizationId is empty string — prevent tenant-isolation bypass', () => {
    expect(() =>
      createSystemContext('', 'payroll-worker', ['attendance.lock']),
    ).toThrow('organizationId must be a specific organization ID')
  })

  it('throws when organizationId is whitespace only', () => {
    expect(() =>
      createSystemContext('   ', 'payroll-worker', ['attendance.lock']),
    ).toThrow('organizationId must be a specific organization ID')
  })

  // Simulate bug: event.organizationId === undefined được cast thành 'undefined' string
  it('does NOT throw on "undefined" string — caller must validate event payload first', () => {
    // NOTE: 'undefined' string là input sai nhưng không phải empty string
    // Lỗi này phải được bắt ở tầng event handler (schema validation), không ở đây
    // createSystemContext không thể distinguish 'undefined' string vs org có id là 'undefined'
    // → Đây là lý do tại sao event handler phải validate payload bằng Zod trước khi gọi
    expect(() =>
      createSystemContext('undefined', 'payroll-worker', ['attendance.lock']),
    ).not.toThrow()
    // (và test này document rõ giới hạn của runtime guard)
  })

  it('context is frozen — cannot be mutated after creation (Object.freeze)', () => {
    const ctx = createSystemContext('org_test', 'payroll-worker', ['attendance.lock'])

    // Object.freeze() + TypeScript strict mode → throw TypeError khi gán
    expect(() => {
      'use strict'
      ;(ctx as { organizationId: string }).organizationId = 'hacked_org'
    }).toThrow(TypeError)

    // organizationId vẫn nguyên
    expect(ctx.organizationId).toBe('org_test')
  })
})
