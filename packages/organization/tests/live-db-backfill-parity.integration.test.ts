import { describe, it, expect } from 'vitest'
import path from 'path'

if (typeof (process as any).loadEnvFile === 'function') {
  try {
    (process as any).loadEnvFile(path.resolve(__dirname, '../../../.env'))
  } catch {}
}

import { prisma } from '@stuvin/db'
import { PlatformBackfillService } from '../src/platform-backfill.service'
import { BillingParityService } from '../src/billing-parity.service'

const liveBackfillDescribe = process.env.RUN_LIVE_BACKFILL_CERTIFICATION === 'true' ? describe : describe.skip

liveBackfillDescribe('Live PostgreSQL Database Backfill & Parity Certification (Gate R2)', () => {
  it('executes real database backfill, proves idempotency, and certifies 100% clean parity', async () => {
    // 1. Snapshot counts before backfill
    const totalOrgs = await prisma.organization.count()
    const legacySubsBefore = await prisma.subscription.count()
    const platformPaymentsBefore = await prisma.platformPayment.count()

    console.log(`[Integration Test] Total organizations in live DB: ${totalOrgs}`)
    console.log(`[Integration Test] Legacy subscriptions: ${legacySubsBefore}`)
    console.log(`[Integration Test] Existing PlatformPayments: ${platformPaymentsBefore}`)

    // 2. Execute Backfill (Pass 1)
    const pass1 = await PlatformBackfillService.backfillAll({ dryRun: false })
    console.log('[Integration Test] Pass 1 results:', JSON.stringify(pass1))

    expect(pass1.totalScanned).toBe(totalOrgs)
    expect(pass1.errors.length).toBe(0)

    // 3. Execute Backfill (Pass 2 - IDEMPOTENCY CHECK)
    const pass2 = await PlatformBackfillService.backfillAll({ dryRun: false })
    console.log('[Integration Test] Pass 2 results (Idempotency):', JSON.stringify(pass2))

    expect(pass2.totalScanned).toBe(totalOrgs)
    expect(pass2.backfilled).toBe(0)
    expect(pass2.repaired).toBe(0)
    expect(pass2.alreadyAuthoritative).toBe(totalOrgs)
    expect(pass2.errors.length).toBe(0)

    // 4. Parity Verification
    const parity = await BillingParityService.verifyParity()
    console.log('[Integration Test] Parity Verification:', JSON.stringify(parity))

    expect(parity.isParityClean).toBe(true)
    expect(parity.totalOrgs).toBe(totalOrgs)
    expect(parity.canonicalSubsCount).toBe(totalOrgs)
    expect(parity.missingPlatformSubsCount).toBe(0)
    expect(parity.driftedTiersCount).toBe(0)
    expect(parity.discrepancies.length).toBe(0)

    // 5. Invariant Certification: NO fake PlatformPayments created
    const platformPaymentsAfter = await prisma.platformPayment.count()
    expect(platformPaymentsAfter).toBe(platformPaymentsBefore)

    // 6. Invariant Certification: NO writes to legacy subscription table
    const legacySubsAfter = await prisma.subscription.count()
    expect(legacySubsAfter).toBe(legacySubsBefore)
  }, 30000)
})
