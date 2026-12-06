'use client'

import { useDeferredValue, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, createApiClient, type BankApplicationStatus } from '@stuvin/api-client'
import { bankApplicationInput } from '@stuvin/finance/bank-application-contract'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { authClient } from '@/lib/auth-client'
import { studioScopeHeaders, type StudioScope } from '@/lib/studio-scope-contract'
import { bankApplicationAmountFits, clearBankApplication, restoreBankApplication, retainBankApplication,
  verifyBankApplicationResult, verifyBankApplicationScope, verifyBankApplicationStatus, type BankApplicationIntent } from '@/lib/bank-receipt-application-ui'
import { formatMoney } from '@/lib/money'
import { Button } from '@/components/ui/button'
import styles from './bank-receipt-application.module.css'

const subscribe = () => () => {}, clientReady = () => true, serverReady = () => false
interface Props { receiptId: string | null; onClose: () => void; onSelectInvoice: (id: string) => void }
type Draft = { receiptId: string; invoiceId: string; amount?: string | undefined; note: string; ownerHash: string; confirmedHash: string }
const emptyDraft = (receiptId: string): Draft => ({ receiptId, invoiceId: '', note: '', ownerHash: '', confirmedHash: '' })

export function BankReceiptApplication(props: Props) {
  const scope = useStudioIdentity(), permissions = useStudioPermissions(), { data: session } = authClient.useSession()
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady)
  if (!ready || !scope || session?.user.id !== scope.viewerUserId) return null
  return <ScopedApplication key={`${scope.organizationId}:${scope.viewerUserId}`} {...props} scope={scope}
    canWrite={permissions.some(permission => ['*', 'finance.*', 'finance.write'].includes(permission))} />
}

