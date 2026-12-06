import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import { TuitionRefundObligationError } from '@stuvin/finance'
import {
  tuitionObligationErrorResponse,
  tuitionObligationJson,
  tuitionObligationRequest,
} from '../lib/tuition-refund-obligation-api'

describe('Finance B3 tuition refund obligation Web API helpers', () => {
  it('enforces private cache headers and controlled error responses', async () => {
    const okRes = tuitionObligationJson({ data: { state: 'RECORDED' } })
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get('Cache-Control')).toBe('private, no-store')
    expect(okRes.headers.get('Referrer-Policy')).toBe('no-referrer')

    const controlledRes = tuitionObligationErrorResponse(
      new TuitionRefundObligationError('TUITION_OBLIGATION_COMMAND_CONFLICT', 409, 'Mã lệnh đã được dùng tại STUVIN.'),
    )
    expect(controlledRes.status).toBe(409)
    expect(await controlledRes.json()).toEqual({
      code: 'TUITION_OBLIGATION_COMMAND_CONFLICT',
      error: 'Mã lệnh đã được dùng tại STUVIN.',
    })

    const unknownRes = tuitionObligationErrorResponse(new Error('unexpected db failure'))
    expect(unknownRes.status).toBe(503)
    expect(await unknownRes.json()).toEqual({
      code: 'TUITION_OBLIGATION_UNAVAILABLE',
      error: 'Chưa xác nhận được kết quả xử lý nghĩa vụ học phí STUVIN. Vui lòng kiểm tra yêu cầu gốc đã lưu.',
    })
  })

  it('rejects unexpected query strings and cross-origin mutations', () => {
    const queryReq = new NextRequest('http://localhost:4000/api/finance/tuition-refund-obligations/commands?foo=1')
    expect(() => tuitionObligationRequest(queryReq, false)).toThrowError(
      expect.objectContaining({ code: 'TUITION_OBLIGATION_INPUT_INVALID', status: 400 }),
    )

    const crossOriginReq = new NextRequest('http://localhost:4000/api/finance/tuition-refund-obligations/commands', {
      method: 'POST',
      headers: {
        host: 'localhost:4000',
        origin: 'https://evil.example.com',
      },
    })
    expect(() => tuitionObligationRequest(crossOriginReq, true)).toThrowError(
      expect.objectContaining({ code: 'TUITION_OBLIGATION_ORIGIN_REQUIRED', status: 403 }),
    )

    const sameOriginReq = new NextRequest('http://localhost:4000/api/finance/tuition-refund-obligations/commands', {
      method: 'POST',
      headers: {
        host: 'localhost:4000',
        origin: 'http://localhost:4000',
      },
    })
    expect(() => tuitionObligationRequest(sameOriginReq, true)).not.toThrow()
  })
})
