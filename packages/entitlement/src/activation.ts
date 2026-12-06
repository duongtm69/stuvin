/**
 * MembershipActivationService — Canonical Domain-06 Activation Authority
 *
 * Exported contract for Domain-06 entitlement & membership lifecycle transitions
 * triggered upon durable payment settlement.
 */

export {
  MembershipActivationService,
  type ActivateSettledPurchaseInput,
  type ActivationResult,
} from '../../finance/src/subscription/membership-activation.service.ts'
