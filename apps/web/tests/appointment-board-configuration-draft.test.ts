import { describe, expect, it } from 'vitest'
import { configurationDraft, validateConfigurationDraft } from '../lib/appointment-board-configuration-draft'

const base = () => configurationDraft('board_a', 2, 1, { timezone: 'Asia/Ho_Chi_Minh', isPublic: true,
  instructors: [{ id: 'teacher_a', windows: [{ day: 7, startMinute: 1380, endMinute: 1440 }] }], locations: [], services: [] })
describe('Board availability form boundaries', () => {
  it('round trips midnight as 24:00 without changing the weekday or version', () => {
    const draft = base()
    expect(draft.instructors[0]!.windows[0]).toMatchObject({ day: 7, start: '23:00', end: '24:00' })
    expect(validateConfigurationDraft(draft, false)).toEqual({ errors: [], value: { timezone: 'Asia/Ho_Chi_Minh', isPublic: true,
      instructors: [{ id: 'teacher_a', windows: [{ day: 7, startMinute: 1380, endMinute: 1440 }] }], locations: [], services: [] } })
    expect(draft).toMatchObject({ boardVersion: 2, version: 1 })
  })
  it('keeps partially typed input and points validation at the exact control', () => {
    const draft = base(); draft.instructors[0]!.windows[0]!.start = '2:'
    const before = structuredClone(draft), result = validateConfigurationDraft(draft, true)
    expect(result.value).toBeNull(); expect(result.errors).toEqual([{ field: 'board-config-instructors-teacher_a-saved-0-start', message: 'Start must be between 00:00 and 23:59.' }])
    expect(draft).toEqual(before)
  })
  it('requires splitting overnight windows and rejects 24:00 as a start time', () => {
    const draft = base(); draft.instructors[0]!.windows[0]!.end = '01:00'
    expect(validateConfigurationDraft(draft, true).errors[0]?.message).toContain('Split overnight')
    draft.instructors[0]!.windows[0]!.start = '24:00'
    expect(validateConfigurationDraft(draft, true).errors[0]?.field).toContain('-start')
  })
  it('merges adjacent saved windows while preserving the editable draft', () => {
    const draft = base(); draft.instructors[0]!.windows.push({ key: 'new', day: 7, start: '22:00', end: '23:00' })
    const before = structuredClone(draft)
    expect(validateConfigurationDraft(draft, true).value?.instructors[0]?.windows).toEqual([{ day: 7, startMinute: 1320, endMinute: 1440 }])
    expect(draft).toEqual(before)
  })
  it('keeps unconfigured hours empty and rejects an invalid timezone', () => {
    const draft = configurationDraft('board_a', 1, 0, { timezone: 'Asia/Ho_Chi_Minh', isPublic: false, instructors: [], locations: [], services: [] })
    expect(validateConfigurationDraft(draft, false).value?.instructors).toEqual([])
    draft.timezone = 'Mars/Studio'
    expect(validateConfigurationDraft(draft, false)).toMatchObject({ value: null, errors: [{ field: 'board-config-timezone' }] })
  })
})
