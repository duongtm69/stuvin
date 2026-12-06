/**
 * notification.validator.ts — Zod Schemas for Notification Domain
 *
 * Rules:
 * 1. Recipient XOR validation: exactly one of recipientUserId XOR recipientStudentId
 * 2. Per-notificationType template variable schemas: missing required variable fails validation before enqueue
 */

import { z } from 'zod'

// Recipient XOR validation
export const RecipientXorSchema = z.object({
  recipientUserId: z.string().min(1).optional(),
  recipientStudentId: z.string().min(1).optional(),
  recipientCustomerProfileId: z.string().min(1).optional(),
}).refine(
  (data) => {
    const hasUser = Boolean(data.recipientUserId)
    const hasParticipant = Boolean(data.recipientStudentId || data.recipientCustomerProfileId)
    return (hasUser && !hasParticipant) || (!hasUser && hasParticipant)
  },
  {
    message: 'Recipient must specify exactly one of recipientUserId XOR recipientParticipantId',
  },
)

// Template variable schemas per notificationType
export const InvoiceCreatedVariablesSchema = z.object({
  paymentCode: z.string().min(1),
  amount: z.string().min(1),
  currency: z.string().default('VND'),
  description: z.string().min(1),
  studentName: z.string().default('Học viên'),
})

export const PaymentReceivedVariablesSchema = z.object({
  amount: z.string().min(1),
  currency: z.string().default('VND'),
  provider: z.string().min(1),
})

export const ClassScheduleCancelledVariablesSchema = z.object({
  className: z.string().min(1),
  reason: z.string().min(1),
})

export const WaitlistPromotedVariablesSchema = z.object({
  className: z.string().min(1),
  studentName: z.string().default('Học viên'),
})

export const PayrollPeriodLockedVariablesSchema = z.object({
  period: z.string().min(1),
  totalAmount: z.union([z.string(), z.number()]),
})

export const VARIABLE_SCHEMAS: Record<string, z.ZodSchema> = {
  invoice_created: InvoiceCreatedVariablesSchema,
  payment_received: PaymentReceivedVariablesSchema,
  class_schedule_cancelled: ClassScheduleCancelledVariablesSchema,
  waitlist_promoted: WaitlistPromotedVariablesSchema,
  payroll_period_locked: PayrollPeriodLockedVariablesSchema,
}

export function validateTemplateVariables(type: string, variables: Record<string, unknown>): Record<string, unknown> {
  const schema = VARIABLE_SCHEMAS[type]
  if (schema) {
    return schema.parse(variables) as Record<string, unknown>
  }
  return variables
}

export const UpdatePreferenceSchema = z.object({
  notificationType: z.string().min(1),
  channel: z.enum(['IN_APP', 'EMAIL', 'ZALO']),
  enabled: z.boolean(),
})
