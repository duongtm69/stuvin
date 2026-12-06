import { z } from 'zod'

export const searchQuerySchema = z.object({
  q: z.string().min(1).max(100),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  types: z
    .string()
    .optional()
    .transform((val) =>
      val
        ? (val.split(',').map((t) => t.trim()) as Array<
            'customer' | 'teacher' | 'class' | 'lead' | 'invoice'
          >)
        : undefined
    ),
})

export type SearchQueryInput = z.infer<typeof searchQuerySchema>
