import { describe, expect, it } from 'vitest'
import { createClassScheduleSchema } from '../src/class.validator'

const base = {
  instructorProfileId: 'instructor-1',
  name: 'Lớp riêng tư',
  startAt: new Date('2026-11-02T09:00:00Z'),
  endAt: new Date('2026-11-02T10:00:00Z'),
  classType: 'PRIVATE_CLASS' as const,
  isPrivate: true,
}

describe('private class capacity', () => {
  it('accepts a private class with more than one place', () => {
    expect(createClassScheduleSchema.parse({ ...base, maxCapacity: 6 }).maxCapacity).toBe(6)
  })

  it('requires an explicit positive capacity for a private class', () => {
    expect(createClassScheduleSchema.safeParse(base).success).toBe(false)
    expect(createClassScheduleSchema.safeParse({ ...base, maxCapacity: 0 }).success).toBe(false)
  })
})