function ScopedApplication({ scope, canWrite, receiptId, onClose, onSelectInvoice }: Props & { scope: StudioScope; canWrite: boolean }) {
  const locale = useLocale(), en = locale === 'en', queryClient = useQueryClient()
  const [client] = useState(() => createApiClient({ baseUrl: window.location.origin, getHeaders: () => studioScopeHeaders(scope), timeoutMs: 20000 }))
  const [restored] = useState(() => {
    try { return restoreBankApplication(sessionStorage, scope) } catch { return { state: 'BLOCKED' as const } }
  })
  const [pending, setPending] = useState<BankApplicationIntent | null>(() => restored.state === 'READY' ? restored.intent : null)
  const [recoverOpen, setRecoverOpen] = useState(restored.state === 'READY')
  const [search, setSearch] = useState(''), deferredSearch = useDeferredValue(search)
  const [draftState, setDraft] = useState<Draft>(() => emptyDraft(receiptId ?? ''))
  const [cancelReason, setCancelReason] = useState(restored.state === 'READY' ? restored.intent.cancellationReason ?? '' : '')
  const [busy, setBusy] = useState(false), busyRef = useRef(false), mounted = useRef(true)
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [completedInvoice, setCompletedInvoice] = useState<string | null>(null)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const open = receiptId !== null || recoverOpen, activeReceiptId = pending?.receiptId ?? receiptId
  const draft = draftState.receiptId === activeReceiptId ? draftState : emptyDraft(activeReceiptId ?? '')
  const blocked = restored.state === 'BLOCKED'
  const prefix = ['bank-application', scope.organizationId, scope.viewerUserId]
  const options = useQuery({ queryKey: [...prefix, activeReceiptId, 'options', deferredSearch], retry: false,
    enabled: open && !!activeReceiptId && canWrite && !pending && !blocked,
    queryFn: async ({ signal }) => verifyBankApplicationScope(await client.finance.bankReceipts.applicationOptions(activeReceiptId!, deferredSearch, { signal }), scope, activeReceiptId!),
  })
  const quote = useQuery({ queryKey: [...prefix, activeReceiptId, 'quote', draft.invoiceId], retry: false,
    enabled: open && !!activeReceiptId && !!draft.invoiceId && canWrite && !pending && !blocked,
    queryFn: async ({ signal }) => {
      const value = verifyBankApplicationScope(await client.finance.bankReceipts.applicationQuote(activeReceiptId!, draft.invoiceId, { signal }), scope, activeReceiptId!)
      if (value.invoiceId !== draft.invoiceId) throw new Error('BANK_APPLICATION_RESULT_MISMATCH')
      return value
    },
  })
  const currentQuote = quote.data, amount = draft.amount ?? currentQuote?.maximumAmount ?? ''
  const quoteReady = !!currentQuote && !quote.isFetching && !quote.isError && !options.isFetching && !options.isError
  const ownerConfirmed = !!currentQuote && draft.ownerHash === currentQuote.quoteHash
  const allocationConfirmed = !!currentQuote && draft.confirmedHash === currentQuote.quoteHash
  const validAmount = !!currentQuote && bankApplicationAmountFits(amount, currentQuote.maximumAmount)
  const close = () => { if (!busyRef.current) { setRecoverOpen(false); onClose() } }
  const refresh = (invoiceId: string) => {
    void queryClient.invalidateQueries({ queryKey: ['finance', scope.organizationId] })
    void queryClient.invalidateQueries({ queryKey: ['finance', 'invoice', invoiceId] })
    void queryClient.invalidateQueries({ queryKey: ['finance', 'invoice-payments', invoiceId] })
    void queryClient.invalidateQueries({ queryKey: ['payment-plans', scope.organizationId, scope.viewerUserId] })
    void queryClient.invalidateQueries({ queryKey: prefix })
    void queryClient.invalidateQueries({ queryKey: ['dunning-queue'] })
    void queryClient.invalidateQueries({ queryKey: ['tuition-ledgers', scope.organizationId, scope.viewerUserId] })
    void queryClient.invalidateQueries({ queryKey: ['classes-tuition'] })
    void queryClient.invalidateQueries({ queryKey: ['tuition-collection-quote'] })
  }
  function edit(update: Partial<Draft>) {
    setDraft({ ...draft, ownerHash: '', confirmedHash: '', ...update }); setError('')
  }
  function errorMessage(cause: unknown) {
    if (cause instanceof ApiError) {
      if (cause.status === 401 || cause.status === 403 || cause.rawCode === 'STUDIO_CONTEXT_CHANGED') return en ? 'Your session or permission changed. Sign in with the same account and studio, then reload to check the saved request.' : 'Phiên đăng nhập hoặc quyền đã thay đổi. Đăng nhập lại đúng tài khoản và studio, rồi tải lại để kiểm tra yêu cầu đã lưu.'
      if (cause.rawCode === 'BANK_APPLICATION_COMMAND_CONFLICT') return en ? 'This request conflicts with a recorded command. Keep it saved and ask an administrator to reconcile it.' : 'Yêu cầu xung đột với lệnh đã ghi nhận. Giữ yêu cầu đã lưu và liên hệ quản trị viên để đối soát.'
      if (cause.rawCode === 'BANK_APPLICATION_QUOTE_STALE') return en ? 'The balance or invoice changed. Close the saved request on the server before reviewing current details.' : 'Số dư hoặc hóa đơn đã thay đổi. Bỏ yêu cầu đã lưu trên máy chủ trước khi kiểm tra thông tin mới.'
      return en ? 'The request could not be confirmed. Check its status, retry the saved request, or close it on the server before editing.' : 'Chưa xác nhận được yêu cầu. Kiểm tra kết quả, thử lại yêu cầu đã lưu hoặc bỏ yêu cầu trên máy chủ trước khi sửa.'
    }
    return en ? 'The request or browser storage could not be verified. The saved request is retained; reload and check its status before making another change.' : 'Chưa xác minh được yêu cầu hoặc lưu trữ trình duyệt. Yêu cầu đã lưu được giữ lại; tải lại và kiểm tra kết quả trước khi thực hiện thay đổi khác.'
  }
  function accept(status: BankApplicationStatus, intent: BankApplicationIntent) {
    const verified = verifyBankApplicationStatus(status, intent)
    if (verified.state === 'NOT_COMMITTED') {
      setError(en ? 'No allocation or cancellation has been recorded yet. Retry the saved request or close it on the server before editing.' : 'Chưa ghi nhận phân bổ hoặc bỏ yêu cầu. Thử lại yêu cầu đã lưu hoặc bỏ yêu cầu trên máy chủ trước khi sửa.'); return
    }
    clearBankApplication(sessionStorage, scope, intent, verified)
    setPending(null); setCancelReason(''); setDraft(emptyDraft(intent.receiptId)); setError(''); setRecoverOpen(false); onClose()
    if (verified.state === 'COMMITTED') {
      setCompletedInvoice(verified.data.invoiceId)
      setNotice(en ? 'Allocation recorded. Invoice and receipt balances are being refreshed.' : 'Đã ghi nhận phân bổ. Đang cập nhật số dư hóa đơn và chứng từ.')
    } else {
      setCompletedInvoice(null)
      setNotice(en ? 'The saved request was closed. Delayed retries of that request are blocked. Review current details before confirming another allocation.' : 'Đã bỏ yêu cầu đã lưu. Máy chủ sẽ chặn yêu cầu cũ đến muộn. Kiểm tra thông tin hiện tại trước khi xác nhận phân bổ mới.')
    }
    refresh(intent.input.invoiceId)
  }
  async function act(action: 'apply' | 'status' | 'cancel') {
    if (busyRef.current || !canWrite || blocked) return
    let intent = pending
    setError(''); setNotice(''); setCompletedInvoice(null)
    try {
      if (!intent) {
        if (action !== 'apply' || !activeReceiptId || !currentQuote || !quoteReady || !validAmount || !ownerConfirmed || !allocationConfirmed) return
        const input = bankApplicationInput.parse({ invoiceId: currentQuote.invoiceId, customerProfileId: currentQuote.customerProfile.id,
          amount, currency: currentQuote.currency, quoteHash: currentQuote.quoteHash, commandKey: crypto.randomUUID(),
          confirmed: true, confirmedOwner: true, note: draft.note.trim() })
        intent = { version: 1, organizationId: scope.organizationId, actorId: scope.viewerUserId, receiptId: activeReceiptId, input }
      }
      if (action === 'cancel') {
        const reason = intent.cancellationReason ?? cancelReason.trim()
        if (reason.length < 5 || reason.length > 1000) { setError(en ? 'Enter a reason between 5 and 1000 characters.' : 'Nhập lý do từ 5 đến 1000 ký tự.'); return }
        intent = { ...intent, cancellationReason: reason }
      }
      if (action === 'apply' && intent.cancellationReason !== undefined) return
      intent = retainBankApplication(sessionStorage, scope, intent)
      setPending(intent)
    } catch (cause) { setError(errorMessage(cause)); return }
    busyRef.current = true; setBusy(true)
    try {
      if (action === 'status') {
        const result = await client.finance.bankReceipts.applicationStatus(intent.receiptId, intent.input.commandKey)
        if (mounted.current) accept(result, intent)
      } else if (action === 'cancel') {
        const result = await client.finance.bankReceipts.cancelApplication(intent.receiptId, { ...intent.input, cancelled: true, cancellationReason: intent.cancellationReason! })
        if (mounted.current) accept(result, intent)
      } else {
        const result = await client.finance.bankReceipts.apply(intent.receiptId, intent.input)
        if (mounted.current) accept({ state: 'COMMITTED', data: verifyBankApplicationResult(result.data, intent) }, intent)
      }
    } catch (cause) { if (mounted.current) setError(errorMessage(cause)) }
    finally { busyRef.current = false; if (mounted.current) setBusy(false) }
  }
  const money = (value: string) => formatMoney(value, 'VND', locale)
  const date = (value: string) => new Intl.DateTimeFormat(locale, { ...(options.data ? { timeZone: options.data.timezone } : {}), dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  return <>
    {blocked ? <p role="alert" className={styles.notice}>{en ? 'A saved bank allocation request could not be read safely. New allocations are paused in this browser. Restore access to browser storage and reload; contact an administrator if the saved request remains unreadable.' : 'Chưa đọc được yêu cầu phân bổ đã lưu một cách an toàn. Tạm dừng phân bổ mới trên trình duyệt này. Khôi phục lưu trữ trình duyệt rồi tải lại; liên hệ quản trị viên nếu yêu cầu vẫn không đọc được.'}</p> : null}
    {notice ? <div className={styles.notice} role="status"><p>{notice}</p>{completedInvoice ? <Button type="button" variant="outlined" onClick={() => onSelectInvoice(completedInvoice)}>{en ? 'View invoice' : 'Xem hóa đơn'}</Button> : null}</div> : null}
    {pending && !open ? <div className={styles.notice} role="status"><p>{en ? 'A saved bank allocation request is awaiting its result.' : 'Có yêu cầu phân bổ ngân hàng đã lưu đang chờ kết quả.'}</p><Button type="button" onClick={() => setRecoverOpen(true)}>{en ? 'Review saved request' : 'Kiểm tra yêu cầu đã lưu'}</Button></div> : null}
    {open && activeReceiptId ? <ApplicationDialog busy={busy} onClose={close} title={en ? 'Apply received bank funds' : 'Phân bổ tiền ngân hàng đã nhận'} en={en}>
      {!canWrite ? <p role="alert">{en ? 'Finance write permission is required. The saved request is retained.' : 'Cần quyền ghi tài chính để tiếp tục. Yêu cầu đã lưu được giữ lại.'}</p> : null}
      {pending ? <>
        <p role="status">{en ? 'This exact request is saved. Check its result or close it on the server before changing its details.' : 'Yêu cầu này đã được lưu nguyên vẹn. Kiểm tra kết quả hoặc bỏ yêu cầu trên máy chủ trước khi sửa thông tin.'}</p>
        <dl className={styles.facts}><div><dt>{en ? 'Receipt' : 'Chứng từ'}</dt><dd>{pending.receiptId}</dd></div><div><dt>{en ? 'Invoice' : 'Hóa đơn'}</dt><dd>{pending.input.invoiceId}</dd></div>
          <div><dt>{en ? 'Amount' : 'Số tiền'}</dt><dd>{money(pending.input.amount)}</dd></div><div><dt>{en ? 'Confirmed payer' : 'Người trả tiền đã xác nhận'}</dt><dd>{pending.input.customerProfileId}</dd></div>
          <div><dt>{en ? 'Review note' : 'Ghi chú đối chiếu'}</dt><dd>{pending.input.note}</dd></div><div><dt>{en ? 'Request reference' : 'Mã yêu cầu'}</dt><dd>{pending.input.commandKey}</dd></div></dl>
        <div className={styles.actions}><Button type="button" variant="outlined" disabled={busy || !canWrite} onClick={() => void act('status')}>{en ? 'Check result' : 'Kiểm tra kết quả'}</Button>
          {pending.cancellationReason === undefined ? <Button type="button" disabled={busy || !canWrite} onClick={() => void act('apply')}>{en ? 'Retry saved allocation' : 'Thử lại phân bổ đã lưu'}</Button> : null}</div>
        <div className={styles.cancellation}><h4>{en ? 'Close this request before editing' : 'Bỏ yêu cầu trước khi sửa'}</h4>
          <p>{en ? 'If the allocation was already recorded, its result will be returned. Closing a request does not reverse an allocation or refund money.' : 'Nếu phân bổ đã được ghi nhận, hệ thống sẽ trả lại kết quả đó. Bỏ yêu cầu không đảo phân bổ hoặc hoàn tiền.'}</p>
          <label>{en ? 'Reason for closing the request' : 'Lý do bỏ yêu cầu'}<textarea minLength={5} maxLength={1000} value={pending.cancellationReason ?? cancelReason} disabled={busy || pending.cancellationReason !== undefined} onChange={event => setCancelReason(event.target.value)} /></label>
          {pending.cancellationReason !== undefined ? <p role="status">{en ? 'Closing was requested. Retry the same cancellation or check its result; the original allocation will not be resubmitted.' : 'Đã yêu cầu bỏ lệnh. Thử lại đúng yêu cầu bỏ lệnh hoặc kiểm tra kết quả; phân bổ gốc sẽ không được gửi lại.'}</p> : null}
          <Button type="button" variant="outlined" disabled={busy || !canWrite || (pending.cancellationReason ?? cancelReason).trim().length < 5} onClick={() => void act('cancel')}>{pending.cancellationReason !== undefined ? (en ? 'Retry closing request' : 'Thử lại bỏ yêu cầu') : (en ? 'Close saved request' : 'Bỏ yêu cầu đã lưu')}</Button>
        </div>
      </> : canWrite && !blocked ? <>
        {options.isPending ? <p role="status">{en ? 'Loading receipt and eligible invoices…' : 'Đang tải chứng từ và hóa đơn đủ điều kiện…'}</p> : options.error ? <div role="alert"><p>{en ? 'Unable to verify this receipt. Refresh its details before allocating.' : 'Chưa xác minh được chứng từ. Tải lại thông tin trước khi phân bổ.'}</p><Button type="button" variant="outlined" disabled={options.isFetching} onClick={() => void options.refetch()}>{en ? 'Refresh details' : 'Tải lại thông tin'}</Button></div> : options.data ? <>
          <dl className={styles.facts}><div><dt>{en ? 'Bank transaction' : 'Giao dịch ngân hàng'}</dt><dd>{options.data.receipt.externalTransactionId}</dd></div>
            <div><dt>{en ? 'Available funds' : 'Tiền còn có thể phân bổ'}</dt><dd>{money(options.data.receipt.availableAmount)}</dd></div>
            <div><dt>{en ? 'Previously confirmed payer' : 'Chủ tiền đã xác nhận trước đó'}</dt><dd>{options.data.receipt.customerName ?? (en ? 'Confirm using the payment evidence below' : 'Cần xác nhận theo bằng chứng chuyển tiền bên dưới')}</dd></div></dl>
          <p>{en ? 'These funds have already been received. Allocation does not charge the customer again.' : 'Khoản tiền này đã được nhận. Phân bổ không thu thêm tiền của khách.'}</p>
          <form className={styles.form} onSubmit={event => { event.preventDefault(); void act('apply') }}>
            <label>{en ? 'Find an invoice or payer' : 'Tìm hóa đơn hoặc người trả tiền'}<input type="search" maxLength={100} value={search} onChange={event => { setSearch(event.target.value); edit({ invoiceId: '', amount: undefined }) }} /></label>
            <label>{en ? 'Eligible invoice' : 'Hóa đơn đủ điều kiện'}<select value={draft.invoiceId} required disabled={options.isFetching} onChange={event => edit({ invoiceId: event.target.value, amount: undefined })}><option value="">{en ? 'Select an invoice' : 'Chọn hóa đơn'}</option>{options.data.data.map(invoice => <option key={invoice.invoiceId} value={invoice.invoiceId}>{invoice.customerProfile.fullName} — {invoice.description} — {money(invoice.outstandingAmount)}</option>)}</select></label>
            {options.data.hasMore ? <p>{en ? 'Refine the search to find additional invoices.' : 'Nhập từ khóa cụ thể hơn để tìm các hóa đơn khác.'}</p> : null}
            {options.data.data.length === 0 ? <p role="status">{en ? 'No eligible invoices match. Review the payer, available funds and invoice status.' : 'Không có hóa đơn phù hợp. Kiểm tra người trả tiền, số tiền còn lại và trạng thái hóa đơn.'}</p> : null}
            {draft.invoiceId && quote.isPending ? <p role="status">{en ? 'Checking current balances…' : 'Đang kiểm tra số dư hiện tại…'}</p> : null}
            {quote.error ? <div role="alert"><p>{en ? 'The invoice quote could not be verified. Refresh it before confirming.' : 'Chưa xác minh được số dư hóa đơn. Tải lại trước khi xác nhận.'}</p><Button type="button" variant="outlined" disabled={quote.isFetching} onClick={() => { edit({}); void quote.refetch() }}>{en ? 'Refresh quote' : 'Tải lại số dư'}</Button></div> : null}
            {currentQuote ? <>
              <dl className={styles.facts}><div><dt>{en ? 'Invoice' : 'Hóa đơn'}</dt><dd>{currentQuote.description} · {currentQuote.paymentCode}</dd></div><div><dt>{en ? 'Outstanding' : 'Còn phải thu'}</dt><dd>{money(currentQuote.outstandingAmount)}</dd></div>
                <div><dt>{en ? 'Payer' : 'Người trả tiền'}</dt><dd>{currentQuote.customerProfile.fullName}{currentQuote.customerProfile.phone ? ` · ${currentQuote.customerProfile.phone}` : ''}{currentQuote.customerProfile.email ? ` · ${currentQuote.customerProfile.email}` : ''}</dd></div></dl>
              <label>{en ? 'Amount to allocate (VND, whole dong)' : 'Số tiền phân bổ (VND, nguyên đồng)'}<input inputMode="numeric" maxLength={20} value={amount} required disabled={!quoteReady} onChange={event => edit({ amount: event.target.value })} /></label>
              <p>{en ? 'Maximum for this invoice: ' : 'Tối đa cho hóa đơn này: '}{money(currentQuote.maximumAmount)}</p>
              {amount && !validAmount ? <p role="alert">{en ? 'Enter a positive whole VND amount within the current maximum.' : 'Nhập số tiền VND nguyên đồng lớn hơn 0 và không vượt mức tối đa hiện tại.'}</p> : null}
              <label>{en ? 'What payment evidence did you check?' : 'Bạn đã đối chiếu bằng chứng chuyển tiền nào?'}<textarea minLength={5} maxLength={1000} required value={draft.note} onChange={event => edit({ note: event.target.value })} /></label>
              <label className={styles.check}><input type="checkbox" checked={ownerConfirmed} disabled={!quoteReady} onChange={event => setDraft({ ...draft, ownerHash: event.target.checked ? currentQuote.quoteHash : '' })} /><span>{en ? 'I verified that these bank funds belong to the payer on this invoice.' : 'Tôi đã xác minh khoản tiền ngân hàng này thuộc người trả tiền trên hóa đơn.'}</span></label>
              <label className={styles.check}><input type="checkbox" checked={allocationConfirmed} disabled={!quoteReady} onChange={event => setDraft({ ...draft, confirmedHash: event.target.checked ? currentQuote.quoteHash : '' })} /><span>{en ? 'I confirm the invoice and amount to allocate.' : 'Tôi xác nhận hóa đơn và số tiền cần phân bổ.'}</span></label>
            </> : null}
            <div className={styles.actions}><Button type="submit" disabled={busy || !quoteReady || !validAmount || !ownerConfirmed || !allocationConfirmed || draft.note.trim().length < 5}>{en ? 'Confirm allocation' : 'Xác nhận phân bổ'}</Button></div>
          </form>
          <section className={styles.history} aria-labelledby="bank-allocation-history"><h4 id="bank-allocation-history">{en ? 'Allocation history' : 'Lịch sử phân bổ'}</h4>
            {options.data.history.length === 0 ? <p>{en ? 'No allocations have been recorded.' : 'Chưa ghi nhận phân bổ.'}</p> : <ol>{options.data.history.map(row => <li key={row.id}><strong>{money(row.amount)} · {row.description}</strong><span>{row.actorName ?? '—'} · <time dateTime={row.recordedAt}>{date(row.recordedAt)}</time></span><p>{row.note}</p><Button type="button" variant="outlined" size="sm" onClick={() => { close(); onSelectInvoice(row.invoiceId) }}>{en ? 'View invoice' : 'Xem hóa đơn'}</Button></li>)}</ol>}
            {options.data.historyHasMore ? <p>{en ? 'The latest 50 allocations are shown.' : 'Đang hiển thị 50 phân bổ gần nhất.'}</p> : null}
          </section>
        </> : null}
      </> : null}
      {busy ? <p role="status" aria-live="polite">{en ? 'Checking the saved request…' : 'Đang xử lý yêu cầu đã lưu…'}</p> : null}
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      <div className={styles.actions}><Button type="button" variant="secondary" disabled={busy} onClick={close}>{en ? 'Close window' : 'Đóng cửa sổ'}</Button></div>
    </ApplicationDialog> : null}
  </>
}

function ApplicationDialog({ title, children, busy, en, onClose }: { title: string; children: ReactNode; busy: boolean; en: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const node = dialog.current, previousFocus = document.activeElement, overflow = document.body.style.overflow
    node?.showModal(); heading.current?.focus(); document.body.style.overflow = 'hidden'
    return () => { node?.close(); document.body.style.overflow = overflow; if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus() }
  }, [])
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="bank-application-title" aria-busy={busy} onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <div className={styles.dialogHeader}><h3 ref={heading} id="bank-application-title" tabIndex={-1}>{title}</h3><button type="button" disabled={busy} onClick={onClose} aria-label={en ? 'Close allocation window' : 'Đóng cửa sổ phân bổ'}>×</button></div>
    <div className={styles.dialogBody}>{children}</div>
  </dialog>
}
