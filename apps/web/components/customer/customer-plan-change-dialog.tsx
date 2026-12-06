'use client'

import { useLayoutEffect, useId, useRef, useState } from 'react'
import { useLocale } from 'next-intl'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, createApiClient, type CustomerPlanTerms } from '@stuvin/api-client'

const browserApi = () => createApiClient({ baseUrl: window.location.origin, timeoutMs: 30_000 })
const reasonMessagesVi: Record<string, string> = {
  SUBSCRIPTION_MIGRATION_REQUIRED: 'Thẻ này cần được studio đối soát và chuyển sang hợp đồng hội viên trước khi đổi gói.',
  PROVIDER_PLAN_CHANGE_REQUIRED: 'Gói này thu tiền qua nhà cung cấp thanh toán. Vui lòng liên hệ studio để đổi gói.',
  SUBSCRIPTION_NOT_CHANGEABLE: 'Chỉ có thể lên lịch đổi khi hợp đồng đang hiệu lực, còn kỳ sử dụng và chưa tắt gia hạn.',
  PLAN_CHANGE_CONFLICT: 'Đã có lịch đổi gói. Vui lòng kiểm tra lịch hiện tại hoặc liên hệ studio.',
  CURRENT_PERIOD_UNSETTLED: 'Kỳ hiện tại chưa có thanh toán được xác minh. Vui lòng liên hệ studio để đối soát.',
  EXISTING_RENEWAL_REQUIRES_REVIEW: 'Đang có hóa đơn gia hạn cần xử lý. Vui lòng liên hệ studio trước khi đổi gói.',
  PLAN_CHANGE_RECONCILIATION_REQUIRED: 'Hợp đồng cần được studio đối soát trước khi tiếp tục.',
  RATE_LIMIT_UNAVAILABLE: 'Dịch vụ kiểm soát yêu cầu tạm thời chưa sẵn sàng. Hãy thử lại cùng yêu cầu sau ít giây.',
  PLAN_PRICE_CHANGED: 'Giá đã thay đổi. Hãy tải lại và xác nhận giá mới.',
  PLAN_QUOTE_CHANGED: 'Quyền lợi hoặc ngày hiệu lực đã thay đổi. Hãy tải lại và xác nhận điều kiện mới.',
  IDEMPOTENCY_CONFLICT: 'Yêu cầu này khác với lần xác nhận trước. Hãy tải lại trạng thái trước khi tiếp tục.',
}
const reasonMessagesEn: Record<string, string> = {
  SUBSCRIPTION_MIGRATION_REQUIRED: 'This pass must be reconciled and migrated to a membership contract by the studio before changing plans.',
  PROVIDER_PLAN_CHANGE_REQUIRED: 'This plan is billed through an external payment provider. Please contact the studio to change plans.',
  SUBSCRIPTION_NOT_CHANGEABLE: 'Plan changes can only be scheduled while the membership is active with auto-renewal enabled.',
  PLAN_CHANGE_CONFLICT: 'A plan change is already scheduled. Please review the scheduled change or contact the studio.',
  CURRENT_PERIOD_UNSETTLED: 'The current billing period has not been verified as paid. Please contact the studio to reconcile.',
  EXISTING_RENEWAL_REQUIRES_REVIEW: 'An existing renewal invoice requires review. Please contact the studio before changing plans.',
  PLAN_CHANGE_RECONCILIATION_REQUIRED: 'This contract requires studio reconciliation before continuing.',
  RATE_LIMIT_UNAVAILABLE: 'Request protection is temporarily unavailable. Please retry the same request in a few seconds.',
  PLAN_PRICE_CHANGED: 'The price has changed. Please reload and confirm the updated price.',
  PLAN_QUOTE_CHANGED: 'Plan terms or effective date have changed. Please reload and confirm the updated terms.',
  IDEMPOTENCY_CONFLICT: 'This request differs from your previous confirmation. Please reload status before continuing.',
}
const statusLabelsVi: Record<string, string> = {
  SCHEDULED: 'Đã lên lịch, chưa áp dụng', APPLIED: 'Đã có hiệu lực', CANCELED: 'Đã hủy',
  RECONCILIATION_REQUIRED: 'Cần studio đối soát',
}
const statusLabelsEn: Record<string, string> = {
  SCHEDULED: 'Scheduled (pending effective date)', APPLIED: 'Applied', CANCELED: 'Canceled',
  RECONCILIATION_REQUIRED: 'Studio reconciliation required',
}
const invoiceLabelsVi: Record<string, string> = {
  PENDING: 'Chờ thanh toán', PAID: 'Đã thanh toán', CANCELLED: 'Đã hủy', REFUNDED: 'Đã hoàn tiền',
}
const invoiceLabelsEn: Record<string, string> = {
  PENDING: 'Pending payment', PAID: 'Paid', CANCELLED: 'Cancelled', REFUNDED: 'Refunded',
}
function message(error: unknown, isVi: boolean) {
  const map = isVi ? reasonMessagesVi : reasonMessagesEn
  return error instanceof ApiError ? map[error.rawCode] ?? error.message
    : error instanceof Error ? error.message : (isVi ? 'Không thể kết nối. Vui lòng thử lại.' : 'Unable to connect. Please try again.')
}
function money(amount: string, currency: string) {
  // Preserve the exact decimal returned by the server, including fractional minor units.
  const [whole, fraction] = amount.split('.')
  return `${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${fraction ? `,${fraction}` : ''} ${currency}`
}
function date(value: string, isVi: boolean) {
  return new Date(value).toLocaleString(isVi ? 'vi-VN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })
}
function Terms({ terms, isVi }: { terms: CustomerPlanTerms; isVi: boolean }) {
  const unitMap: Record<string, string> = isVi
    ? { DAY: 'ngày', WEEK: 'tuần', MONTH: 'tháng', YEAR: 'năm' }
    : { DAY: 'day(s)', WEEK: 'week(s)', MONTH: 'month(s)', YEAR: 'year(s)' }
  const unit = unitMap[terms.intervalUnit] ?? terms.intervalUnit
  return <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
    <dt>{isVi ? 'Gói' : 'Plan'}</dt><dd className="font-semibold">{terms.offeringName}</dd>
    <dt>{isVi ? 'Giá mỗi kỳ' : 'Price per period'}</dt><dd>{money(terms.amount, terms.currency)} / {terms.intervalCount} {unit}</dd>
    <dt>{isVi ? 'Quyền lợi' : 'Entitlement'}</dt>
    <dd>
      {terms.entitlementType === 'CREDIT_BASED'
        ? (isVi ? `${terms.creditsPerPeriod} lượt mỗi kỳ` : `${terms.creditsPerPeriod} credits per period`)
        : terms.entitlementType === 'UNLIMITED'
          ? (isVi ? 'Không giới hạn lượt' : 'Unlimited visits')
          : (isVi ? 'Quyền truy cập theo thời hạn' : 'Time-based access')}
    </dd>
    {terms.entitlementType === 'CREDIT_BASED' ? (
      <>
        <dt>{isVi ? 'Lượt còn lại' : 'Unused credits'}</dt>
        <dd>
          {terms.rolloverPolicy === 'ROLLOVER_ALL'
            ? (isVi ? 'Chuyển toàn bộ lượt còn lại sang kỳ mới' : 'Roll over all unused credits to the next period')
            : (isVi ? 'Lượt chưa sử dụng hết hạn khi bắt đầu kỳ mới' : 'Unused credits expire at the start of the new period')}
        </dd>
      </>
    ) : null}
    {terms.effectiveAt ? <><dt>{isVi ? 'Ngày hiệu lực' : 'Effective date'}</dt><dd>{date(terms.effectiveAt, isVi)}</dd></> : null}
  </dl>
}

export function CustomerPlanChangeDialog({ entitlementId, membershipName, onClose }: {
  entitlementId: string; membershipName: string; onClose: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const reasonMessages = isVi ? reasonMessagesVi : reasonMessagesEn
  const statusLabels = isVi ? statusLabelsVi : statusLabelsEn
  const invoiceLabels = isVi ? invoiceLabelsVi : invoiceLabelsEn
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId(), descriptionId = useId()
  const queryClient = useQueryClient()
  const [selection, setSelection] = useState('')
  const [consent, setConsent] = useState(false)
  const [attempt, setAttempt] = useState<{
    key: string; input: Parameters<ReturnType<typeof browserApi>['portal']['changePlan']>[0]
  } | null>(null)
  const inFlight = useRef(false)
  const options = useQuery({
    queryKey: ['customer-plan-change', entitlementId],
    queryFn: ({ signal }) => browserApi().portal.planChangeOptions(entitlementId, { signal }),
    staleTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const mutation = useMutation({
    mutationFn: (request: NonNullable<typeof attempt>) => browserApi().portal.changePlan(request.input, { idempotencyKey: request.key }),
    retry: false,
    onSuccess: async () => {
      await Promise.all([
        options.refetch(),
        queryClient.invalidateQueries({ queryKey: ['customer-memberships'] }),
        queryClient.invalidateQueries({ queryKey: ['customer-payments'] }),
      ])
    },
  })
  useLayoutEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const element = dialog.current
    element?.showModal()
    return () => {
      element?.close()
      if (previouslyFocused?.isConnected) previouslyFocused.focus()
    }
  }, [])

  const data = options.data
  const choices = data?.options.filter(option => option.quoteHash && !(option.offeringId === data.currentOfferingId && option.priceId === data.currentPriceId)) ?? []
  const selected = choices.find(option => option.quoteHash === selection)
  const pending = data?.pending
  const confirmed = mutation.isSuccess || pending?.status === 'SCHEDULED' || pending?.status === 'RECONCILIATION_REQUIRED'
  const uncertain = !!attempt && mutation.isError && (!(mutation.error instanceof ApiError) || mutation.error.status === 0 || mutation.error.status >= 500)
  const buttonClass = 'rounded-xl border border-[var(--border-default)] px-4 py-2 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[var(--bg-surface-muted)]'
  async function confirm() {
    if (inFlight.current || confirmed || options.isError) return
    if (!attempt && (!selected?.quoteHash || !consent || !data?.canSchedule)) return
    const request = attempt ?? { key: crypto.randomUUID(), input: {
      entitlementId, targetOfferingId: selected!.offeringId, targetPriceId: selected!.priceId,
      acknowledgedAmount: selected!.amount, currency: selected!.currency,
      quoteHash: selected!.quoteHash!, effectiveWhen: 'PERIOD_END' as const,
    } }
    inFlight.current = true
    setAttempt(request)
    try { await mutation.mutateAsync(request) } catch { /* Mutation state displays the error and retains the operation for retry. */ }
    finally { inFlight.current = false }
  }
  async function reviewAgain() {
    const refreshed = await options.refetch()
    if (!refreshed.isSuccess) return
    setSelection(''); setConsent(false)
    if (!uncertain || refreshed.data.pending?.status === 'SCHEDULED') { setAttempt(null); mutation.reset() }
  }

  return <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event => { event.preventDefault(); if (!inFlight.current) onClose() }}
    className="m-auto w-[calc(100%_-_2rem)] max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-[var(--text-primary)] shadow-xl backdrop:bg-black/50">
    <div className="flex items-start justify-between gap-4">
      <h2 id={titleId} className="text-lg font-bold">{isVi ? 'Đổi gói hội viên' : 'Change membership plan'}</h2>
      <button type="button" onClick={onClose} disabled={mutation.isPending} className={buttonClass} aria-label={isVi ? 'Đóng đổi gói' : 'Close plan change'}>
        {isVi ? 'Đóng' : 'Close'}
      </button>
    </div>
    <p id={descriptionId} className="my-3 text-sm text-[var(--text-secondary)]">
      {isVi ? 'Gói hiện tại:' : 'Current plan:'} {membershipName}
    </p>
    {options.isPending ? <p role="status">{isVi ? 'Đang đọc giá và lịch đổi gói…' : 'Loading pricing and change schedule…'}</p> : null}
    {options.isError ? <p role="alert" className="my-4 text-red-600">{message(options.error, isVi)}</p> : null}
    {pending ? <section aria-label={isVi ? 'Lịch đổi gói đã lưu' : 'Scheduled plan change'} className="my-4 space-y-3 rounded-xl border border-[var(--border-default)] p-4">
      <h3 className="font-semibold">{isVi ? 'Lịch đổi gói đã lưu' : 'Scheduled plan change'}</h3>
      <p role="status">{statusLabels[pending.status] ?? pending.status}</p>
      {pending.terms ? <Terms terms={pending.terms} isVi={isVi} /> : <p>{isVi ? 'Ngày hiệu lực:' : 'Effective date:'} {date(pending.effectiveAt, isVi)}</p>}
      {pending.invoice ? <div className="space-y-1 border-t border-[var(--border-default)] pt-3 text-sm">
        <p>{isVi ? 'Hóa đơn:' : 'Invoice:'} <span className="break-all font-mono">{pending.invoice.id}</span></p>
        <p>{invoiceLabels[pending.invoice.status] ?? pending.invoice.status} · {money(pending.invoice.amount, pending.invoice.currency)}</p>
        {pending.invoice.paymentCode ? <p>{isVi ? 'Mã thanh toán:' : 'Payment code:'} <span className="font-mono">{pending.invoice.paymentCode}</span></p> : null}
        {pending.invoice.status === 'PENDING' ? <p>{isVi ? 'Liên hệ studio để thanh toán hóa đơn này. Quyền lợi mới chỉ áp dụng sau khi thanh toán được xác minh và đến ngày hiệu lực.' : 'Contact the studio to pay this invoice. New benefits apply only after payment is verified and the effective date is reached.'}</p> : null}
        {pending.status === 'SCHEDULED' && pending.invoice.status === 'PAID' ? <p>{isVi ? 'Hóa đơn đã thanh toán. Hệ thống sẽ áp dụng quyền lợi khi đến ngày hiệu lực.' : 'Invoice paid. Your new plan benefits will apply automatically on the effective date.'}</p> : null}
      </div> : null}
    </section> : null}
    {mutation.isSuccess && pending?.id !== mutation.data.changeId ? <p role="status" className="my-4">{mutation.data.message} {isVi ? 'Mã yêu cầu:' : 'Request ID:'} {mutation.data.changeId}. {isVi ? 'Hóa đơn:' : 'Invoice:'} {mutation.data.invoiceId}.</p> : null}
    {data && !data.canSchedule && !confirmed ? <p className="my-4 text-sm">{reasonMessages[data.reasonCode ?? ''] ?? (isVi ? 'Vui lòng liên hệ studio để kiểm tra hợp đồng.' : 'Please contact the studio to review your contract.')}</p> : null}
    {data?.canSchedule && !confirmed ? <div className="space-y-4">
      {choices.length ? <>
        <label className="block text-sm font-semibold" htmlFor={`${titleId}-plan`}>{isVi ? 'Chọn gói mới' : 'Select new plan'}</label>
        <select id={`${titleId}-plan`} value={selection} disabled={!!attempt || options.isFetching}
          onChange={event => { setSelection(event.target.value); setConsent(false) }}
          className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-sm">
          <option value="">{isVi ? 'Chọn gói và mức giá' : 'Select a plan and price'}</option>
          {choices.map(option => <option key={option.priceId} value={option.quoteHash!}>{option.name} — {money(option.amount, option.currency)}</option>)}
        </select>
        {selected ? <Terms terms={selected} isVi={isVi} /> : null}
        <p className="text-sm text-[var(--text-secondary)]">
          {isVi
            ? 'Đổi vào cuối các kỳ đã thanh toán. Gói hiện tại được giữ đến ngày hiệu lực; thao tác này tạo hóa đơn cho kỳ mới.'
            : 'Takes effect at the end of your paid period. Your current plan stays active until then, and a new invoice is created for the next period.'}
        </p>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={consent} disabled={!selected || !!attempt} onChange={event => setConsent(event.target.checked)} className="mt-1" />
          <span>{isVi ? 'Tôi xác nhận giá, chu kỳ, quyền lợi và ngày hiệu lực hiển thị ở trên.' : 'I confirm the price, billing cycle, benefits, and effective date shown above.'}</span>
        </label>
      </> : <p>{isVi ? 'Studio chưa có gói khác với hợp đồng và giá đầy đủ để đổi.' : 'No other eligible plans with active pricing are available from this studio.'}</p>}
    </div> : null}
    {mutation.isError ? <div role="alert" className="my-4 space-y-2 text-sm text-red-600">
      <p>{message(mutation.error, isVi)}</p>
      {uncertain ? <p>{isVi ? 'Chưa xác định được kết quả. Hãy kiểm tra trạng thái hoặc gửi lại cùng yêu cầu; hệ thống giữ nguyên mã chống lặp.' : 'Result uncertain. Reload status or retry the same request; your idempotency key is preserved.'}</p> : null}
    </div> : null}
    <div className="mt-6 flex flex-wrap justify-end gap-3">
      <button type="button" onClick={() => void reviewAgain()} disabled={mutation.isPending || options.isFetching} className={buttonClass}>
        {isVi ? 'Tải lại trạng thái và giá' : 'Reload status & pricing'}
      </button>
      {!confirmed && (uncertain || data?.canSchedule) ? <button type="button" onClick={() => void confirm()}
        disabled={mutation.isPending || options.isFetching || options.isError || (!uncertain && (!!attempt || !selected || !consent))}
        className={`${buttonClass} bg-[var(--brand-primary)] text-white`}>
        {mutation.isPending
          ? (isVi ? 'Đang gửi yêu cầu…' : 'Submitting request…')
          : uncertain
            ? (isVi ? 'Gửi lại cùng yêu cầu' : 'Retry same request')
            : (isVi ? 'Xác nhận lịch đổi gói' : 'Confirm plan change')}
      </button> : null}
    </div>
  </dialog>
}
