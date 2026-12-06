import { z } from 'zod'

const calendarOrInstant = z.union([z.string().date(), z.string().datetime({ offset: true })])

export const dateRangeSchema = z.object({
  from: calendarOrInstant.optional().transform((val) => val ? new Date(val) : new Date(Date.now() - 30 * 86400_000)),
  to: calendarOrInstant.optional().transform((val) => val ? new Date(val) : new Date()),
}).refine(({ from, to }) => from < to && to.getTime() <= Date.now() && to.getTime() - from.getTime() <= 365 * 86400_000, {
  message: 'Analytics period must be observed, ordered and no longer than 365 days',
})

export const computeSnapshotSchema = z.object({
  date: calendarOrInstant.optional().transform((val) => !val ? new Date() : val.length === 10 ? val : new Date(val)),
})

export type DateRangeInput = z.infer<typeof dateRangeSchema>
export type ComputeSnapshotInput = z.infer<typeof computeSnapshotSchema>
