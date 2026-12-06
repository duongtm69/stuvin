/**
 * finance.validator.ts — Zod schemas for the Finance domain
 *
 * Rule: ALL inputs to service methods must pass through Zod validation.
 * No business logic here — only shape/format validation.
 */

import { z } from 'zod'

// ----------------------------------------------------------------
// Sepay webhook payload schema
// Based on Sepay webhook documentation (bank transfer monitoring)
// ----------------------------------------------------------------
export const SepayWebhookPayloadSchema = z.object({
  id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).or(z.string().regex(/^[1-9][0-9]{0,39}$/)),
  accountNumber: z.string().min(1).max(40).optional(), // Official SePay field
  bankAccountNumber: z.string().min(1).max(40).optional(),      // bank account that received the transfer
  bankAccountName: z.string().optional(),
  bankSubAccNo: z.string().optional(),
  transferAmount: z.number().int().positive('transferAmount must be greater than 0').max(Number.MAX_SAFE_INTEGER), // Whole VND
  accumulated: z.number().optional(), // Running balance
  content: z.string(),                // Transfer description (contains paymentCode)
  transferType: z.enum(['in', 'out']),
  referenceCode: z.string().optional(),
  description: z.string().optional(),
  transactionDate: z.string().optional(),  // ISO string or custom format
}).superRefine((payload, ctx) => {
  if (!payload.accountNumber && !payload.bankAccountNumber) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['accountNumber'], message: 'Receiving bank account is required' })
  }
  if (payload.accountNumber && payload.bankAccountNumber && payload.accountNumber !== payload.bankAccountNumber) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['accountNumber'], message: 'Receiving bank account fields conflict' })
  }
})

export type SepayWebhookPayload = z.infer<typeof SepayWebhookPayloadSchema>

// ----------------------------------------------------------------
// Manual payment confirmation
// ----------------------------------------------------------------
export const ConfirmManualPaymentSchema = z.object({
  invoiceId: z.string().min(1),
  note: z.string().max(500).optional(),
})

// ----------------------------------------------------------------
// Refund
// ----------------------------------------------------------------
export const RefundSchema = z.object({
  paymentId: z.string().min(1),
  reason: z.string().min(1).max(500),
})
