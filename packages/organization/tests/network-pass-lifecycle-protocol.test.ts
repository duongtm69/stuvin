import { describe, expect, it } from 'vitest'
import {
  NetworkPassLifecycleProtocolError,
  aggregateNetworkPassReconciliation,
  evaluateNetworkPassHolderActivation,
  evaluateNetworkPassRedemption,
  evaluateNetworkPassRedemptionRestore,
  evaluateNetworkPassRefund,
  type NetworkPassC4VerifiedSettlementProof,
  type NetworkPassC5ActivationOrderSnapshot,
} from '../src/network-pass-lifecycle-protocol'

describe('Network Pass C5–C8 lifecycle protocol (activation, Private Class redemption, refund, reconciliation)', () => {
  const order: NetworkPassC5ActivationOrderSnapshot = {
    purchaseCommandId: 'cmd_c3_order_1',
    issuerOrganizationId: 'org_issuer_1',
    passId: 'pass_net_1',
    buyerCustomerProfileId: 'cp_parent_1',
    beneficiaryCustomerProfileId: 'cp_child_1',
    invoiceId: 'inv_c3_1',
    currency: 'USD',
    totalAmount: '120.0000',
    durationDays: 30,
    totalCredits: 10,
    quoteHash: 'a'.repeat(64),
    termsHash: 'b'.repeat(64),
  }

  const settled: NetworkPassC4VerifiedSettlementProof = {
    outcome: 'SETTLED_EXACT',
    canActivateHolder: true,
    purchaseCommandId: 'cmd_c3_order_1',
    issuerOrganizationId: 'org_issuer_1',
    invoiceId: 'inv_c3_1',
    currency: 'USD',
    receivedCanonicalAmount: '120.0000',
    evidenceHash: 'e'.repeat(64),
    settledAt: '2026-11-24T03:00:00.000Z',
  }

  it('C5: activates beneficiary CustomerNetworkPassHolder only on SETTLED_EXACT proof and replays idempotently', () => {
    const activated = evaluateNetworkPassHolderActivation({
      holderId: 'hld_1',
      order,
      settlement: settled,
      beneficiaryActiveAtIssuer: true,
    })
    expect(activated.replayed).toBe(false)
    expect(activated.holder).toEqual({
      holderId: 'hld_1',
      purchaseCommandId: 'cmd_c3_order_1',
      issuerOrganizationId: 'org_issuer_1',
      passId: 'pass_net_1',
      beneficiaryCustomerProfileId: 'cp_child_1',
      status: 'ACTIVE',
      validFrom: '2026-11-24T03:00:00.000Z',
      validUntil: '2026-12-24T03:00:00.000Z',
      usedCredits: 0,
      totalCredits: 10,
      settlementEvidenceHash: 'e'.repeat(64),
      activatedAt: '2026-11-24T03:00:00.000Z',
    })

    // Exact replay returns replayed: true
    const replayed = evaluateNetworkPassHolderActivation({
      holderId: 'hld_2',
      order,
      settlement: settled,
      beneficiaryActiveAtIssuer: true,
      existingHolderForPurchaseCommandId: activated.holder,
    })
    expect(replayed.replayed).toBe(true)
    expect(replayed.holder.holderId).toBe('hld_1')

    // Unsettled proof is rejected
    expect(() =>
      evaluateNetworkPassHolderActivation({
        holderId: 'hld_3',
        order,
        settlement: { ...settled, outcome: 'RECONCILIATION_REQUIRED', canActivateHolder: false },
        beneficiaryActiveAtIssuer: true,
      }),
    ).toThrowError(expect.objectContaining({ code: 'NETWORK_C5_SETTLEMENT_PROOF_REQUIRED', status: 409 }))
  })

  it('C6: allows cross-studio Private Class redemption with configurable capacity (e.g. 7) and blocks revoked partner or Luồng 1:1 label', () => {
    const { holder } = evaluateNetworkPassHolderActivation({
      holderId: 'hld_1',
      order,
      settlement: settled,
      beneficiaryActiveAtIssuer: true,
    })

    const privateClassTarget = {
      targetType: 'PRIVATE_CLASS' as const,
      targetId: 'cls_private_7',
      hostOrganizationId: 'org_partner_2',
      maxCapacity: 7,
      label: 'Private Class — STUVIN Reformer Small Group (Sức chứa 7 học viên)',
      creditsRequired: 2,
      startsAt: '2026-11-26T10:00:00.000Z',
      cancellationCutoffHours: 12,
    }

    const decision = evaluateNetworkPassRedemption({
      holder,
      service: privateClassTarget,
      partnerAgreementActive: true,
      c2TargetIncluded: true,
      currentEnrolledCount: 4,
      bookingRequestedAt: '2026-11-25T10:00:00.000Z',
    })
    expect(decision).toMatchObject({
      allowed: true,
      code: 'NETWORK_C6_CREDIT_CONSUMED',
      holderStatusAfter: 'ACTIVE',
      usedCreditsAfter: 2,
      remainingCreditsAfter: 8,
    })

    // Revoked partner agreement blocks cross-studio booking
    const blockedPartner = evaluateNetworkPassRedemption({
      holder,
      service: privateClassTarget,
      partnerAgreementActive: false,
      c2TargetIncluded: true,
      currentEnrolledCount: 4,
      bookingRequestedAt: '2026-11-25T10:00:00.000Z',
    })
    expect(blockedPartner).toMatchObject({
      allowed: false,
      code: 'NETWORK_C6_PARTNER_AGREEMENT_INACTIVE',
    })

    // Forbidden "Luồng 1:1" label on Private Class is rejected
    expect(() =>
      evaluateNetworkPassRedemption({
        holder,
        service: { ...privateClassTarget, label: 'Private Class Luồng 1:1' },
        partnerAgreementActive: true,
        c2TargetIncluded: true,
        currentEnrolledCount: 0,
        bookingRequestedAt: '2026-11-25T10:00:00.000Z',
      }),
    ).toThrow(NetworkPassLifecycleProtocolError)

    // Early cancellation restores credits; late attendee cancellation forfeits credits
    const holderAfterUse = { ...holder, usedCredits: 2 }
    const earlyCancel = evaluateNetworkPassRedemptionRestore({
      holder: holderAfterUse,
      service: privateClassTarget,
      creditsConsumed: 2,
      cancelledAt: '2026-11-25T12:00:00.000Z',
      cancelledByStudio: false,
    })
    expect(earlyCancel).toEqual({
      restored: true,
      code: 'NETWORK_C6_CREDIT_RESTORED',
      usedCreditsAfter: 0,
    })

    const lateCancel = evaluateNetworkPassRedemptionRestore({
      holder: holderAfterUse,
      service: privateClassTarget,
      creditsConsumed: 2,
      cancelledAt: '2026-11-26T05:00:00.000Z',
      cancelledByStudio: false,
    })
    expect(lateCancel).toEqual({
      restored: false,
      code: 'NETWORK_C6_LATE_CANCEL_FORFEITED',
      usedCreditsAfter: 2,
    })
  })

  it('C7: enforces issuer-only refund authority and unused vs prorated credit refund rules', () => {
    const { holder } = evaluateNetworkPassHolderActivation({
      holderId: 'hld_1',
      order,
      settlement: settled,
      beneficiaryActiveAtIssuer: true,
    })

    // Partner studio cannot refund issuer pass
    expect(() =>
      evaluateNetworkPassRefund({
        actingOrganizationId: 'org_partner_2',
        holder,
        settledAmount: '120.0000',
        currency: 'USD',
        policyMode: 'FULL_UNUSED_ONLY',
      }),
    ).toThrowError(expect.objectContaining({ code: 'NETWORK_C7_ISSUER_AUTHORITY_REQUIRED', status: 403 }))

    // Unused pass under FULL_UNUSED_ONLY -> full refund
    expect(
      evaluateNetworkPassRefund({
        actingOrganizationId: 'org_issuer_1',
        holder,
        settledAmount: '120.0000',
        currency: 'USD',
        policyMode: 'FULL_UNUSED_ONLY',
      }),
    ).toEqual({
      allowed: true,
      code: 'NETWORK_C7_FULL_REFUND_APPROVED',
      refundableAmount: '120.0000',
      currency: 'USD',
      holderStatusAfter: 'REFUNDED',
    })

    // Used pass (3 of 10 credits used) under FULL_UNUSED_ONLY -> blocked; under PRORATED_REMAINING_CREDITS -> 84.0000
    const partiallyUsed = { ...holder, usedCredits: 3 }
    expect(
      evaluateNetworkPassRefund({
        actingOrganizationId: 'org_issuer_1',
        holder: partiallyUsed,
        settledAmount: '120.0000',
        currency: 'USD',
        policyMode: 'FULL_UNUSED_ONLY',
      }),
    ).toMatchObject({
      allowed: false,
      code: 'NETWORK_C7_CREDITS_ALREADY_USED',
      refundableAmount: '0.0000',
    })

    expect(
      evaluateNetworkPassRefund({
        actingOrganizationId: 'org_issuer_1',
        holder: partiallyUsed,
        settledAmount: '120.0000',
        currency: 'USD',
        policyMode: 'PRORATED_REMAINING_CREDITS',
      }),
    ).toEqual({
      allowed: true,
      code: 'NETWORK_C7_PRORATED_REFUND_APPROVED',
      refundableAmount: '84.0000',
      currency: 'USD',
      holderStatusAfter: 'REFUNDED',
    })
  })

  it('C8: aggregates sales, holder statuses, and cross-studio redemptions strictly separated by currency', () => {
    const buckets = aggregateNetworkPassReconciliation({
      issuerOrganizationId: 'org_issuer_1',
      sales: [
        {
          purchaseCommandId: 'cmd_usd_1',
          issuerOrganizationId: 'org_issuer_1',
          passId: 'pass_net_1',
          currency: 'USD',
          billedAmount: '120.0000',
          settledAmount: '120.0000',
          refundedAmount: '0.0000',
          holderStatus: 'ACTIVE',
        },
        {
          purchaseCommandId: 'cmd_usd_2',
          issuerOrganizationId: 'org_issuer_1',
          passId: 'pass_net_1',
          currency: 'USD',
          billedAmount: '120.0000',
          settledAmount: '120.0000',
          refundedAmount: '84.0000',
          holderStatus: 'REFUNDED',
        },
        {
          purchaseCommandId: 'cmd_vnd_1',
          issuerOrganizationId: 'org_issuer_1',
          passId: 'pass_net_2',
          currency: 'VND',
          billedAmount: '2500000.0000',
          settledAmount: '0.0000',
          refundedAmount: '0.0000',
          holderStatus: 'PENDING_PAYMENT',
        },
      ],
      redemptions: [
        {
          redemptionId: 'red_1',
          passId: 'pass_net_1',
          issuerOrganizationId: 'org_issuer_1',
          hostOrganizationId: 'org_issuer_1',
          currency: 'USD',
          creditsConsumed: 1,
          restored: false,
        },
        {
          redemptionId: 'red_2',
          passId: 'pass_net_1',
          issuerOrganizationId: 'org_issuer_1',
          hostOrganizationId: 'org_partner_2',
          currency: 'USD',
          creditsConsumed: 2,
          restored: false,
        },
        {
          redemptionId: 'red_3',
          passId: 'pass_net_1',
          issuerOrganizationId: 'org_issuer_1',
          hostOrganizationId: 'org_partner_2',
          currency: 'USD',
          creditsConsumed: 2,
          restored: true,
        },
      ],
    })

    expect(buckets).toEqual([
      {
        currency: 'USD',
        totalOrders: 2,
        activeHolders: 1,
        pendingOrders: 0,
        refundedHolders: 1,
        grossBilledAmount: '240.0000',
        grossSettledAmount: '240.0000',
        grossRefundedAmount: '84.0000',
        netRetainedAmount: '156.0000',
        totalCreditsConsumed: 3,
        issuerStudioCreditsConsumed: 1,
        partnerStudioCreditsConsumed: 2,
      },
      {
        currency: 'VND',
        totalOrders: 1,
        activeHolders: 0,
        pendingOrders: 1,
        refundedHolders: 0,
        grossBilledAmount: '2500000.0000',
        grossSettledAmount: '0.0000',
        grossRefundedAmount: '0.0000',
        netRetainedAmount: '0.0000',
        totalCreditsConsumed: 0,
        issuerStudioCreditsConsumed: 0,
        partnerStudioCreditsConsumed: 0,
      },
    ])
  })
})
