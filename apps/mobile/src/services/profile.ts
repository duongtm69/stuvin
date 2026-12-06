import { z } from 'zod'
import type { AccountDeletionReceipt, NativeProfileSummary } from '@stuvin/api-client'
import { mobileApiClient } from './api'

const receiptSchema = z.object({
  id: z.string().min(1), requestType: z.literal('DELETE'),
  status: z.enum(['REQUESTED', 'IDENTITY_VERIFICATION', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED']),
  createdAt: z.string().datetime(), updatedAt: z.string().datetime(), completedAt: z.string().datetime().nullable(),
})
const profileSchema = z.object({
  user: z.object({ id: z.string().min(1), name: z.string(), email: z.string(), image: z.string().nullable() }),
  studio: z.object({ id: z.string().min(1), name: z.string(), slug: z.string() }).nullable(),
  statistics: z.object({ visitsCount: z.number().int().nonnegative(), availableCredits: z.number().int().nonnegative(), unlimitedCredits: z.boolean(), loyaltyPoints: z.number().int().nullable() }).nullable(),
  contact: z.object({ email: z.string().nullable(), phone: z.string().nullable() }).nullable(),
  deletionRequest: receiptSchema.nullable(),
})

export async function loadCustomerProfile(signal?: AbortSignal): Promise<NativeProfileSummary> {
  const result = await mobileApiClient.mobile.profileSummary(signal ? { signal } : undefined)
  return z.object({ success: z.literal(true), data: profileSchema }).parse(result).data
}

export async function requestCustomerAccountDeletion(password: string): Promise<AccountDeletionReceipt> {
  const result = await mobileApiClient.mobile.requestAccountDeletion(password)
  return z.object({ success: z.literal(true), data: receiptSchema }).parse(result).data
}

export const deletionStatusLabels: Record<AccountDeletionReceipt['status'], string> = {
  REQUESTED: 'Đã tiếp nhận', IDENTITY_VERIFICATION: 'Đang xác minh danh tính', APPROVED: 'Đã phê duyệt',
  PROCESSING: 'Đang xử lý', COMPLETED: 'Đã hoàn tất', REJECTED: 'Bị từ chối', FAILED: 'Xử lý thất bại',
}

export function hasActiveDeletionRequest(receipt: AccountDeletionReceipt | null | undefined): boolean {
  return Boolean(receipt && ['REQUESTED', 'IDENTITY_VERIFICATION', 'APPROVED', 'PROCESSING'].includes(receipt.status))
}
