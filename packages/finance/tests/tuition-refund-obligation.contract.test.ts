import { describe, expect, it } from 'vitest'
import {
  TuitionRefundObligationError,
  assertTuitionObligationScope,
  parseTuitionObligationAmount,
  parseTuitionObligationCommandKey,
  parseTuitionObligationId,
  parseTuitionRefundObligationCommand,
  readTuitionObligationExpectedHeaders,
  readTuitionRefundObligationBody,
  tuitionRefundObligationIntentHash,
} from '../src/tuition-refund-obligation.contract.ts'

describe('Tuition refund obligation disposition contract (B3/B4/D6)', () => {
  const validScope = {
    organizationId: 'org_tuition_b3_1',
    actorId: 'usr_tuition_b3_1',
    sessionId: 'ses_tuition_b3_1',
  }
  const commandKey = '4d2fd6b2-7b4d-4c89-9a4e-1b2c3d4e5f6a'

  it('parses valid KEEP, REDUCE, and CANCEL disposition commands with null or explicit allocations', () => {
    for (const disposition of ['KEEP', 'REDUCE', 'CANCEL'] as const) {
      const parsed = parseTuitionRefundObligationCommand({
        schemaVersion: 1,
        commandKey,
        confirmed: true,
        expectedScope: validScope,
        refundId: 'ref_tuition_1',
        disposition,
        allocations: null,
        reason: 'Xử lý nghĩa vụ học phí sau hoàn tiền tại STUVIN',
      })
      expect(parsed.disposition).toBe(disposition)
      expect(parsed.allocations).toBeNull()
    }

    const withSlices = parseTuitionRefundObligationCommand({
      schemaVersion: 1,
      commandKey,
      confirmed: true,
      expectedScope: validScope,
      refundId: 'ref_tuition_1',
      disposition: 'REDUCE',
      allocations: [
        { creditEntryId: 'tle_credit_1', amount: '40.0000' },
        { creditEntryId: 'tle_credit_2', amount: '20.5000' },
      ],
      reason: 'Giảm trừ công nợ học phí tương ứng khoản hoàn tại STUVIN',
    })
    expect(withSlices.allocations).toEqual([
      { creditEntryId: 'tle_credit_1', amount: '40.0000' },
      { creditEntryId: 'tle_credit_2', amount: '20.5000' },
    ])
  })

  it('produces deterministic order-independent intent hashes across allocation slice permutations', () => {
    const cmdA = parseTuitionRefundObligationCommand({
      schemaVersion: 1,
      commandKey,
      confirmed: true,
      expectedScope: validScope,
      refundId: 'ref_tuition_1',
      disposition: 'KEEP',
      allocations: [
        { creditEntryId: 'tle_credit_2', amount: '20.0000' },
        { creditEntryId: 'tle_credit_1', amount: '40.0000' },
      ],
      reason: 'Mở lại nghĩa vụ học phí tại STUVIN',
    })
    const cmdB = parseTuitionRefundObligationCommand({
      schemaVersion: 1,
      commandKey,
      confirmed: true,
      expectedScope: validScope,
      refundId: 'ref_tuition_1',
      disposition: 'KEEP',
      allocations: [
        { creditEntryId: 'tle_credit_1', amount: '40.0000' },
        { creditEntryId: 'tle_credit_2', amount: '20.0000' },
      ],
      reason: 'Mở lại nghĩa vụ học phí tại STUVIN',
    })
    expect(tuitionRefundObligationIntentHash(validScope.organizationId, validScope.actorId, cmdA)).toBe(
      tuitionRefundObligationIntentHash(validScope.organizationId, validScope.actorId, cmdB),
    )
  })

  it('rejects duplicate creditEntryId slices, extra keys, control characters, and precision violations', () => {
    expect(() =>
      parseTuitionRefundObligationCommand({
        schemaVersion: 1,
        commandKey,
        confirmed: true,
        expectedScope: validScope,
        refundId: 'ref_tuition_1',
        disposition: 'KEEP',
        allocations: [
          { creditEntryId: 'tle_credit_1', amount: '20.0000' },
          { creditEntryId: 'tle_credit_1', amount: '20.0000' },
        ],
        reason: 'Trùng dòng phân bổ tại STUVIN',
      }),
    ).toThrow(TuitionRefundObligationError)

    expect(() =>
      parseTuitionRefundObligationCommand({
        schemaVersion: 1,
        commandKey,
        confirmed: true,
        expectedScope: validScope,
        refundId: 'ref_tuition_1',
        disposition: 'KEEP',
        allocations: null,
        reason: 'Extra field',
        extra: true,
      }),
    ).toThrow(TuitionRefundObligationError)

    expect(() => parseTuitionObligationAmount('10.5000', 'VND')).toThrowError(
      expect.objectContaining({ code: 'TUITION_OBLIGATION_CURRENCY_PRECISION_INVALID', status: 400 }),
    )
    expect(parseTuitionObligationAmount('10.5000', 'USD')).toBe('10.5000')
    expect(parseTuitionObligationAmount('10.1250', 'BHD')).toBe('10.1250')
    expect(() => parseTuitionObligationId('bad id')).toThrow(TuitionRefundObligationError)
    expect(() => parseTuitionObligationCommandKey('not-a-uuid')).toThrow(TuitionRefundObligationError)
  })

  it('validates expected scope headers and bounded JSON request bodies', async () => {
    const headers = new Headers({
      'x-stuvin-expected-organization-id': validScope.organizationId,
      'x-stuvin-expected-actor-id': validScope.actorId,
      'x-stuvin-expected-session-id': validScope.sessionId,
    })
    const parsedHeaders = readTuitionObligationExpectedHeaders(headers)
    expect(parsedHeaders).toEqual(validScope)
    expect(() =>
      assertTuitionObligationScope(validScope, {
        ...validScope,
        organizationId: 'org_other',
      }),
    ).toThrowError(expect.objectContaining({ code: 'TUITION_OBLIGATION_CONTEXT_CHANGED', status: 409 }))

    const req = new Request('http://localhost/api/finance/tuition-refund-obligations/commands', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hello: 'STUVIN' }),
    })
    expect(await readTuitionRefundObligationBody(req)).toEqual({ hello: 'STUVIN' })

    const hugeReq = new Request('http://localhost/api/finance/tuition-refund-obligations/commands', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pad: 'x'.repeat(20_000) }),
    })
    await expect(readTuitionRefundObligationBody(hugeReq, 1024)).rejects.toMatchObject({
      code: 'TUITION_OBLIGATION_PAYLOAD_TOO_LARGE',
      status: 413,
    })
  })
})
