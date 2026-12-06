/**
 * finance.events.ts — Event subscriptions for the Finance domain
 *
 * Finance subscribes to: class.enrollment_activated
 * Finance emits: finance.invoice_created, finance.payment_received, finance.refund_processed
 */

import type { EventBus } from '@stuvin/events'
import type { FinanceService } from './finance.service.ts'

export function registerFinanceSubscribers(
  eventBus: EventBus,
  financeService: FinanceService,
): void {
  // Subscribe to enrollment activation — trigger invoice creation
  eventBus.subscribe('class.enrollment_activated', async (event) => {
    try {
      await financeService.handleEnrollmentActivated(
        event as Parameters<typeof financeService.handleEnrollmentActivated>[0],
      )
    } catch {
      // Log but don't rethrow — event bus resilience
      // ReconciliationJob will catch missed invoices
    }
  })

  // Subscribe to enrollment cancellation — trigger invoice cancellation (if PENDING)
  eventBus.subscribe('class.enrollment_cancelled', async (event) => {
    try {
      await financeService.handleEnrollmentCancelled(
        event as Parameters<typeof financeService.handleEnrollmentCancelled>[0],
      )
    } catch (err) {
      console.error('[finance] Failed to handle class.enrollment_cancelled:', err)
    }
  })
}
