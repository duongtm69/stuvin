import { eventBus as domainEventBus, type EventBus } from '@stuvin/events'
import { BookingCancelledHandler } from '@stuvin/class'

let initialized = false

export function getEventBus(): EventBus {
  if (!initialized) {
    initialized = true
    try {
      const handler = new BookingCancelledHandler(domainEventBus)
      handler.register()
    } catch (err) {
      console.warn('[EventBus] Error registering BookingCancelledHandler:', err)
    }
  }
  return domainEventBus
}
