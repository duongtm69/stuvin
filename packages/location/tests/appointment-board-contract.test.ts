import { describe, expect, it } from 'vitest'
import { parseAppointmentBoardCommand, readAppointmentBoard, readAppointmentBoardDisposition } from '../src/appointment-board.contract.ts'

// Declared protocol fixtures only. Runtime authorization and persistence have separate real-DB gates.
const key = '3e55247b-bdb1-4a33-8bf0-38d4813f28ab'
const create = () => ({ commandKey: key, intent: { operation: 'CREATE', id: 'board_test', expectedVersion: 0,
  value: { name: ' STUVIN board ', slotInterval: 30, color: '#abc123', serviceIds: ['service_b', 'service_a'] } } })
const view = () => ({ id: 'board_test', name: 'STUVIN board', slotInterval: 30, color: '#ABC123', serviceIds: ['service_a', 'service_b'], version: 1, deletedAt: null })

describe('Appointment board command boundary', () => {
  it('normalizes names, color and service order without changing the logical command key', () => {
    const input = create(), normalized = parseAppointmentBoardCommand(input)
    expect(normalized).toEqual({ commandKey: key, intent: { operation: 'CREATE', id: 'board_test', expectedVersion: 0,
      value: { name: 'STUVIN board', slotInterval: 30, color: '#ABC123', serviceIds: ['service_a', 'service_b'] } } })
    expect(parseAppointmentBoardCommand(normalized)).toEqual(normalized)
    expect(input.intent.value.serviceIds).toEqual(['service_b', 'service_a'])
  })
  it.each([
    (input: ReturnType<typeof create>) => ({ ...input, commandKey: 'reused-arbitrary-string' }),
    (input: ReturnType<typeof create>) => ({ ...input, unknown: true }),
    (input: ReturnType<typeof create>) => ({ ...input, intent: { ...input.intent, expectedVersion: 1 } }),
    (input: ReturnType<typeof create>) => ({ ...input, intent: { ...input.intent, operation: 'UPDATE' } }),
    (input: ReturnType<typeof create>) => ({ ...input, intent: { ...input.intent, id: 'board\nother' } }),
    (input: ReturnType<typeof create>) => ({ ...input, intent: { ...input.intent, value: { ...input.intent.value, name: '   ' } } }),
    (input: ReturnType<typeof create>) => ({ ...input, intent: { ...input.intent, value: { ...input.intent.value, name: 'STUVIN\u0000board' } } }),
    (input: ReturnType<typeof create>) => ({ ...input, intent: { ...input.intent, value: { ...input.intent.value, color: 'red;url(https://example.invalid)' } } }),
    (input: ReturnType<typeof create>) => ({ ...input, intent: { ...input.intent, value: { ...input.intent.value, slotInterval: 30.5 } } }),
    (input: ReturnType<typeof create>) => ({ ...input, intent: { ...input.intent, value: { ...input.intent.value, serviceIds: ['service_a', 'service_a'] } } }),
    (input: ReturnType<typeof create>) => ({ ...input, intent: { ...input.intent, value: { ...input.intent.value, serviceIds: [123] } } }),
  ])('rejects malformed or ambiguous command %#', mutate => {
    expect(() => parseAppointmentBoardCommand(mutate(create()))).toThrow('Thông tin bảng lịch chưa hợp lệ.')
  })
  it('requires an exact version and no invented fields for removal', () => {
    const raw = { commandKey: key, intent: { operation: 'DELETE', id: 'board_test', expectedVersion: 3 } }
    expect(parseAppointmentBoardCommand(raw)).toEqual(raw)
    expect(() => parseAppointmentBoardCommand({ ...raw, intent: { ...raw.intent, value: undefined } })).toThrow()
    expect(() => parseAppointmentBoardCommand({ ...raw, intent: { ...raw.intent, expectedVersion: 0 } })).toThrow()
    expect(() => parseAppointmentBoardCommand({ ...raw, intent: { ...raw.intent, expectedVersion: 2147483647 } })).toThrow()
  })
  it('uses Unicode characters consistently and rejects visually blank or malformed names', () => {
    const command = create(), name = '💪'.repeat(60)
    expect(parseAppointmentBoardCommand({...command,intent:{...command.intent,value:{...command.intent.value,name}}}).intent).toMatchObject({value:{name}})
    expect(readAppointmentBoard({...view(),name}).name).toBe(name)
    for (const name of ['\u00a0','\uD800','x'.repeat(101)])
      expect(()=>parseAppointmentBoardCommand({...command,intent:{...command.intent,value:{...command.intent.value,name}}})).toThrow()
    expect(()=>readAppointmentBoard({...view(),name:'\u00a0STUVIN board\u00a0'})).toThrow()
  })
  it('does not turn malformed, missing or deleted server rows into a fabricated live board', () => {
    expect(readAppointmentBoard(view())).toEqual(view())
    for (const raw of [null, {}, { ...view(), deletedAt: undefined }, { ...view(), version: 0 }, { ...view(), color: '' }])
      expect(() => readAppointmentBoard(raw)).toThrow()
    expect(readAppointmentBoard({ ...view(), deletedAt: '2026-11-02T12:00:00.000Z' }).deletedAt).not.toBeNull()
  })
  it('requires a receipt to match both the original intent and committed version', () => {
    const command = parseAppointmentBoardCommand(create())
    const receipt = { ...command, state: 'APPLIED', board: view() }
    expect(readAppointmentBoardDisposition(receipt)).toEqual(receipt)
    for (const board of [{ ...view(), name: 'Other board' }, { ...view(), version: 2 }, { ...view(), id: 'other' }, { ...view(), serviceIds: [] }])
      expect(() => readAppointmentBoardDisposition({ ...receipt, board })).toThrow()
    expect(readAppointmentBoardDisposition({ ...command, state: 'CLOSED' })).toEqual({ ...command, state: 'CLOSED' })
    expect(readAppointmentBoardDisposition({ commandKey: key, state: 'UNKNOWN' })).toEqual({ commandKey: key, state: 'UNKNOWN' })
    expect(() => readAppointmentBoardDisposition({ ...command, state: 'CLOSED', board: view() })).toThrow()
  })
})
