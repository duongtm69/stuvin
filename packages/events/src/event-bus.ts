/**
 * packages/events/src/event-bus.ts — Typed in-process Event Bus
 *
 * Design:
 * - Synchronous publish (xử lý handlers theo thứ tự)
 * - Async handlers được await — nếu 1 handler fail, log error nhưng tiếp tục handlers còn lại
 * - Wildcard '*' để subscribe mọi event (dùng cho Audit Log subscriber)
 * - Singleton export `eventBus`
 *
 * Giới hạn: in-process only. Phase 3+ sẽ tích hợp BullMQ cho cross-service events.
 */

import type { AnyDomainEvent, DomainEvent } from './domain-events'

type EventHandler<T extends DomainEvent = AnyDomainEvent> = (
  event: T,
) => void | Promise<void>

export class EventBus {
  private handlers = new Map<string, Set<EventHandler>>()

  /**
   * Subscribe một handler cho một event type cụ thể.
   * Dùng '*' để nhận tất cả events (audit log subscriber).
   */
  subscribe<T extends AnyDomainEvent>(
    type: T['type'] | '*',
    handler: EventHandler<T>,
  ): () => void {
    if (!this.handlers.has(type)) {
      this.handlers.set(type, new Set())
    }
    this.handlers.get(type)!.add(handler as EventHandler)

    // Trả về unsubscribe function
    return () => this.unsubscribe(type, handler as EventHandler)
  }

  unsubscribe(type: string, handler: EventHandler): void {
    this.handlers.get(type)?.delete(handler)
  }

  /**
   * Publish một event.
   * Gọi tất cả handlers đăng ký cho event type này VÀ wildcard handlers.
   * Handler errors được log nhưng không dừng các handler khác.
   */
  async publish<T extends AnyDomainEvent>(event: T): Promise<void> {
    const specificHandlers = this.handlers.get(event.type) ?? new Set()
    const wildcardHandlers = this.handlers.get('*') ?? new Set()
    const allHandlers = [...specificHandlers, ...wildcardHandlers]

    if (allHandlers.length === 0) return

    await Promise.allSettled(
      allHandlers.map(async (handler) => {
        try {
          await handler(event)
        } catch (err) {
          // Không để 1 handler fail dừng toàn bộ — log và tiếp tục
          console.error(
            `[EventBus] Handler failed for event "${event.type}":`,
            err,
          )
        }
      }),
    )
  }

  /** Xóa tất cả handlers — dùng trong tests */
  clear(): void {
    this.handlers.clear()
  }

  /** Số lượng handlers đang active — dùng trong tests */
  handlerCount(type: string): number {
    return this.handlers.get(type)?.size ?? 0
  }
}

// Singleton — dùng chung trong toàn app
export const eventBus = new EventBus()
