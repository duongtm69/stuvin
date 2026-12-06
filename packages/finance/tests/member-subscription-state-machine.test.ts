/**
 * packages/finance/tests/member-subscription-state-machine.test.ts
 *
 * Unit tests for MemberSubscription pure state machine (R4A-2).
 */

import { describe, it, expect } from 'vitest'
import {
  validateSubscriptionTransition,
  canTransitionSubscription,
} from '../src/subscription/member-subscription-state-machine.ts'
import {
  type MemberSubscriptionStatus,
  InvalidSubscriptionTransitionError,
} from '../src/subscription/member-subscription.types.ts'

describe('MemberSubscription State Machine (R4A-2)', () => {
  describe('Allowed Legal Transitions', () => {
    const legalPairs: Array<[MemberSubscriptionStatus, MemberSubscriptionStatus]> = [
      ['PENDING', 'ACTIVE'],
      ['PENDING', 'CANCELED'],
      ['ACTIVE', 'PAST_DUE'],
      ['ACTIVE', 'PAUSED'],
      ['ACTIVE', 'CANCELING'],
      ['ACTIVE', 'CANCELED'],
      ['ACTIVE', 'EXPIRED'],
      ['PAST_DUE', 'ACTIVE'],
      ['PAST_DUE', 'SUSPENDED'],
      ['PAST_DUE', 'CANCELED'],
      ['PAUSED', 'ACTIVE'],
      ['PAUSED', 'CANCELED'],
      ['SUSPENDED', 'ACTIVE'],
      ['SUSPENDED', 'CANCELED'],
      ['CANCELING', 'ACTIVE'],
      ['CANCELING', 'CANCELED'],
    ]

    for (const [from, to] of legalPairs) {
      it(`allows transition from ${from} to ${to}`, () => {
        expect(canTransitionSubscription(from, to)).toBe(true)
        expect(() => validateSubscriptionTransition(from, to)).not.toThrow()
      })
    }

    it('treats identical state transition as a no-op', () => {
      expect(canTransitionSubscription('ACTIVE', 'ACTIVE')).toBe(true)
      expect(() => validateSubscriptionTransition('ACTIVE', 'ACTIVE')).not.toThrow()
    })
  })

  describe('Illegal Transitions (Fail Closed)', () => {
    const illegalPairs: Array<[MemberSubscriptionStatus, MemberSubscriptionStatus]> = [
      ['CANCELED', 'ACTIVE'],
      ['CANCELED', 'PENDING'],
      ['CANCELED', 'PAUSED'],
      ['EXPIRED', 'ACTIVE'],
      ['EXPIRED', 'PAUSED'],
      ['EXPIRED', 'SUSPENDED'],
      ['EXPIRED', 'CANCELED'],
      ['PENDING', 'PAST_DUE'],
      ['PENDING', 'PAUSED'],
      ['PENDING', 'SUSPENDED'],
      ['PENDING', 'CANCELING'],
      ['ACTIVE', 'SUSPENDED'], // Cannot jump directly to SUSPENDED without PAST_DUE
      ['PAUSED', 'PAST_DUE'],
      ['PAUSED', 'SUSPENDED'], // PAUSED != SUSPENDED
      ['PAUSED', 'CANCELING'],
      ['SUSPENDED', 'PAST_DUE'],
      ['SUSPENDED', 'PAUSED'], // SUSPENDED != PAUSED
      ['SUSPENDED', 'CANCELING'],
    ]

    for (const [from, to] of illegalPairs) {
      it(`rejects illegal transition from ${from} to ${to}`, () => {
        expect(canTransitionSubscription(from, to)).toBe(false)
        expect(() => validateSubscriptionTransition(from, to)).toThrow(InvalidSubscriptionTransitionError)
      })
    }
  })

  describe('Strict Semantic Separation: PAUSED vs SUSPENDED (R4A-2)', () => {
    it('proves PAUSED and SUSPENDED cannot transition directly to each other', () => {
      // PAUSED cannot be SUSPENDED
      expect(canTransitionSubscription('PAUSED', 'SUSPENDED')).toBe(false)
      expect(() => validateSubscriptionTransition('PAUSED', 'SUSPENDED')).toThrow(InvalidSubscriptionTransitionError)

      // SUSPENDED cannot be PAUSED
      expect(canTransitionSubscription('SUSPENDED', 'PAUSED')).toBe(false)
      expect(() => validateSubscriptionTransition('SUSPENDED', 'PAUSED')).toThrow(InvalidSubscriptionTransitionError)
    })

    it('proves ACTIVE cannot jump directly to SUSPENDED without delinquency (PAST_DUE)', () => {
      expect(canTransitionSubscription('ACTIVE', 'SUSPENDED')).toBe(false)
      expect(() => validateSubscriptionTransition('ACTIVE', 'SUSPENDED')).toThrow(InvalidSubscriptionTransitionError)
    })

    it('proves correct dunning delinquency path: ACTIVE -> PAST_DUE -> SUSPENDED -> ACTIVE', () => {
      expect(canTransitionSubscription('ACTIVE', 'PAST_DUE')).toBe(true)
      expect(canTransitionSubscription('PAST_DUE', 'SUSPENDED')).toBe(true)
      expect(canTransitionSubscription('SUSPENDED', 'ACTIVE')).toBe(true)
    })

    it('proves correct manual pause path: ACTIVE -> PAUSED -> ACTIVE', () => {
      expect(canTransitionSubscription('ACTIVE', 'PAUSED')).toBe(true)
      expect(canTransitionSubscription('PAUSED', 'ACTIVE')).toBe(true)
    })

    it('proves terminal EXPIRED status forbids any exit transition', () => {
      const allStatuses: MemberSubscriptionStatus[] = [
        'PENDING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'SUSPENDED', 'CANCELING', 'CANCELED'
      ]
      for (const target of allStatuses) {
        expect(canTransitionSubscription('EXPIRED', target)).toBe(false)
        expect(() => validateSubscriptionTransition('EXPIRED', target)).toThrow(InvalidSubscriptionTransitionError)
      }
    })
  })
})
