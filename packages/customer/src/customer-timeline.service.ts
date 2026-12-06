import { withTenantContext, type Prisma } from '@stuvin/db'
import * as crypto from 'node:crypto'

import { z } from 'zod'

function recursiveSortKeys(obj: unknown): unknown {
  if (obj === null || typeof obj !== 'object') {
    return obj
  }
  if (Array.isArray(obj)) {
    return obj.map(recursiveSortKeys)
  }
  return Object.keys(obj)
    .sort()
    .reduce((sorted: Record<string, unknown>, key) => {
      sorted[key] = recursiveSortKeys((obj as Record<string, unknown>)[key])
      return sorted
    }, {})
}

function getCanonicalHash(payload: Record<string, unknown>): string {
  const sortedStr = JSON.stringify(recursiveSortKeys(payload))
  return crypto.createHash('sha256').update(sortedStr).digest('hex')
}

// Bounded generic payload schemas per event type
const GenericPayloadSchema = z.record(z.unknown())
const NotePayloadSchema = z.object({
  noteId: z.string(),
  contentPreview: z.string().optional(),
}).catchall(z.unknown())

function validatePayload(eventType: string, payload: unknown) {
  switch (eventType) {
    case 'NOTE_CREATED':
    case 'NOTE_UPDATED':
      return NotePayloadSchema.parse(payload)
    default:
      return GenericPayloadSchema.parse(payload || {})
  }
}

export interface AppendTimelineEventInput {
  organizationId: string
  customerId: string
  eventType: string
  sourceDomain: string
  sourceEntityId?: string
  actorUserId?: string
  actorName?: string
  idempotencyKey: string
  payload?: Record<string, unknown>
  occurredAt?: Date
}

export class CustomerTimelineService {
  /**
   * Append an event to the Customer Timeline with idempotency handling.
   */
  static async appendTimelineEvent(input: AppendTimelineEventInput) {
    if (!input.organizationId || !input.customerId) {
      throw new Error('organizationId and customerId are required')
    }
    if (!input.idempotencyKey) {
      throw new Error('idempotencyKey is required')
    }
    
    // Bounded payload validation
    const parsedPayload = validatePayload(input.eventType, input.payload)
    const size = Buffer.byteLength(JSON.stringify(parsedPayload), 'utf8')
    if (size > 65536) { // 64KB limit
      throw new Error('Payload exceeds maximum size of 64KB')
    }

    const existing = await withTenantContext(input.organizationId, async (tx) => {
      return tx.customerTimelineEvent.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: input.organizationId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      })
    })

    if (existing) {
      const existingPayload = (existing.payload as Record<string, unknown>) || {}
      const incomingPayload = input.payload || {}
      if (getCanonicalHash(existingPayload) === getCanonicalHash(incomingPayload)) {
        return existing // Safe replay
      } else {
        throw new Error(`IDEMPOTENCY_CONFLICT: Event ${input.idempotencyKey} already exists with a different payload.`)
      }
    }

    try {
      return await withTenantContext(input.organizationId, async (tx) => {
        return tx.customerTimelineEvent.create({
          data: {
            organizationId: input.organizationId,
            customerId: input.customerId,
            eventType: input.eventType,
            sourceDomain: input.sourceDomain,
            sourceEntityId: input.sourceEntityId || null,
            actorUserId: input.actorUserId || null,
            actorName: input.actorName || null,
            idempotencyKey: input.idempotencyKey,
            payload: parsedPayload as unknown as Prisma.InputJsonValue,
            occurredAt: input.occurredAt || new Date(),
          },
        })
      })
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const fallbackExisting = await withTenantContext(input.organizationId, async (tx) => {
          return tx.customerTimelineEvent.findUnique({
            where: {
              organizationId_idempotencyKey: {
                organizationId: input.organizationId,
                idempotencyKey: input.idempotencyKey,
              },
            },
          })
        })
        if (!fallbackExisting) throw error
        const existingPayload = (fallbackExisting.payload as Record<string, unknown>) || {}
        const incomingPayload = input.payload || {}
        if (getCanonicalHash(existingPayload) === getCanonicalHash(incomingPayload)) {
          return fallbackExisting
        } else {
          throw new Error(`IDEMPOTENCY_CONFLICT: Event ${input.idempotencyKey} already exists with a different payload.`)
        }
      }
      throw error
    }
  }

  /**
   * Get timeline events for a customer.
   */
  static async getTimeline(organizationId: string, customerId: string, limit = 50) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.customerTimelineEvent.findMany({
        where: {
          organizationId,
          customerId,
        },
        orderBy: { occurredAt: 'desc' },
        take: limit,
      })
    })
  }
}
