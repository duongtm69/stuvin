import { createHash, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, withTenantContext } from '@stuvin/db'
import {
  NetworkPassLifecycleService,
} from '../src/index'

const databaseName = new URL(process.env.DATABASE_URL ?? 'postgresql://localhost/invalid').pathname.slice(1)
const isIsolatedClone = /^stuvin_web_gate_[a-z0-9_]+$/u.test(databaseName)

describe.skipIf(!isIsolatedClone)(
  'STUVIN Network Pass C4–C8 Full Lifecycle Real-DB Integration (stuvin_app NOBYPASSRLS)',
  () => {
    const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL })
    const app = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL })
    const service = new NetworkPassLifecycleService({
      withTenantContext: (orgId, fn) =>
        withTenantContext(orgId, fn, app, { maxWait: 20000, timeout: 60000 }),
    })

    const ns = `c4c8_lifecycle_${randomUUID().replaceAll('-', '')}`
    const issuerOrgId = `${ns}_org_issuer`
    const partnerOrgId = `${ns}_org_partner`
    const issuerStaffId = `${ns}_user_issuer`
    const partnerStaffId = `${ns}_user_partner`
    const buyerUserId = `${ns}_user_buyer`
    const issuerSessionId = `${ns}_sess_issuer`
    const partnerSessionId = `${ns}_sess_partner`
    const buyerProfileId = `${ns}_cp_buyer`
    const childProfileId = `${ns}_cp_child`
    const usdPassId = `${ns}_pass_usd`
    const vndPassId = `${ns}_pass_vnd`
    const agreementId = `${ns}_agr_1`
    const c2ConfigId = `${ns}_c2_cfg_1`
    const privateClassId = `${ns}_pclass_7`
    const usdPurchaseCmdId = randomUUID()
    const vndPurchaseCmdId = randomUUID()
    const usdInvoiceId = `${ns}_inv_usd`
    const vndInvoiceId = `${ns}_inv_vnd`
    const usdCheckoutId = `${ns}_chk_usd`
    const vndCheckoutId = `${ns}_chk_vnd`

    beforeAll(async () => {
      const now = new Date()
      const future = new Date(Date.now() + 14 * 86_400_000)

      await owner.$transaction(
        async tx => {
          await tx.$executeRaw`SET LOCAL session_replication_role = replica`
          await tx.organization.create({
            data: {
              id: issuerOrgId,
              name: 'STUVIN C4-C8 Issuer Studio',
              slug: `${ns}-issuer`,
              currency: 'USD',
              planTier: 'SCALE',
              onboardingCompleted: true,
            },
          })
          await tx.organization.create({
            data: {
              id: partnerOrgId,
              name: 'STUVIN C4-C8 Partner Studio',
              slug: `${ns}-partner`,
              currency: 'USD',
              planTier: 'SCALE',
              onboardingCompleted: true,
            },
          })
          for (const [uid, sid, email] of [
            [issuerStaffId, issuerSessionId, `${ns}_issuer@example.invalid`],
            [partnerStaffId, partnerSessionId, `${ns}_partner@example.invalid`],
            [buyerUserId, `${ns}_sess_buyer`, `${ns}_buyer@example.invalid`],
          ] as const) {
            await tx.user.create({
              data: {
                id: uid,
                email,
                name: `STUVIN Actor ${uid.slice(-6)}`,
                emailVerified: true,
              },
            })
            await tx.session.create({
              data: {
                id: sid,
                userId: uid,
                token: `${sid}_tok`,
                expiresAt: future,
              },
            })
          }

          await tx.membership.create({
            data: {
              organizationId: issuerOrgId,
              userId: issuerStaffId,
              role: 'ADMIN',
            },
          })
          await tx.membership.create({
            data: {
              organizationId: partnerOrgId,
              userId: partnerStaffId,
              role: 'ADMIN',
            },
          })
          for (const [orgId, uid] of [
            [issuerOrgId, issuerStaffId],
            [partnerOrgId, partnerStaffId],
          ] as const) {
            await tx.platformSubscription.create({
              data: {
                organizationId: orgId,
                planTier: 'SCALE',
                billingCycle: 'MONTHLY',
                status: 'TRIAL',
                currentPeriodStart: now,
                currentPeriodEnd: future,
                trialEndsAt: future,
              },
            })
            await tx.appActivation.create({
              data: {
                organizationId: orgId,
                appId: 'app-memberships',
                activatedBy: uid,
              },
            })
          }

          await tx.customerProfile.create({
            data: {
              id: buyerProfileId,
              organizationId: issuerOrgId,
              userId: buyerUserId,
              fullName: 'STUVIN C4 Buyer Parent',
              status: 'ACTIVE',
            },
          })
          await tx.customerProfile.create({
            data: {
              id: childProfileId,
              organizationId: issuerOrgId,
              fullName: 'STUVIN C5 Beneficiary Child',
              status: 'ACTIVE',
            },
          })

          // Create network + passes + C1 ACCEPTED agreement + C2 config & Private Class target
          const net = await tx.networkMembershipNetwork.create({
            data: {
              id: `${ns}_net`,
              name: 'STUVIN C4-C8 Network',
              ownerOrgId: issuerOrgId,
            },
          })
          await tx.networkMembershipPass.create({
            data: {
              id: usdPassId,
              networkId: net.id,
              issuerOrganizationId: issuerOrgId,
              issuerState: 'RECORDED',
              issuerRecordedById: issuerStaffId,
              issuerRecordedAt: now,
              name: 'STUVIN USD Network Pass 10',
              price: '100.0000',
              currency: 'USD',
              validDays: 30,
              credits: 10,
              status: 'ACTIVE',
              version: 1,
            },
          })
          await tx.networkMembershipPass.create({
            data: {
              id: vndPassId,
              networkId: net.id,
              issuerOrganizationId: issuerOrgId,
              issuerState: 'RECORDED',
              issuerRecordedById: issuerStaffId,
              issuerRecordedAt: now,
              name: 'STUVIN VND Network Pass 5',
              price: '2500000.0000',
              currency: 'VND',
              validDays: 30,
              credits: 5,
              status: 'ACTIVE',
              version: 1,
            },
          })

          const termsHash = createHash('sha256').update(`${ns}:terms`).digest('hex')
          await tx.networkPassAgreement.create({
            data: {
              id: agreementId,
              passId: usdPassId,
              issuerOrganizationId: issuerOrgId,
              partnerOrganizationId: partnerOrgId,
              status: 'ACCEPTED',
              version: 2,
              termsHash,
              termsSnapshot: { version: 1, hash: termsHash, body: 'STUVIN C1 Agreement Terms' },
              createdAt: now,
              updatedAt: now,
            },
          })

          const pClass = await tx.classSchedule.create({
            data: {
              id: privateClassId,
              organizationId: partnerOrgId,
              name: 'STUVIN C6 Private Class Capacity 7',
              classType: 'PRIVATE_CLASS',
              isPrivate: true,
              deliveryMode: 'IN_PERSON',
              maxCapacity: 7,
              startAt: new Date(Date.now() + 7 * 86_400_000),
              endAt: new Date(Date.now() + 7 * 86_400_000 + 3_600_000),
            },
          })

          const scopeHash = createHash('sha256').update(`${ns}:scope`).digest('hex')
          const c2CmdId = randomUUID()
          await tx.$executeRawUnsafe(
            `INSERT INTO public.network_pass_c2_commands (
              id, "organizationId", "actorId", "sessionId", "commandKey",
              "passId", "issuerOrganizationId", operation, "intentHash",
              intent, result, "recordedAt"
            ) VALUES ($1,$2,$3,$4,$5::uuid,$6,$7,'SAVE_CONFIG',$8,'{}'::jsonb,'{}'::jsonb,NOW())`,
            c2CmdId,
            partnerOrgId,
            partnerStaffId,
            partnerSessionId,
            randomUUID(),
            usdPassId,
            issuerOrgId,
            scopeHash,
          )
          await tx.$executeRawUnsafe(
            `INSERT INTO public.network_pass_c2_configs (
              id, "passId", "issuerOrganizationId", "serviceOrganizationId", version,
              binding, "agreementId", "agreementVersion", "termsHash",
              snapshot, "scopeHash", "catalogEvidence", "catalogEvidenceHash",
              "commandId", "confirmedAt"
            ) VALUES ($1,$2,$3,$4,1,'{}'::jsonb,$5,2,$6,'{}'::jsonb,$7,'{}'::jsonb,$7,$8,NOW())`,
            c2ConfigId,
            usdPassId,
            issuerOrgId,
            partnerOrgId,
            agreementId,
            termsHash,
            scopeHash,
            c2CmdId,
          )
          await tx.$executeRawUnsafe(
            `INSERT INTO public.network_pass_c2_targets (
              "configId", "serviceOrganizationId", ordinal, kind,
              "classScheduleId", "venueMode", "catalogSnapshot"
            ) VALUES ($1,$2,1,'CLASS_SCHEDULE',$3,'ONLINE','{}'::jsonb)`,
            c2ConfigId,
            partnerOrgId,
            pClass.id,
          )

          // Insert C3 pending Invoice + OnlineCheckoutSession snapshots for USD and VND orders
          const usdQuoteHash = createHash('sha256').update(`${ns}:usd_quote`).digest('hex')
          const vndQuoteHash = createHash('sha256').update(`${ns}:vnd_quote`).digest('hex')

          await tx.invoice.create({
            data: {
              id: usdInvoiceId,
              organizationId: issuerOrgId,
              customerProfileId: buyerProfileId,
              sourceType: 'PACKAGE',
              sourceId: usdPurchaseCmdId,
              sourceKey: `network-purchase:${usdQuoteHash}`,
              pricingSourceType: 'NETWORK_PASS_C3',
              pricingSourceId: usdPassId,
              paymentCode: 'STVC4USD01',
              description: 'STUVIN C3 USD Pass Order',
              amount: '100.0000',
              currency: 'USD',
              status: 'PENDING',
              dueAt: future,
            },
          })
          await tx.onlineCheckoutSession.create({
            data: {
              id: usdCheckoutId,
              organizationId: issuerOrgId,
              userId: buyerUserId,
              customerProfileId: buyerProfileId,
              invoiceId: usdInvoiceId,
              sessionType: 'MEMBERSHIP_OR_PACK',
              status: 'PENDING',
              totalAmount: '100.0000',
              currency: 'USD',
              idempotencyKey: `network-purchase:${usdQuoteHash}`,
              payloadHash: usdQuoteHash,
              itemSnapshot: {
                kind: 'STUVIN_NETWORK_PASS_PURCHASE_V1',
                purchaseCommandId: usdPurchaseCmdId,
                quoteHash: usdQuoteHash,
                snapshot: {
                  quoteId: randomUUID(),
                  pass: { id: usdPassId, name: 'STUVIN USD Network Pass 10', version: 1 },
                  seller: { organizationId: issuerOrgId, name: 'STUVIN C4-C8 Issuer Studio' },
                  source: {
                    organizationId: partnerOrgId,
                    linkId: randomUUID(),
                    configId: c2ConfigId,
                    scopeHash,
                  },
                  buyer: {
                    customerProfileId: buyerProfileId,
                    beneficiaryCustomerProfileId: childProfileId,
                  },
                  price: {
                    currency: 'USD',
                    scale: 2,
                    totalAmount: '100.0000',
                  },
                  benefits: {
                    credits: { kind: 'LIMITED', count: 10 },
                    validity: { duration: { kind: 'ELAPSED_HOURS', hours: 720 } },
                  },
                  terms: { hash: termsHash },
                },
              },
            },
          })

          await tx.invoice.create({
            data: {
              id: vndInvoiceId,
              organizationId: issuerOrgId,
              customerProfileId: buyerProfileId,
              sourceType: 'PACKAGE',
              sourceId: vndPurchaseCmdId,
              sourceKey: `network-purchase:${vndQuoteHash}`,
              pricingSourceType: 'NETWORK_PASS_C3',
              pricingSourceId: vndPassId,
              paymentCode: 'STVC4VND01',
              description: 'STUVIN C3 VND Pass Order',
              amount: '2500000.0000',
              currency: 'VND',
              status: 'PENDING',
              dueAt: future,
            },
          })
          await tx.onlineCheckoutSession.create({
            data: {
              id: vndCheckoutId,
              organizationId: issuerOrgId,
              userId: buyerUserId,
              customerProfileId: buyerProfileId,
              invoiceId: vndInvoiceId,
              sessionType: 'MEMBERSHIP_OR_PACK',
              status: 'PENDING',
              totalAmount: '2500000.0000',
              currency: 'VND',
              idempotencyKey: `network-purchase:${vndQuoteHash}`,
              payloadHash: vndQuoteHash,
              itemSnapshot: {
                kind: 'STUVIN_NETWORK_PASS_PURCHASE_V1',
                purchaseCommandId: vndPurchaseCmdId,
                quoteHash: vndQuoteHash,
                snapshot: {
                  quoteId: randomUUID(),
                  pass: { id: vndPassId, name: 'STUVIN VND Network Pass 5', version: 1 },
                  seller: { organizationId: issuerOrgId, name: 'STUVIN C4-C8 Issuer Studio' },
                  source: {
                    organizationId: issuerOrgId,
                    linkId: randomUUID(),
                    configId: c2ConfigId,
                    scopeHash,
                  },
                  buyer: {
                    customerProfileId: buyerProfileId,
                    beneficiaryCustomerProfileId: buyerProfileId,
                  },
                  price: {
                    currency: 'VND',
                    scale: 0,
                    totalAmount: '2500000.0000',
                  },
                  benefits: {
                    credits: { kind: 'LIMITED', count: 5 },
                    validity: { duration: { kind: 'ELAPSED_HOURS', hours: 720 } },
                  },
                  terms: { hash: termsHash },
                },
              },
            },
          })
        },
        { maxWait: 20000, timeout: 60000 },
      )
    }, 60000)

    afterAll(async () => {
      const orgs = [issuerOrgId, partnerOrgId]
      const users = [issuerStaffId, partnerStaffId, buyerUserId]
      await owner.$transaction(
        async tx => {
          await tx.$executeRaw`SET LOCAL session_replication_role = replica`
          await tx.$executeRawUnsafe(
            `DELETE FROM public.network_pass_c2_targets WHERE "configId" = $1`,
            c2ConfigId,
          )
          await tx.$executeRawUnsafe(
            `DELETE FROM public.network_pass_c2_configs WHERE id = $1`,
            c2ConfigId,
          )
          await tx.$executeRawUnsafe(
            `DELETE FROM public.network_pass_c2_commands WHERE "organizationId" = ANY($1::text[])`,
            orgs,
          )
          await tx.appActivation.deleteMany({ where: { organizationId: { in: orgs } } })
          await tx.platformSubscription.deleteMany({ where: { organizationId: { in: orgs } } })
          await tx.outboxEvent.deleteMany({ where: { organizationId: { in: orgs } } })
          await tx.auditLogBusiness.deleteMany({ where: { organizationId: { in: orgs } } })
          await tx.onlineCheckoutSession.deleteMany({ where: { organizationId: { in: orgs } } })
          await tx.invoice.deleteMany({ where: { organizationId: { in: orgs } } })
          await tx.classSchedule.deleteMany({ where: { organizationId: { in: orgs } } })
          await tx.networkPassAgreement.deleteMany({ where: { issuerOrganizationId: { in: orgs } } })
          await tx.networkMembershipPass.deleteMany({ where: { issuerOrganizationId: { in: orgs } } })
          await tx.networkMembershipNetwork.deleteMany({ where: { ownerOrgId: { in: orgs } } })
          await tx.customerProfile.deleteMany({ where: { organizationId: { in: orgs } } })
          await tx.membership.deleteMany({ where: { organizationId: { in: orgs } } })
          await tx.session.deleteMany({ where: { userId: { in: users } } })
          await tx.user.deleteMany({ where: { id: { in: users } } })
          await tx.organization.deleteMany({ where: { id: { in: orgs } } })
        },
        { maxWait: 20000, timeout: 60000 },
      )
      await app.$disconnect()
      await owner.$disconnect()
    }, 60000)

    it(
      '1. Executes C4 payment intake (underpaid -> RECONCILIATION_REQUIRED, exact CASH -> SETTLED_EXACT, replay/conflict/duplicate event) -> C5 holder activation -> C6 Private Class capacity 7 redemption & restore -> C7 prorated refund',
      async () => {
        const issuerScope = {
          organizationId: issuerOrgId,
          actorId: issuerStaffId,
          sessionId: issuerSessionId,
        }

        // C5 before C4 settlement must fail with 409 NETWORK_C5_SETTLEMENT_PROOF_REQUIRED
        await expect(
          service.activateHolder({
            commandKey: randomUUID(),
            confirmed: true,
            expectedScope: issuerScope,
            purchaseCommandId: usdPurchaseCmdId,
          }),
        ).rejects.toMatchObject({
          code: 'NETWORK_C5_SETTLEMENT_PROOF_REQUIRED',
          status: 409,
        })

        // C4 Underpaid ($80 instead of $100) -> RECONCILIATION_REQUIRED
        const underpaid = await service.settlePayment({
          commandKey: randomUUID(),
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: usdPurchaseCmdId,
          channel: 'ISSUER_MANUAL_ATTESTATION_V1',
          providerEventId: `${ns}_evt_underpaid`,
          receivedAmount: '80.0000',
          currency: 'USD',
          signatureVerified: true,
          manualMethod: 'BANK_TRANSFER_MANUAL',
        })
        expect(underpaid.settlement.outcome).toBe('RECONCILIATION_REQUIRED')
        expect(underpaid.settlement.reason).toBe('UNDERPAID')
        expect(underpaid.settlement.canActivateHolder).toBe(false)

        // C5 must still reject when only RECONCILIATION_REQUIRED exists
        await expect(
          service.activateHolder({
            commandKey: randomUUID(),
            confirmed: true,
            expectedScope: issuerScope,
            purchaseCommandId: usdPurchaseCmdId,
          }),
        ).rejects.toMatchObject({
          code: 'NETWORK_C5_SETTLEMENT_PROOF_REQUIRED',
          status: 409,
        })

        // C4 Exact settlement ($100.0000 USD CASH) -> SETTLED_EXACT
        const settleKey = randomUUID()
        const settled = await service.settlePayment({
          commandKey: settleKey,
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: usdPurchaseCmdId,
          channel: 'ISSUER_MANUAL_ATTESTATION_V1',
          providerEventId: `${ns}_evt_exact_usd`,
          receivedAmount: '100.0000',
          currency: 'USD',
          signatureVerified: true,
          manualMethod: 'CASH',
        })
        expect(settled.replayed).toBe(false)
        expect(settled.settlement.outcome).toBe('SETTLED_EXACT')
        expect(settled.settlement.canActivateHolder).toBe(true)

        // Replay exact commandKey
        const settleReplay = await service.settlePayment({
          commandKey: settleKey,
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: usdPurchaseCmdId,
          channel: 'ISSUER_MANUAL_ATTESTATION_V1',
          providerEventId: `${ns}_evt_exact_usd`,
          receivedAmount: '100.0000',
          currency: 'USD',
          signatureVerified: true,
          manualMethod: 'CASH',
        })
        expect(settleReplay.replayed).toBe(true)
        expect(settleReplay.settlement.evidenceHash).toBe(settled.settlement.evidenceHash)

        // Conflict on same commandKey with different amount
        await expect(
          service.settlePayment({
            commandKey: settleKey,
            confirmed: true,
            expectedScope: issuerScope,
            purchaseCommandId: usdPurchaseCmdId,
            channel: 'ISSUER_MANUAL_ATTESTATION_V1',
            providerEventId: `${ns}_evt_exact_usd`,
            receivedAmount: '95.0000',
            currency: 'USD',
            signatureVerified: true,
            manualMethod: 'CASH',
          }),
        ).rejects.toMatchObject({
          code: 'NETWORK_C4_COMMAND_CONFLICT',
          status: 409,
        })

        // Duplicate providerEventId with new commandKey -> REJECTED (DUPLICATE_PROVIDER_EVENT)
        const dupEvent = await service.settlePayment({
          commandKey: randomUUID(),
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: usdPurchaseCmdId,
          channel: 'ISSUER_MANUAL_ATTESTATION_V1',
          providerEventId: `${ns}_evt_exact_usd`,
          receivedAmount: '100.0000',
          currency: 'USD',
          signatureVerified: true,
          manualMethod: 'CASH',
        })
        expect(dupEvent.settlement.outcome).toBe('REJECTED')
        expect(dupEvent.settlement.reason).toBe('DUPLICATE_PROVIDER_EVENT')

        // C5 Activate holder
        const activateKey = randomUUID()
        const activated = await service.activateHolder({
          commandKey: activateKey,
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: usdPurchaseCmdId,
        })
        expect(activated.replayed).toBe(false)
        expect(activated.holder.status).toBe('ACTIVE')
        expect(activated.holder.beneficiaryCustomerProfileId).toBe(childProfileId)
        expect(activated.holder.usedCredits).toBe(0)
        expect(activated.holder.totalCredits).toBe(10)

        const activatedReplay = await service.activateHolder({
          commandKey: randomUUID(),
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: usdPurchaseCmdId,
        })
        expect(activatedReplay.replayed).toBe(true)
        expect(activatedReplay.holder.holderId).toBe(activated.holder.holderId)

        // C6 Redeem 3 credits on Partner Studio's Private Class (maxCapacity: 7)
        const redeemKey1 = randomUUID()
        const futureStart = new Date(Date.now() + 7 * 86_400_000).toISOString()
        const redeemed1 = await service.redeemCredit({
          commandKey: redeemKey1,
          confirmed: true,
          expectedScope: issuerScope,
          issuerOrganizationId: issuerOrgId,
          purchaseCommandId: usdPurchaseCmdId,
          service: {
            targetType: 'PRIVATE_CLASS',
            targetId: privateClassId,
            hostOrganizationId: partnerOrgId,
            maxCapacity: 7,
            label: 'STUVIN C6 Private Class Capacity 7',
            creditsRequired: 3,
            startsAt: futureStart,
            cancellationCutoffHours: 12,
          },
          currentEnrolledCount: 2,
        })
        expect(redeemed1.replayed).toBe(false)
        expect(redeemed1.decision.allowed).toBe(true)
        expect(redeemed1.decision.code).toBe('NETWORK_C6_CREDIT_CONSUMED')
        expect(redeemed1.decision.usedCreditsAfter).toBe(3)
        expect(redeemed1.decision.remainingCreditsAfter).toBe(7)

        // C6 Restore those 3 credits before cutoff
        const restored1 = await service.restoreCredit({
          commandKey: randomUUID(),
          confirmed: true,
          expectedScope: issuerScope,
          issuerOrganizationId: issuerOrgId,
          purchaseCommandId: usdPurchaseCmdId,
          redemptionCommandKey: redeemKey1,
          cancelledByStudio: false,
        })
        expect(restored1.restored).toBe(true)
        expect(restored1.code).toBe('NETWORK_C6_CREDIT_RESTORED')
        expect(restored1.usedCreditsAfter).toBe(0)

        // C6 Redeem 3 credits again on Partner Studio's Private Class (leaving 7/10 credits remaining)
        const redeemed2 = await service.redeemCredit({
          commandKey: randomUUID(),
          confirmed: true,
          expectedScope: issuerScope,
          issuerOrganizationId: issuerOrgId,
          purchaseCommandId: usdPurchaseCmdId,
          service: {
            targetType: 'PRIVATE_CLASS',
            targetId: privateClassId,
            hostOrganizationId: partnerOrgId,
            maxCapacity: 7,
            label: 'STUVIN C6 Private Class Capacity 7',
            creditsRequired: 3,
            startsAt: futureStart,
            cancellationCutoffHours: 12,
          },
          currentEnrolledCount: 4,
        })
        expect(redeemed2.decision.allowed).toBe(true)
        expect(redeemed2.decision.usedCreditsAfter).toBe(3)
        expect(redeemed2.decision.remainingCreditsAfter).toBe(7)

        // C7 Full unused refund must be denied because 3 credits were used
        const deniedFullRefund = await service.refundPass({
          commandKey: randomUUID(),
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: usdPurchaseCmdId,
          policyMode: 'FULL_UNUSED_ONLY',
          reason: 'Yêu cầu hoàn toàn bộ khi đã dùng credit',
        })
        expect(deniedFullRefund.decision.allowed).toBe(false)
        expect(deniedFullRefund.decision.code).toBe('NETWORK_C7_CREDITS_ALREADY_USED')

        // C7 Prorated refund approves 70.0000 USD (7/10 remaining credits) and marks holder REFUNDED
        const refundKey = randomUUID()
        const approvedProrated = await service.refundPass({
          commandKey: refundKey,
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: usdPurchaseCmdId,
          policyMode: 'PRORATED_REMAINING_CREDITS',
          reason: 'Hoàn tiền theo tỷ lệ 7/10 credit còn lại tại STUVIN',
        })
        expect(approvedProrated.replayed).toBe(false)
        expect(approvedProrated.decision.allowed).toBe(true)
        expect(approvedProrated.decision.code).toBe('NETWORK_C7_PRORATED_REFUND_APPROVED')
        expect(approvedProrated.decision.refundableAmount).toBe('70.0000')
        expect(approvedProrated.decision.holderStatusAfter).toBe('REFUNDED')
      },
      60000,
    )

    it(
      '2. Settles VND order via SEPAY_VND_RECEIPT_V1 signed webhook, activates holder, consumes 2 credits at issuer studio, and produces currency-isolated C8 reconciliation buckets (USD vs VND)',
      async () => {
        const issuerScope = {
          organizationId: issuerOrgId,
          actorId: issuerStaffId,
          sessionId: issuerSessionId,
        }

        const vndSettled = await service.settlePayment({
          commandKey: randomUUID(),
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: vndPurchaseCmdId,
          channel: 'SEPAY_VND_RECEIPT_V1',
          providerEventId: `${ns}_sepay_vnd_1`,
          receivedAmount: '2500000.0000',
          currency: 'VND',
          signatureVerified: true,
        })
        expect(vndSettled.settlement.outcome).toBe('SETTLED_EXACT')
        expect(vndSettled.settlement.canActivateHolder).toBe(true)

        const vndHolder = await service.activateHolder({
          commandKey: randomUUID(),
          confirmed: true,
          expectedScope: issuerScope,
          purchaseCommandId: vndPurchaseCmdId,
        })
        expect(vndHolder.holder.status).toBe('ACTIVE')
        expect(vndHolder.holder.totalCredits).toBe(5)

        const vndRedeemed = await service.redeemCredit({
          commandKey: randomUUID(),
          confirmed: true,
          expectedScope: issuerScope,
          issuerOrganizationId: issuerOrgId,
          purchaseCommandId: vndPurchaseCmdId,
          service: {
            targetType: 'PRIVATE_CLASS',
            targetId: privateClassId,
            hostOrganizationId: issuerOrgId,
            maxCapacity: 7,
            label: 'STUVIN Issuer Private Class Capacity 7',
            creditsRequired: 2,
            startsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
            cancellationCutoffHours: 12,
          },
          currentEnrolledCount: 1,
        })
        expect(vndRedeemed.decision.allowed).toBe(true)
        expect(vndRedeemed.decision.usedCreditsAfter).toBe(2)

        const report = await service.getReconciliationReport(issuerScope)
        expect(report.issuerOrganizationId).toBe(issuerOrgId)
        const usdBucket = report.buckets.find(b => b.currency === 'USD')
        const vndBucket = report.buckets.find(b => b.currency === 'VND')

        expect(usdBucket).toEqual({
          currency: 'USD',
          totalOrders: 1,
          activeHolders: 0,
          pendingOrders: 0,
          refundedHolders: 1,
          grossBilledAmount: '100.0000',
          grossSettledAmount: '100.0000',
          grossRefundedAmount: '70.0000',
          netRetainedAmount: '30.0000',
          totalCreditsConsumed: 3,
          issuerStudioCreditsConsumed: 0,
          partnerStudioCreditsConsumed: 3,
        })

        expect(vndBucket).toEqual({
          currency: 'VND',
          totalOrders: 1,
          activeHolders: 1,
          pendingOrders: 0,
          refundedHolders: 0,
          grossBilledAmount: '2500000.0000',
          grossSettledAmount: '2500000.0000',
          grossRefundedAmount: '0.0000',
          netRetainedAmount: '2500000.0000',
          totalCreditsConsumed: 2,
          issuerStudioCreditsConsumed: 2,
          partnerStudioCreditsConsumed: 0,
        })
      },
      60000,
    )
  },
)
