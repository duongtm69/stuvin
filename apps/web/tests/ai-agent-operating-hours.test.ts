import { describe, expect, it } from 'vitest'
import { DEFAULT_AI_AGENT_SETTINGS, isAiAgentOperatingNow } from '../lib/ai-agent-engine'

const configured = {
  ...DEFAULT_AI_AGENT_SETTINGS,
  enabled: true,
  operatingHours: 'OUTSIDE_HOURS' as const,
  businessHours: { start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5] },
}

describe('AI agent configured business hours', () => {
  it('does not auto-reply outside hours when studio has not supplied real hours', () => {
    expect(isAiAgentOperatingNow({ ...configured, businessHours: null }, 'Asia/Ho_Chi_Minh')).toBe(false)
  })

  it('uses the studio timezone and chosen weekdays', () => {
    expect(isAiAgentOperatingNow(configured, 'Asia/Ho_Chi_Minh', new Date('2026-10-19T03:00:00Z'))).toBe(false)
    expect(isAiAgentOperatingNow(configured, 'Asia/Ho_Chi_Minh', new Date('2026-10-19T12:00:00Z'))).toBe(true)
    expect(isAiAgentOperatingNow(configured, 'Asia/Ho_Chi_Minh', new Date('2026-10-18T03:00:00Z'))).toBe(true)
  })

  it('handles opening hours that pass midnight', () => {
    const overnight = { ...configured, businessHours: { start: '20:00', end: '02:00', days: [1] } }
    expect(isAiAgentOperatingNow(overnight, 'Asia/Ho_Chi_Minh', new Date('2026-10-19T16:00:00Z'))).toBe(false)
    expect(isAiAgentOperatingNow(overnight, 'Asia/Ho_Chi_Minh', new Date('2026-10-19T18:00:00Z'))).toBe(false)
    expect(isAiAgentOperatingNow(overnight, 'Asia/Ho_Chi_Minh', new Date('2026-10-19T20:00:00Z'))).toBe(true)
  })
})
