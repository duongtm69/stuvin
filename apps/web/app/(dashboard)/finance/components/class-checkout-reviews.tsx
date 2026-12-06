'use client'

import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { z } from 'zod'
import { useStudioIdentity } from '@/components/studio-permissions'
import { studioScopeHeaders, type StudioScope } from '@/lib/studio-scope-contract'
import { classReviewListResponse, classReviewDetailResponse, classReviewDecisionResponse, classReviewCommandResponse, classReviewReason, formatClassReviewAmount, type ClassReviewDetail } from '@/lib/class-checkout-review-contract'
import { Button } from '@/components/ui/button'
import styles from './class-checkout-reviews.module.css'

class ReviewRequestError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}
async function loadReview<T>(scope: StudioScope, path: string, schema: z.ZodType<T>, options: { signal?: AbortSignal; body?: unknown } = {}) {
  const controller = new AbortController(), abort = () => controller.abort()
  if (options.signal?.aborted) controller.abort(); else options.signal?.addEventListener('abort', abort, { once: true })
  const deadline = setTimeout(abort, 10000)
  try {
    const response = await fetch(`/api/finance/class-checkout-reviews${path}`, { method: options.body === undefined ? 'GET' : 'POST', signal: controller.signal, cache: 'no-store', headers: { ...studioScopeHeaders(scope), ...(options.body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) })
    const raw: unknown = await response.json().catch(() => null)
    if (!response.ok) { const code = raw && typeof raw === 'object' && 'code' in raw && typeof raw.code === 'string' ? raw.code : 'REQUEST_FAILED'; throw new ReviewRequestError(response.status, code) }
    const parsed = schema.safeParse(raw)
    if (!parsed.success || !raw || typeof raw !== 'object' || !('organizationId' in raw) || !('viewerUserId' in raw) || raw.organizationId !== scope.organizationId || raw.viewerUserId !== scope.viewerUserId) throw new ReviewRequestError(0, 'UNVERIFIED_RESPONSE')
    return parsed.data
  } finally { clearTimeout(deadline); options.signal?.removeEventListener('abort', abort) }
}
const rootKey = (scope: StudioScope) => ['class-checkout-reviews', scope.organizationId, scope.viewerUserId] as const

export function ClassCheckoutReviews() {
  const scope = useStudioIdentity(), locale = useLocale()
  if (!scope) return <p role="status">{locale === 'en' ? 'Reload to identify your studio and account.' : 'Tải lại để xác định studio và tài khoản.'}</p>
  return <ReviewQueue key={JSON.stringify([scope.organizationId, scope.viewerUserId])} scope={scope} />
}
function ReviewQueue({ scope }: { scope: StudioScope }) {
  const isEn = useLocale() === 'en', router = useRouter(), pathname = usePathname(), search = useSearchParams()
  const [status, setStatus] = useState<'OPEN' | 'RESOLVED' | 'ALL'>('OPEN'), [cursors, setCursors] = useState<string[]>([])
  const cursor = cursors.at(-1), selected = search.get('reviewCaseId')
  const query = useQuery({ queryKey: [...rootKey(scope), 'queue', status, cursor ?? ''], queryFn: ({ signal }) => loadReview(scope, `?status=${status}&limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, classReviewListResponse, { signal }), staleTime: 0, refetchOnWindowFocus: true })
  const choose = (id: string) => { const params = new URLSearchParams(search.toString()); params.set('tab', 'reviews'); params.set('reviewCaseId', id); router.replace(`${pathname}?${params}`, { scroll: false }) }
  return <section aria-labelledby="class-review-title" className={styles.section}>
    <div className={styles.toolbar}>
      <div><h2 id="class-review-title">{isEn ? 'Class booking reviews' : 'Đối soát đặt lớp'}</h2><p>{isEn ? 'Review payment evidence and booking separately. Retrying never charges the customer.' : 'Đối chiếu khoản thu và chỗ học riêng biệt. Thử lại không thu thêm tiền của khách.'}</p></div>
      <label>{isEn ? 'Case status' : 'Trạng thái vụ việc'} <select value={status} onChange={event => { setStatus(event.target.value as typeof status); setCursors([]) }}><option value="OPEN">{isEn ? 'Needs review' : 'Cần xử lý'}</option><option value="RESOLVED">{isEn ? 'Resolved' : 'Đã xử lý'}</option><option value="ALL">{isEn ? 'All' : 'Tất cả'}</option></select></label>
      <Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" variant="secondary" onClick={() => void query.refetch()} disabled={query.isFetching}>{isEn ? 'Refresh queue' : 'Cập nhật hàng đợi'}</Button>
    </div>
    <div className={selected ? styles.layout : styles.single}>
      <div className={styles.panel}>
        {query.isPending ? <p role="status">{isEn ? 'Loading reviews…' : 'Đang tải hồ sơ…'}</p> : query.isError ? <p role="alert">{isEn ? 'Reviews could not be loaded. Refresh the queue.' : 'Không tải được hồ sơ. Vui lòng cập nhật hàng đợi.'}</p> : <>
          {query.data.data.items.length === 0 ? <p>{isEn ? 'No reviews match this filter.' : 'Không có hồ sơ phù hợp với bộ lọc.'}</p> : <ul className={styles.list}>{query.data.data.items.map(item => <li key={item.id}><button type="button" className={styles.caseButton} aria-current={item.id === selected ? 'true' : undefined} onClick={() => choose(item.id)}>
            <span className={styles.row}><strong>{item.paymentCode}</strong><span>{item.status === 'OPEN' ? (isEn ? 'Needs review' : 'Cần xử lý') : (isEn ? 'Resolved' : 'Đã xử lý')}</span></span>
            <span>{item.customerName ?? (isEn ? 'Learner unavailable' : 'Chưa có thông tin người học')}</span><span>{item.className ?? '—'}</span>
            <strong>{formatClassReviewAmount(item.amountExact, item.currency, isEn ? 'en' : 'vi')}</strong><span>{classReviewReason(item.reason, isEn)}</span>
          </button></li>)}</ul>}
          <div className={styles.actions}><Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" variant="secondary" disabled={!cursors.length || query.isFetching} onClick={() => setCursors(current => current.slice(0, -1))}>{isEn ? 'Previous' : 'Trang trước'}</Button><Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" variant="secondary" disabled={!query.data.data.nextCursor || query.isFetching} onClick={() => { const next = query.data.data.nextCursor; if (next) setCursors(current => [...current, next]) }}>{isEn ? 'Next' : 'Trang sau'}</Button></div>
        </>}
      </div>
      {selected && <ReviewDetail key={selected} scope={scope} caseId={selected} />}
    </div>
  </section>
}

function ReviewDetail({ scope, caseId }: { scope: StudioScope; caseId: string }) {
  const isEn = useLocale() === 'en'
  const [historyCursors, setHistoryCursors] = useState<number[]>([]), before = historyCursors.at(-1)
  const query = useQuery({ queryKey: [...rootKey(scope), 'detail', caseId, before ?? ''], queryFn: ({ signal }) => loadReview(scope, `/${encodeURIComponent(caseId)}${before ? `?beforeVersion=${before}` : ''}`, classReviewDetailResponse, { signal }), staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 15000, refetchIntervalInBackground: false, placeholderData: previous => previous })
  if (query.isPending) return <div className={styles.panel} role="status">{isEn ? 'Loading review details…' : 'Đang tải chi tiết hồ sơ…'}</div>
  if (!query.data || query.data.data.review.id !== caseId) return <div className={styles.panel}><p role="alert">{isEn ? 'Review details could not be verified.' : 'Chưa xác minh được chi tiết hồ sơ.'}</p><Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" onClick={() => void query.refetch()}>{isEn ? 'Check again' : 'Kiểm tra lại'}</Button></div>
  const data = query.data.data, unit = data.invoice.currency, money = (amount: string, currency = unit) => formatClassReviewAmount(amount, currency, isEn ? 'en' : 'vi')
  const bookingLabel = data.fulfillment?.status === 'CONFIRMED' ? (isEn ? 'Booking confirmed' : 'Chỗ học đã được xác nhận') : data.fulfillment?.status === 'CANCELLED' ? (isEn ? 'Booking is no longer active' : 'Chỗ học không còn hiệu lực') : (isEn ? 'Booking needs review' : 'Chỗ học cần đối soát')
  return <article className={styles.panel} aria-labelledby="class-review-detail-title">
    {query.isError && <p role="alert">{isEn ? 'Details could not be refreshed. The last verified evidence is shown; submitting a decision is paused.' : 'Chưa cập nhật được hồ sơ. Đang hiển thị bằng chứng đã xác minh gần nhất; tạm dừng gửi quyết định.'}</p>}
    <div className={styles.row}><h3 id="class-review-detail-title">{data.invoice.paymentCode}</h3><Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" variant="secondary" onClick={() => void query.refetch()} disabled={query.isFetching}>{isEn ? 'Refresh details' : 'Cập nhật chi tiết'}</Button></div>
    <dl className={styles.facts}><dt>{isEn ? 'Case' : 'Vụ việc'}</dt><dd>{data.review.status === 'OPEN' ? (isEn ? 'Needs review' : 'Cần xử lý') : (isEn ? 'Resolved' : 'Đã xử lý')} · {isEn ? 'Version' : 'Phiên bản'} {data.review.version}</dd><dt>{isEn ? 'Learner' : 'Người học'}</dt><dd>{data.customer?.fullName ?? '—'}</dd><dt>{isEn ? 'Class' : 'Lớp học'}</dt><dd>{data.className ?? '—'}</dd><dt>{isEn ? 'Invoice' : 'Hóa đơn'}</dt><dd>{money(data.invoice.amountExact)} · {data.invoice.status}</dd><dt>{isEn ? 'Booking now' : 'Chỗ học hiện tại'}</dt><dd>{bookingLabel}</dd><dt>{isEn ? 'Last review reason' : 'Lý do đối soát gần nhất'}</dt><dd>{classReviewReason(data.review.reason, isEn)}</dd></dl>
    <h4>{isEn ? 'Recorded payments' : 'Khoản thu đã ghi nhận'}</h4>{data.payments.length ? <ul className={styles.evidence}>{data.payments.map(payment => <li key={payment.id}><strong>{money(payment.amountExact)}</strong><span>{payment.provider} · {payment.status}</span><span>{payment.externalTransactionId}</span></li>)}</ul> : <p>{isEn ? 'No payment is recorded.' : 'Chưa có khoản thu được ghi nhận.'}</p>}
    <h4>{isEn ? 'Bank receipts' : 'Chứng từ ngân hàng'}</h4>{data.receipts.length ? <ul className={styles.evidence}>{data.receipts.map(receipt => <li key={receipt.id}><strong>{money(receipt.amountExact, receipt.currency)}</strong><span>{receipt.outcome} · {receipt.externalTransactionId}</span></li>)}</ul> : <p>{isEn ? 'No bank receipt is recorded.' : 'Chưa có chứng từ ngân hàng.'}</p>}
    {data.refunds.length > 0 && <><h4>{isEn ? 'Refund requests' : 'Yêu cầu hoàn tiền'}</h4><ul className={styles.evidence}>{data.refunds.map(refund => <li key={refund.id}><strong>{money(refund.amountExact, refund.currency)}</strong><span>{refund.status}</span></li>)}</ul></>}
    <ReviewDecision scope={scope} caseId={caseId} data={data} loading={query.isFetching || query.isError || query.isPlaceholderData} onRecorded={() => setHistoryCursors([])} />
    <h4>{isEn ? 'Decision history' : 'Lịch sử xử lý'}</h4>{data.history.items.length ? <ol className={styles.evidence}>{data.history.items.map(command => <li key={command.id}><strong>{command.actorName} · {isEn ? 'Version' : 'Phiên bản'} {command.resultVersion}</strong><time dateTime={command.createdAt}>{new Date(command.createdAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}</time><span>{command.outcome === 'COMPLETED' ? (isEn ? 'Booking decision completed' : 'Đã hoàn tất quyết định đặt lớp') : classReviewReason(command.reason ?? '', isEn)}</span><p className={styles.note}>{command.note}</p></li>)}</ol> : <p>{isEn ? 'No staff decision has been recorded.' : 'Chưa có quyết định xử lý của nhân viên.'}</p>}
    <div className={styles.actions}><Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" variant="secondary" disabled={!historyCursors.length || query.isFetching} onClick={() => setHistoryCursors(current => current.slice(0, -1))}>{isEn ? 'Newer decisions' : 'Quyết định mới hơn'}</Button><Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" variant="secondary" disabled={!data.history.nextBeforeVersion || query.isFetching} onClick={() => { const next = data.history.nextBeforeVersion; if (next) setHistoryCursors(current => [...current, next]) }}>{isEn ? 'Older decisions' : 'Quyết định cũ hơn'}</Button></div>
  </article>
}

type Draft = { version: number; commandKey: string; note: string; uncertain: boolean }
function ReviewDecision({ scope, caseId, data, loading, onRecorded }: { scope: StudioScope; caseId: string; data: ClassReviewDetail; loading: boolean; onRecorded: () => void }) {
  const isEn = useLocale() === 'en', client = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  const stale = draft !== null && draft.version !== data.review.version
  const refresh = () => client.invalidateQueries({ queryKey: rootKey(scope) })
  const accept = async (outcome: string, reason: string | null) => { setDraft(null); onRecorded(); setMessage(outcome === 'COMPLETED' ? (isEn ? 'The decision was recorded. Review the current booking status above.' : 'Đã ghi nhận quyết định. Xem trạng thái chỗ học hiện tại ở trên.') : classReviewReason(reason ?? '', isEn)); await refresh() }
  async function submit(event?: FormEvent) {
    event?.preventDefault(); if (!draft || busy || loading || !data.actions.canRetry || stale) return
    const sent = { ...draft, note: draft.note.normalize('NFC').trim() }
    if (sent.note.length < 5 || sent.note.length > 2000) { setMessage(isEn ? 'Enter between 5 and 2000 characters describing your review.' : 'Nhập từ 5 đến 2000 ký tự mô tả nội dung đã đối chiếu.'); return }
    setDraft(sent); setBusy(true); setMessage('')
    try {
      const response = await loadReview(scope, `/${encodeURIComponent(caseId)}/retry`, classReviewDecisionResponse, { body: { commandKey: sent.commandKey, expectedVersion: sent.version, note: sent.note } })
      if (response.data.caseId !== caseId || response.data.version !== sent.version + 1) throw new ReviewRequestError(0, 'UNVERIFIED_RESULT')
      await accept(response.data.outcome, response.data.reason)
    } catch (error) {
      const definite = !sent.uncertain && error instanceof ReviewRequestError && [400, 401, 403, 404, 409].includes(error.status)
      setDraft({ ...sent, uncertain: !definite })
      setMessage(definite ? (isEn ? 'The request was rejected. Refresh and review the latest case before another decision.' : 'Yêu cầu bị từ chối. Cập nhật và đối chiếu hồ sơ mới nhất trước khi quyết định lại.') : (isEn ? 'The response is uncertain. Check the recorded result before creating another decision.' : 'Chưa xác định kết quả lần gửi. Kiểm tra kết quả đã ghi nhận trước khi tạo quyết định mới.'))
      await refresh()
    } finally { setBusy(false) }
  }
  async function checkResult() {
    if (!draft || busy) return
    setBusy(true); setMessage('')
    try {
      const response = await loadReview(scope, `/${encodeURIComponent(caseId)}/commands/${encodeURIComponent(draft.commandKey)}`, classReviewCommandResponse)
      const found = response.data
      if (found.caseId !== caseId || found.actorUserId !== scope.viewerUserId || found.commandKey !== draft.commandKey || found.expectedVersion !== draft.version || found.version !== draft.version + 1 || found.note !== draft.note.normalize('NFC').trim()) throw new ReviewRequestError(0, 'UNVERIFIED_RESULT')
      await accept(found.outcome, found.reason)
    } catch { setMessage(isEn ? 'No verified result is available yet. The original request may still be processing.' : 'Chưa có kết quả được xác minh. Yêu cầu ban đầu có thể vẫn đang xử lý.'); await refresh() }
    finally { setBusy(false) }
  }
  return <section className={styles.decision} aria-labelledby="review-decision-title">
    <h4 id="review-decision-title">{isEn ? 'Review and retry booking' : 'Đối chiếu và thử lại đặt lớp'}</h4>
    <p>{isEn ? 'The server rechecks payment, refund and class capacity. This action does not collect another payment.' : 'Hệ thống kiểm tra lại khoản thu, yêu cầu hoàn tiền và sức chứa của lớp. Thao tác này không thu thêm tiền.'}</p>
    {message && <p role="status" aria-live="polite">{message}</p>}
    {draft?.uncertain ? <><p role="alert">{isEn ? 'Keep this decision until its result is verified.' : 'Giữ nguyên yêu cầu này cho đến khi xác minh được kết quả.'}</p><div className={styles.actions}><Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" onClick={() => void checkResult()} disabled={busy}>{isEn ? 'Check recorded result' : 'Kiểm tra kết quả đã ghi'}</Button>{data.actions.canRetry && !stale && <Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" variant="secondary" onClick={() => void submit()} disabled={busy || loading}>{isEn ? 'Retry the same request' : 'Gửi lại cùng yêu cầu'}</Button>}</div></> : data.actions.canRetry ? <form onSubmit={event => void submit(event)}>
      {stale && <p role="alert">{isEn ? 'The case changed while you were writing. Review its new state and start a new decision.' : 'Hồ sơ đã thay đổi trong lúc nhập. Đối chiếu trạng thái mới rồi tạo quyết định mới.'}</p>}
      <label htmlFor="review-decision-note">{isEn ? 'What did you verify?' : 'Bạn đã đối chiếu những thông tin nào?'}</label><textarea id="review-decision-note" value={draft?.note ?? ''} minLength={5} maxLength={2000} required disabled={busy || stale} onChange={event => { const note = event.target.value; setMessage(''); setDraft(current => ({ version: current?.version ?? data.review.version, commandKey: crypto.randomUUID(), note, uncertain: false })) }} />
      <div className={styles.actions}><Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="submit" disabled={busy || loading || stale || !draft || draft.note.normalize('NFC').trim().length < 5}>{busy ? (isEn ? 'Checking…' : 'Đang kiểm tra…') : (isEn ? 'Check and retry booking' : 'Kiểm tra và thử lại đặt lớp')}</Button>{stale && <Button style={{ whiteSpace: 'normal', maxWidth: '100%' }} type="button" variant="secondary" onClick={() => { setDraft(null); setMessage('') }}>{isEn ? 'Start with the new case version' : 'Tạo quyết định theo phiên bản mới'}</Button>}</div>
    </form> : <p>{data.review.status === 'RESOLVED' ? (isEn ? 'This case has a recorded resolution. Its current booking status is shown above.' : 'Vụ việc đã có kết quả xử lý. Trạng thái chỗ học hiện tại được hiển thị ở trên.') : (isEn ? 'Your account can view this case but cannot submit a decision.' : 'Tài khoản có thể xem hồ sơ nhưng không có quyền gửi quyết định.')}</p>}
  </section>
}
