import { describe, it, expect } from 'vitest'
import { z } from 'zod'

const feedbackSchema = z.object({
  subject: z.string().min(1, 'Vui lòng nhập tiêu đề').max(200),
  problemContext: z.string().min(1, 'Vui lòng mô tả vấn đề/bối cảnh').max(5000),
  proposedSolution: z.string().max(5000).optional().nullable(),
  businessValue: z.enum([
    'TIME_SAVINGS',
    'REVENUE_INCREASE',
    'LEGAL_REGULATORY_COMPLIANCE',
    'IMPROVED_END_USER_EXPERIENCE',
    'OTHER',
  ]).optional().nullable(),
  urgency: z.enum([
    'DESIRABLE',
    'IMPORTANT',
    'CRITICAL',
  ]).optional().nullable(),
  pageUrl: z.string().max(1000).optional().nullable(),
  attachments: z.array(z.object({
    name: z.string(),
    url: z.string(),
    size: z.number().optional(),
    type: z.string().optional(),
  })).optional().nullable(),
})

describe('Feedback System (STUVIN Parity)', () => {
  it('validates feedback payload with all fields matching STUVIN modal', () => {
    const validPayload = {
      subject: 'Export filtered reports',
      problemContext: 'Currently unable to export filtered class attendance reports to CSV directly from the classes page.',
      proposedSolution: 'Add an Export CSV button at the top of the filtered attendance list.',
      businessValue: 'TIME_SAVINGS' as const,
      urgency: 'IMPORTANT' as const,
      pageUrl: 'http://pilot-studio.localhost:4000/classes/cls_pilot_yoga_01',
      attachments: [
        {
          name: 'screenshot.png',
          url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          size: 1024,
          type: 'image/png',
        },
      ],
    }

    const result = feedbackSchema.safeParse(validPayload)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.subject).toBe('Export filtered reports')
      expect(result.data.businessValue).toBe('TIME_SAVINGS')
      expect(result.data.urgency).toBe('IMPORTANT')
      expect(result.data.attachments).toHaveLength(1)
    }
  })

  it('rejects feedback without subject or problem context', () => {
    const invalidPayload = {
      subject: '',
      problemContext: '',
      businessValue: null,
      urgency: null,
    }

    const result = feedbackSchema.safeParse(invalidPayload)
    expect(result.success).toBe(false)
  })

  it('supports optional proposed solution and attachments', () => {
    const minimalPayload = {
      subject: 'Dark mode contrast issue',
      problemContext: 'Table header text is hard to read in dark mode on mobile screens.',
      proposedSolution: null,
      businessValue: 'IMPROVED_END_USER_EXPERIENCE' as const,
      urgency: 'DESIRABLE' as const,
      pageUrl: 'http://pilot-studio.localhost:4000/dashboard',
      attachments: [],
    }

    const result = feedbackSchema.safeParse(minimalPayload)
    expect(result.success).toBe(true)
  })
})
