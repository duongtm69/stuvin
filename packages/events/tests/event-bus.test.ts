/**
 * packages/events/tests/event-bus.test.ts
 * Unit tests for EventBus — publish, subscribe, wildcard, error isolation
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventBus } from '../src/event-bus.js'
import type { StudentEnrolledEvent } from '../src/domain-events.js'

const makeEvent = (overrides = {}): StudentEnrolledEvent => ({
  type: 'student.enrolled',
  organizationId: 'org_abc',
  actorId: 'user_xyz',
  timestamp: new Date('2026-01-01'),
  payload: { studentId: 'stu_1', fullName: 'Test Student' },
  ...overrides,
})

describe('EventBus', () => {
  let bus: EventBus

  beforeEach(() => {
    bus = new EventBus()
  })

  it('calls a registered handler when event is published', async () => {
    const handler = vi.fn()
    bus.subscribe('student.enrolled', handler)
    await bus.publish(makeEvent())
    expect(handler).toHaveBeenCalledOnce()
    expect(handler.mock.calls[0]![0]).toMatchObject({ type: 'student.enrolled' })
  })

  it('does NOT call handlers registered for other event types', async () => {
    const handler = vi.fn()
    bus.subscribe('student.deleted', handler)
    await bus.publish(makeEvent())
    expect(handler).not.toHaveBeenCalled()
  })

  it('wildcard "*" handler receives all events', async () => {
    const wildcardHandler = vi.fn()
    bus.subscribe('*', wildcardHandler)
    await bus.publish(makeEvent())
    await bus.publish({ ...makeEvent(), type: 'student.deleted' } as never)
    expect(wildcardHandler).toHaveBeenCalledTimes(2)
  })

  it('unsubscribe removes the handler', async () => {
    const handler = vi.fn()
    const unsubscribe = bus.subscribe('student.enrolled', handler)
    unsubscribe()
    await bus.publish(makeEvent())
    expect(handler).not.toHaveBeenCalled()
  })

  it('one handler error does not prevent other handlers from running', async () => {
    const failingHandler = vi.fn().mockRejectedValue(new Error('boom'))
    const successHandler = vi.fn()
    bus.subscribe('student.enrolled', failingHandler)
    bus.subscribe('student.enrolled', successHandler)
    await bus.publish(makeEvent())
    expect(successHandler).toHaveBeenCalledOnce()
  })

  it('handlerCount returns correct count', () => {
    expect(bus.handlerCount('student.enrolled')).toBe(0)
    bus.subscribe('student.enrolled', vi.fn())
    bus.subscribe('student.enrolled', vi.fn())
    expect(bus.handlerCount('student.enrolled')).toBe(2)
  })

  it('clear() removes all handlers', async () => {
    const handler = vi.fn()
    bus.subscribe('student.enrolled', handler)
    bus.subscribe('*', handler)
    bus.clear()
    await bus.publish(makeEvent())
    expect(handler).not.toHaveBeenCalled()
  })

  it('multiple subscribers all receive the same event', async () => {
    const h1 = vi.fn()
    const h2 = vi.fn()
    const h3 = vi.fn()
    bus.subscribe('student.enrolled', h1)
    bus.subscribe('student.enrolled', h2)
    bus.subscribe('*', h3)
    await bus.publish(makeEvent())
    expect(h1).toHaveBeenCalledOnce()
    expect(h2).toHaveBeenCalledOnce()
    expect(h3).toHaveBeenCalledOnce()
  })
})
