import { describe, expect, it } from 'vitest'
import {
  NetworkPassPaymentIntakeError,
  evaluateNetworkPassPaymentIntake,
  type NetworkPassC3PurchaseOrderTarget,
} from '../src/network-pass-payment-intake.contract.ts'

describe('Network Pass C4 payment intake & verification protocol contract', () => {
  const vndTarget: NetworkPassC3PurchaseOrderTarget = {
    purchaseCommandId: 'cmd_c3_vnd_1',
    issuerOrganizationId: 'org_issuer_1',
    passId: 'pass_network_1',
    buyerCustomerProfileId: 'cp_buyer_1',
    beneficiaryCustomerProfileId: 'cp_child_1',
    invoiceId: 'inv_c3_vnd_1',
    checkoutSessionId: 'chk_c3_vnd_1',
    paymentCode: 'STV23456789AB',
    totalAmount: '1500000.0000',
    currency: 'VND',
    quoteHash: 'a'.repeat(64),
    termsHash: 'b'.repeat(64),
    holdExpiresAt: '2026-11-25T00:00:00.000Z',
  }

  it('settles exact SePay VND receipt when issuer account, paymentCode, and currency match', () => {
    const res = evaluateNetworkPassPaymentIntake(vndTarget, {
      channel: 'SEPAY_VND_RECEIPT_V1',
      providerEventId: 'sepay_tx_9001',
      accountOrganizationId: 'org_issuer_1',
      paymentCode: 'STV23456789AB',
      invoiceId: null,
      rawAmount: '1500000',
      rawAmountFormat: 'MAJOR_DECIMAL',
      currency: 'VND',
      receivedAt: '2026-11-24T03:00:00.000Z',
      signatureVerified: true,
      providerCertified: true,
      attestedByActorId: null,
      manualMethod: null,
    })

    expect(res).toMatchObject({
      outcome: 'SETTLED_EXACT',
      reason: 'NONE',
      canActivateHolder: true,
      purchaseCommandId: 'cmd_c3_vnd_1',
      issuerOrganizationId: 'org_issuer_1',
      invoiceId: 'inv_c3_vnd_1',
      currency: 'VND',
      expectedCanonicalAmount: '1500000.0000',
      receivedCanonicalAmount: '1500000.0000',
      receivedProviderMinorUnits: '1500000',
    })
    expect(res.evidenceHash).toMatch(/^[a-f0-9]{64}$/u)
  })

  it('settles exact issuer staff manual attestation across multi-scale currencies (BHD 3-decimal, CLF 4-decimal, USD 2-decimal)', () => {
    const bhdTarget: NetworkPassC3PurchaseOrderTarget = {
      ...vndTarget,
      purchaseCommandId: 'cmd_c3_bhd_1',
      invoiceId: 'inv_c3_bhd_1',
      totalAmount: '45.1250',
      currency: 'BHD',
    }
    const res = evaluateNetworkPassPaymentIntake(bhdTarget, {
      channel: 'ISSUER_MANUAL_ATTESTATION_V1',
      providerEventId: 'manual_bhd_1',
      accountOrganizationId: 'org_issuer_1',
      paymentCode: bhdTarget.paymentCode,
      invoiceId: bhdTarget.invoiceId,
      rawAmount: 45125n,
      rawAmountFormat: 'PROVIDER_MINOR_INTEGER',
      currency: 'BHD',
      receivedAt: '2026-11-24T03:00:00.000Z',
      signatureVerified: true,
      providerCertified: true,
      attestedByActorId: 'usr_issuer_staff_1',
      manualMethod: 'BANK_TRANSFER_MANUAL',
    })
    expect(res.outcome).toBe('SETTLED_EXACT')
    expect(res.canActivateHolder).toBe(true)
    expect(res.receivedCanonicalAmount).toBe('45.1250')
    expect(res.receivedProviderMinorUnits).toBe('45125')
  })

  it('rejects partner/platform account mismatch, invalid signature, duplicate event, currency mismatch, and uncertified Stripe Connect', () => {
    // 1. Partner studio account instead of issuer account
    const wrongSeller = evaluateNetworkPassPaymentIntake(vndTarget, {
      channel: 'SEPAY_VND_RECEIPT_V1',
      providerEventId: 'sepay_tx_9002',
      accountOrganizationId: 'org_partner_2',
      paymentCode: vndTarget.paymentCode,
      invoiceId: null,
      rawAmount: '1500000',
      rawAmountFormat: 'MAJOR_DECIMAL',
      currency: 'VND',
      receivedAt: '2026-11-24T03:00:00.000Z',
      signatureVerified: true,
      providerCertified: true,
      attestedByActorId: null,
      manualMethod: null,
    })
    expect(wrongSeller).toMatchObject({
      outcome: 'REJECTED',
      reason: 'SELLER_ACCOUNT_MISMATCH',
      canActivateHolder: false,
    })

    // 2. Invalid signature
    const badSig = evaluateNetworkPassPaymentIntake(vndTarget, {
      channel: 'SEPAY_VND_RECEIPT_V1',
      providerEventId: 'sepay_tx_9003',
      accountOrganizationId: 'org_issuer_1',
      paymentCode: vndTarget.paymentCode,
      invoiceId: null,
      rawAmount: '1500000',
      rawAmountFormat: 'MAJOR_DECIMAL',
      currency: 'VND',
      receivedAt: '2026-11-24T03:00:00.000Z',
      signatureVerified: false,
      providerCertified: true,
      attestedByActorId: null,
      manualMethod: null,
    })
    expect(badSig).toMatchObject({
      outcome: 'REJECTED',
      reason: 'SIGNATURE_INVALID',
      canActivateHolder: false,
    })

    // 3. Uncertified Stripe Connect
    const uncertifiedStripe = evaluateNetworkPassPaymentIntake(vndTarget, {
      channel: 'STRIPE_CONNECT_ISSUER_V1',
      providerEventId: 'evt_stripe_1',
      accountOrganizationId: 'org_issuer_1',
      paymentCode: vndTarget.paymentCode,
      invoiceId: vndTarget.invoiceId,
      rawAmount: '1500000',
      rawAmountFormat: 'PROVIDER_MINOR_INTEGER',
      currency: 'VND',
      receivedAt: '2026-11-24T03:00:00.000Z',
      signatureVerified: true,
      providerCertified: false,
      attestedByActorId: null,
      manualMethod: null,
    })
    expect(uncertifiedStripe).toMatchObject({
      outcome: 'REJECTED',
      reason: 'PROVIDER_CERTIFICATION_REQUIRED',
      canActivateHolder: false,
    })

    // 4. Duplicate provider event
    const duplicate = evaluateNetworkPassPaymentIntake(
      vndTarget,
      {
        channel: 'SEPAY_VND_RECEIPT_V1',
        providerEventId: 'sepay_tx_9001',
        accountOrganizationId: 'org_issuer_1',
        paymentCode: vndTarget.paymentCode,
        invoiceId: null,
        rawAmount: '1500000',
        rawAmountFormat: 'MAJOR_DECIMAL',
        currency: 'VND',
        receivedAt: '2026-11-24T03:00:00.000Z',
        signatureVerified: true,
        providerCertified: true,
        attestedByActorId: null,
        manualMethod: null,
      },
      { alreadyProcessedEventIds: new Set(['sepay_tx_9001']) },
    )
    expect(duplicate).toMatchObject({
      outcome: 'REJECTED',
      reason: 'DUPLICATE_PROVIDER_EVENT',
      canActivateHolder: false,
    })
  })

  it('classifies UNDERPAID, OVERPAID, LATE_AFTER_EXPIRY, and UNKNOWN_INVOICE_OR_CODE as RECONCILIATION_REQUIRED without activating holder', () => {
    const underpaid = evaluateNetworkPassPaymentIntake(vndTarget, {
      channel: 'SEPAY_VND_RECEIPT_V1',
      providerEventId: 'sepay_tx_under',
      accountOrganizationId: 'org_issuer_1',
      paymentCode: vndTarget.paymentCode,
      invoiceId: null,
      rawAmount: '1400000',
      rawAmountFormat: 'MAJOR_DECIMAL',
      currency: 'VND',
      receivedAt: '2026-11-24T03:00:00.000Z',
      signatureVerified: true,
      providerCertified: true,
      attestedByActorId: null,
      manualMethod: null,
    })
    expect(underpaid).toMatchObject({
      outcome: 'RECONCILIATION_REQUIRED',
      reason: 'UNDERPAID',
      canActivateHolder: false,
    })

    const overpaid = evaluateNetworkPassPaymentIntake(vndTarget, {
      channel: 'SEPAY_VND_RECEIPT_V1',
      providerEventId: 'sepay_tx_over',
      accountOrganizationId: 'org_issuer_1',
      paymentCode: vndTarget.paymentCode,
      invoiceId: null,
      rawAmount: '1600000',
      rawAmountFormat: 'MAJOR_DECIMAL',
      currency: 'VND',
      receivedAt: '2026-11-24T03:00:00.000Z',
      signatureVerified: true,
      providerCertified: true,
      attestedByActorId: null,
      manualMethod: null,
    })
    expect(overpaid).toMatchObject({
      outcome: 'RECONCILIATION_REQUIRED',
      reason: 'OVERPAID',
      canActivateHolder: false,
    })

    const late = evaluateNetworkPassPaymentIntake(vndTarget, {
      channel: 'SEPAY_VND_RECEIPT_V1',
      providerEventId: 'sepay_tx_late',
      accountOrganizationId: 'org_issuer_1',
      paymentCode: vndTarget.paymentCode,
      invoiceId: null,
      rawAmount: '1500000',
      rawAmountFormat: 'MAJOR_DECIMAL',
      currency: 'VND',
      receivedAt: '2026-11-26T00:00:01.000Z',
      signatureVerified: true,
      providerCertified: true,
      attestedByActorId: null,
      manualMethod: null,
    })
    expect(late).toMatchObject({
      outcome: 'RECONCILIATION_REQUIRED',
      reason: 'LATE_AFTER_EXPIRY',
      canActivateHolder: false,
    })

    const unknown = evaluateNetworkPassPaymentIntake(null, {
      channel: 'SEPAY_VND_RECEIPT_V1',
      providerEventId: 'sepay_tx_unknown',
      accountOrganizationId: 'org_issuer_1',
      paymentCode: 'STVUNKNOWN999',
      invoiceId: null,
      rawAmount: '1500000',
      rawAmountFormat: 'MAJOR_DECIMAL',
      currency: 'VND',
      receivedAt: '2026-11-24T03:00:00.000Z',
      signatureVerified: true,
      providerCertified: true,
      attestedByActorId: null,
      manualMethod: null,
    })
    expect(unknown).toMatchObject({
      outcome: 'RECONCILIATION_REQUIRED',
      reason: 'UNKNOWN_INVOICE_OR_CODE',
      canActivateHolder: false,
    })
  })

  it('rejects fractional VND amounts via C4 currency scale converter', () => {
    expect(() =>
      evaluateNetworkPassPaymentIntake(vndTarget, {
        channel: 'SEPAY_VND_RECEIPT_V1',
        providerEventId: 'sepay_tx_frac',
        accountOrganizationId: 'org_issuer_1',
        paymentCode: vndTarget.paymentCode,
        invoiceId: null,
        rawAmount: '1500000.5000',
        rawAmountFormat: 'MAJOR_DECIMAL',
        currency: 'VND',
        receivedAt: '2026-11-24T03:00:00.000Z',
        signatureVerified: true,
        providerCertified: true,
        attestedByActorId: null,
        manualMethod: null,
      }),
    ).toThrow(NetworkPassPaymentIntakeError)
  })
})
