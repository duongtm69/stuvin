#!/usr/bin/env tsx
/**
 * scripts/backfill-platform-subscriptions.ts
 *
 * Operational CLI script to backfill canonical PlatformSubscription records
 * and certify 100% parity across all organizations (Gate R2).
 *
 * Usage:
 *   pnpm tsx scripts/backfill-platform-subscriptions.ts --dry-run
 *   pnpm tsx scripts/backfill-platform-subscriptions.ts --execute
 */

import { PlatformBackfillService } from '../packages/organization/src/platform-backfill.service.ts'
import { BillingParityService } from '../packages/organization/src/billing-parity.service.ts'

async function main() {
  const args = process.argv.slice(2)
  const isDryRun = !args.includes('--execute')

  console.log('============================================================')
  console.log('STUVIN PLATFORM BILLING UNIFICATION — DATA BACKFILL (R2)')
  console.log(`MODE: ${isDryRun ? 'DRY-RUN (Simulated)' : 'EXECUTE (Live Migration)'}`)
  console.log('============================================================\n')

  console.log('Phase 1: Running Backfill & Drift Reconciliation...')
  const backfillResult = await PlatformBackfillService.backfillAll({ dryRun: isDryRun })

  console.log('Backfill Execution Summary:')
  console.log(`- Total Organizations Scanned : ${backfillResult.totalScanned}`)
  console.log(`- Missing Subscriptions Created : ${backfillResult.backfilled}`)
  console.log(`- Drifted Tiers Repaired        : ${backfillResult.repaired}`)
  console.log(`- Already Authoritative & Clean : ${backfillResult.alreadyAuthoritative}`)
  console.log(`- Errors Encountered           : ${backfillResult.errors.length}`)

  if (backfillResult.errors.length > 0) {
    console.error('\nErrors:')
    for (const err of backfillResult.errors) {
      console.error(`  [${err.orgId}]: ${err.error}`)
    }
  }

  console.log('\nPhase 2: Verifying Parity Across All Tenants...')
  const parityResult = await BillingParityService.verifyParity()

  console.log('Parity Verification Summary:')
  console.log(`- Total Organizations          : ${parityResult.totalOrgs}`)
  console.log(`- Canonical Subscriptions Count : ${parityResult.canonicalSubsCount}`)
  console.log(`- Legacy Subscriptions Count    : ${parityResult.legacySubsCount}`)
  console.log(`- Missing Platform Subscriptions: ${parityResult.missingPlatformSubsCount}`)
  console.log(`- Drifted Tiers Count           : ${parityResult.driftedTiersCount}`)
  console.log(`- Parity Clean Status           : ${parityResult.isParityClean ? 'PASS (100% Parity)' : 'FAIL (Discrepancies found)'}`)

  if (!parityResult.isParityClean) {
    console.warn('\nDiscrepancies:')
    for (const d of parityResult.discrepancies) {
      console.warn(`  [${d.orgId}] ${d.issue}:`, JSON.stringify(d.details))
    }
  }

  if (isDryRun) {
    console.log('\nTo apply changes to the database, run with --execute.')
  } else {
    console.log('\nMigration complete.')
  }
}

main().catch((err) => {
  console.error('Fatal backfill error:', err)
  process.exit(1)
})
