'use client'

import { useDeferredValue, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { studioLocalDateTimeToISO } from '@stuvin/api-client'
import { paymentPlanCreateCommand, paymentPlanActionCommand, paymentPlanAllocateCommand,
  type PaymentPlanCreateCommand, type PaymentPlanActionCommand, type PaymentPlanAllocateCommand,
  type PaymentPlanCommandResult, type PaymentPlanView, type PaymentPlanList, type PaymentPlanOptions, type PaymentPlanFunding } from '@stuvin/finance/payment-plan-contract'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { authClient } from '@/lib/auth-client'
import { Dialog } from '@/components/ui/overlays'
import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/money'

type Intent = { kind: 'create'; input: PaymentPlanCreateCommand } | { kind: 'activate' | 'cancel'; planId: string; input: PaymentPlanActionCommand }
  | { kind: 'allocate'; planId: string; input: PaymentPlanAllocateCommand }
type Mode = 'create' | 'activate' | 'cancel' | 'allocate' | null
class RequestError extends Error { constructor(message: string, readonly status: number, readonly code: string) { super(message) } }
async function readApi<T>(response: Response, fallbackError: string): Promise<T> {
  const body = await response.json()
  if (!response.ok) throw new RequestError(typeof body.error === 'string' ? body.error : body.error?.message ?? fallbackError,response.status,body.code ?? body.error?.code ?? '')
  return body as T
}
function restored(key: string): Intent | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (!value || typeof value !== 'object' || !('kind' in value) || !('input' in value)) return null
    if (value.kind === 'create' && paymentPlanCreateCommand.safeParse(value.input).success) return value as Intent
    if (!('planId' in value) || typeof value.planId !== 'string') return null
    if ((value.kind === 'activate' || value.kind === 'cancel') && paymentPlanActionCommand.safeParse(value.input).success) return value as Intent
    if (value.kind === 'allocate' && paymentPlanAllocateCommand.safeParse(value.input).success) return value as Intent
  } catch { /* Submission requires a successful storage write before HTTP. */ }
  return null
}
function minimumMoney(a: string, b: string) {
  const units = (value: string) => { const [whole,fraction = ''] = value.split('.'); return BigInt(whole!)*BigInt(10000)+BigInt(fraction.padEnd(4,'0')) }
  return units(a) <= units(b) ? a : b
}
const subscribe = () => () => {}, clientReady = () => true, serverReady = () => false
const control = 'mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]'

function ScopedPlans({ organizationId, actorId, canWrite }: { organizationId: string; actorId: string; canWrite: boolean }) {
  const locale = useLocale(), en = locale === 'en', client = useQueryClient()
  const key = `STUVIN:payment-plan-command:v1:${organizationId}:${actorId}`
  const [pending,setPending] = useState<Intent | null>(() => restored(key))
  const [mode,setMode] = useState<Mode>(() => restored(key)?.kind ?? null), [target,setTarget] = useState<PaymentPlanView | null>(null)
  const [status,setStatus] = useState('ALL'), [page,setPage] = useState(1), [search,setSearch] = useState(''), [overdue,setOverdue] = useState(false)
  const deferredSearch = useDeferredValue(search), [expanded,setExpanded] = useState<string[]>([])
  const [invoiceId,setInvoiceId] = useState(''), [invoiceSearch,setInvoiceSearch] = useState(''), [count,setCount] = useState(2)
  const deferredInvoiceSearch = useDeferredValue(invoiceSearch)
  const [frequency,setFrequency] = useState<'MONTHLY' | 'WEEKLY' | 'BIWEEKLY'>('MONTHLY'), [dueAt,setDueAt] = useState(''), [title,setTitle] = useState('')
  const [reason,setReason] = useState(''), [paymentId,setPaymentId] = useState(''), [amount,setAmount] = useState(''), [confirmed,setConfirmed] = useState(false)
  const [localError,setLocalError] = useState(''), [notice,setNotice] = useState('')
  const prefix = ['payment-plans',organizationId,actorId]
  const scope = <T extends { organizationId: string; viewerUserId: string }>(value: T) => {
    if (value.organizationId !== organizationId || value.viewerUserId !== actorId) throw new Error(en ? 'The studio changed. Reload this page.' : 'Studio đã thay đổi. Vui lòng tải lại trang.')
    return value
  }
  const fallbackError = en ? 'Unable to load or process data.' : 'Không thể tải hoặc xử lý dữ liệu.'
  const plans = useQuery({ queryKey: [...prefix,'list',status,deferredSearch,overdue,page],retry: false,
    queryFn: async ({ signal }) => scope(await readApi<PaymentPlanList>(await fetch('/api/payment-plans?'+new URLSearchParams({ status,search: deferredSearch,overdueOnly: String(overdue),page: String(page),limit: '20' }),{ signal }), fallbackError)),
  })
  const options = useQuery({ queryKey: [...prefix,'options',deferredInvoiceSearch],retry: false,enabled: mode === 'create' && !pending && canWrite,
    queryFn: async ({ signal }) => scope(await readApi<PaymentPlanOptions>(await fetch('/api/payment-plans/options?'+new URLSearchParams({ search: deferredInvoiceSearch }),{ signal }), fallbackError)),
  })
  const funding = useQuery({ queryKey: [...prefix,'funding',target?.id,target?.version],retry: false,enabled: mode === 'allocate' && !!target && !pending && canWrite,
    queryFn: async ({ signal }) => scope(await readApi<PaymentPlanFunding>(await fetch(`/api/payment-plans/${encodeURIComponent(target!.id)}/funding`,{ signal }), fallbackError)),
  })
  const mutation = useMutation({ retry: false,mutationFn: async (intent: Intent) => {
    const url = intent.kind === 'create' ? '/api/payment-plans' : `/api/payment-plans/${encodeURIComponent(intent.planId)}/${intent.kind}`
    return readApi<{ data: PaymentPlanCommandResult }>(await fetch(url,{ method: 'POST',headers: { 'Content-Type': 'application/json','Idempotency-Key': intent.input.commandKey },body: JSON.stringify(intent.input) }), fallbackError)
  },onSuccess: result => {
    try { sessionStorage.removeItem(key) } catch { /* A retained command safely replays its recorded result. */ }
    setPending(null); setMode(null); setTarget(null); setConfirmed(false); setInvoiceId(''); setTitle(''); setDueAt(''); setReason(''); setPaymentId(''); setAmount('')
    setNotice(en ? 'Request recorded. The current schedule is being refreshed.' : 'Yêu cầu đã được ghi nhận. Đang tải lại lịch hiện tại.')
    setStatus('ALL'); setPage(1); setSearch(''); setOverdue(false); setExpanded(previous => previous.includes(result.data.id) ? previous : [...previous,result.data.id])
    void client.invalidateQueries({ queryKey: prefix }); void client.invalidateQueries({ queryKey: ['finance',organizationId] })
  } })
  const date = (value: string | null) => value && plans.data?.timezone ? new Intl.DateTimeFormat(locale,{ timeZone: plans.data.timezone,dateStyle: 'medium',timeStyle: 'short' }).format(new Date(value)) : '—'
  const labels: Record<string,string> = en ? { ALL: 'All',DRAFT: 'Draft',ACTIVE: 'Active',COMPLETED: 'Completed',DEFAULTED: 'Defaulted',CANCELLED: 'Cancelled',PAID: 'Paid',PARTIALLY_PAID: 'Partially paid',PENDING: 'Pending',UPCOMING: 'Upcoming',DUE: 'Due',OVERDUE: 'Overdue',WAIVED: 'Waived' }
    : { ALL: 'Tất cả',DRAFT: 'Bản nháp',ACTIVE: 'Hiệu lực',COMPLETED: 'Hoàn tất',DEFAULTED: 'Quá hạn xử lý',CANCELLED: 'Đã hủy',PAID: 'Đã trả',PARTIALLY_PAID: 'Đã trả một phần',PENDING: 'Chờ thanh toán',UPCOMING: 'Sắp đến hạn',DUE: 'Đến hạn',OVERDUE: 'Quá hạn',WAIVED: 'Đã miễn' }
  function open(next: Exclude<Mode,null>, plan?: PaymentPlanView) {
    if (pending) { setMode(pending.kind); return }
    setMode(next); setTarget(plan ?? null); setConfirmed(false); setLocalError(''); setNotice(''); setPaymentId(''); setAmount(''); mutation.reset()
  }
  function submit() {
    if (mutation.isPending || !canWrite) return
    setLocalError('')
    try {
      let intent = pending
      if (!intent) {
        if (!confirmed) return
        const commandKey = crypto.randomUUID()
        if (mode === 'create') {
          const invoice = options.data?.data.find(row => row.id === invoiceId)
          if (!invoice || !options.data || options.isFetching) return
          intent = { kind: 'create',input: { invoiceId,quoteHash: invoice.quoteHash,numberOfInstallments: count,frequency,
            ...(dueAt ? { firstDueDate: studioLocalDateTimeToISO(dueAt,options.data.timezone) } : {}),titlePrefix: title.trim() || (en ? 'Installment' : 'Kỳ'),commandKey,confirmed: true } }
        } else if (mode === 'allocate') {
          if (!target || !funding.data || funding.data.version !== target.version || !paymentId || !amount) return
          intent = { kind: 'allocate',planId: target.id,input: { commandKey,confirmed: true,version: target.version,paymentId,amount,currency: funding.data.currency } }
        } else {
          if (!target || (mode !== 'activate' && mode !== 'cancel')) return
          intent = { kind: mode,planId: target.id,input: { commandKey,confirmed: true,version: target.version,...(mode === 'cancel' ? { reason: reason.trim() } : {}) } }
        }
      }
      sessionStorage.setItem(key,JSON.stringify(intent)); setPending(intent); mutation.mutate(intent)
    } catch (error) { setLocalError(error instanceof Error ? error.message : (en ? 'Unable to retain this request.' : 'Không thể lưu yêu cầu này.')) }
  }
  const rejected = mutation.error instanceof RequestError && [400,409,413].includes(mutation.error.status) && mutation.error.code !== 'PAYMENT_PLAN_COMMAND_CONFLICT'
  const selectedInvoice = options.data?.data.find(row => row.id === invoiceId)
  return <div className="mx-auto max-w-6xl space-y-5 pb-12">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><Link href="/customers" className="text-sm text-[var(--text-secondary)]">← {en ? 'Customers' : 'Khách hàng'}</Link><h1 className="mt-2 text-2xl font-semibold">{en ? 'Payment plans' : 'Lịch trả góp'}</h1></div>
      {canWrite ? <Button onClick={() => open('create')}>{en ? 'Create payment plan' : 'Tạo lịch trả góp'}</Button> : null}</div>
    {notice ? <p role="status">{notice}</p> : null}
    {pending && !mode ? <div role="status" className="rounded-lg border p-4"><p>{en ? 'A request is awaiting its result.' : 'Có yêu cầu đang chờ kết quả.'}</p><Button variant="outlined" onClick={() => setMode(pending.kind)}>{en ? 'Review request' : 'Kiểm tra yêu cầu'}</Button></div> : null}
    <div className="flex flex-wrap items-center gap-3"><label className="text-sm">{en ? 'Status' : 'Trạng thái'}<select className={control} value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}>{['ALL','DRAFT','ACTIVE','COMPLETED','DEFAULTED','CANCELLED'].map(value => <option key={value} value={value}>{labels[value]}</option>)}</select></label>
      <label className="grow text-sm">{en ? 'Customer, invoice or description' : 'Khách hàng, mã hóa đơn hoặc nội dung'}<input className={control} maxLength={100} value={search} onChange={event => { setSearch(event.target.value); setPage(1) }} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={overdue} onChange={event => { setOverdue(event.target.checked); setPage(1) }} />{en ? 'Overdue installments' : 'Có kỳ quá hạn'}</label>
      <Button variant="outlined" onClick={() => { void plans.refetch() }} disabled={plans.isFetching}>{en ? 'Refresh' : 'Làm mới'}</Button>
    </div>
    {plans.isPending ? <p role="status">{en ? 'Loading schedules…' : 'Đang tải lịch…'}</p> : plans.error ? <p role="alert">{plans.error.message}</p> : plans.data ? <>
      <p aria-live="polite">{plans.data.total} {en ? 'payment plans' : 'lịch trả góp'}</p>
      {plans.data.data.length === 0 ? <p>{en ? 'No schedules match these filters.' : 'Không có lịch phù hợp với bộ lọc.'}</p> : <div className="overflow-x-auto rounded-xl border border-[var(--border-default)]"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-[var(--bg-surface)]"><tr>{(en ? ['Schedule','Customer','Status','Net collected','Outstanding'] : ['Lịch thu','Khách hàng','Trạng thái','Đã thu ròng','Còn phải thu']).map(label => <th className="p-3" key={label}>{label}</th>)}</tr></thead><tbody>
        {plans.data.data.map(plan => <PlanRow key={plan.id} plan={plan} en={en} locale={locale} date={date} labels={labels} expanded={expanded.includes(plan.id)} canWrite={canWrite}
          toggle={() => setExpanded(previous => previous.includes(plan.id) ? previous.filter(id => id !== plan.id) : [...previous,plan.id])} open={open} />)}
      </tbody></table></div>}
      <nav className="flex items-center justify-end gap-3" aria-label={en ? 'Payment plan pages' : 'Phân trang lịch trả góp'}><Button variant="outlined" disabled={page <= 1 || plans.isFetching} onClick={() => setPage(value => value-1)}>{en ? 'Previous' : 'Trước'}</Button><span>{page} / {Math.max(1,plans.data.totalPages)}</span><Button variant="outlined" disabled={page >= plans.data.totalPages || plans.isFetching} onClick={() => setPage(value => value+1)}>{en ? 'Next' : 'Sau'}</Button></nav>
    </> : null}
    <Dialog isOpen={mode !== null} onClose={() => { if (!mutation.isPending) setMode(null) }} maxWidth="xl"
      title={mode === 'create' ? (en ? 'Create payment plan' : 'Tạo lịch trả góp') : mode === 'activate' ? (en ? 'Activate schedule' : 'Kích hoạt lịch thu') : mode === 'cancel' ? (en ? 'Cancel schedule' : 'Hủy lịch thu') : (en ? 'Allocate recorded payment' : 'Phân bổ khoản thu đã ghi nhận')}>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); submit() }}>
        {pending ? <p role="status">{en ? 'The result of this request is pending. Retry it before starting another change.' : 'Yêu cầu này đang chờ kết quả. Kiểm tra lại trước khi thực hiện thay đổi khác.'}</p> : mode === 'create' ? <>
          <label className="block text-sm">{en ? 'Find eligible invoice' : 'Tìm hóa đơn đủ điều kiện'}<input className={control} maxLength={100} value={invoiceSearch} onChange={event => { setInvoiceSearch(event.target.value); setInvoiceId(''); setConfirmed(false) }} /></label>
          {options.error ? <p role="alert">{options.error.message}</p> : null}
          <label className="block text-sm">{en ? 'Invoice' : 'Hóa đơn'}<select className={control} value={invoiceId} required onChange={event => { setInvoiceId(event.target.value); setConfirmed(false) }}><option value="">{options.isPending ? (en ? 'Loading…' : 'Đang tải…') : (en ? 'Select an invoice' : 'Chọn hóa đơn')}</option>{options.data?.data.map(row => <option value={row.id} key={row.id}>{row.customerName} — {row.description} — {formatMoney(row.amount,row.currency,locale)}</option>)}</select></label>
          {options.isSuccess && options.data.data.length === 0 ? <p role="status">{en ? 'No eligible invoices. Try another search or review the invoice collection status.' : 'Không có hóa đơn đủ điều kiện. Thử từ khóa khác hoặc kiểm tra trạng thái thu tiền của hóa đơn.'}</p> : null}
          {options.data?.hasMore ? <p>{en ? 'Refine the search to find more invoices.' : 'Nhập từ khóa cụ thể hơn để tìm hóa đơn khác.'}</p> : null}
          {selectedInvoice ? <p>{formatMoney(selectedInvoice.amount,selectedInvoice.currency,locale)}</p> : null}
          <label className="block text-sm">{en ? 'Installment title' : 'Tên kỳ thu'}<input className={control} maxLength={80} value={title} onChange={event => { setTitle(event.target.value); setConfirmed(false) }} /></label>
          <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm">{en ? 'Number of installments' : 'Số kỳ thu'}<input className={control} type="number" min={1} max={36} value={count} onChange={event => { setCount(Number(event.target.value)); setConfirmed(false) }} required /></label>
            <label className="block text-sm">{en ? 'Frequency' : 'Tần suất'}<select className={control} value={frequency} onChange={event => { setFrequency(event.target.value as typeof frequency); setConfirmed(false) }}><option value="MONTHLY">{en ? 'Monthly' : 'Hàng tháng'}</option><option value="WEEKLY">{en ? 'Weekly' : 'Hàng tuần'}</option><option value="BIWEEKLY">{en ? 'Every two weeks' : 'Hai tuần một lần'}</option></select></label></div>
          <label className="block text-sm">{en ? 'First due date (optional)' : 'Hạn kỳ đầu (không bắt buộc)'} — {options.data?.timezone}<input className={control} type="datetime-local" value={dueAt} onChange={event => { setDueAt(event.target.value); setConfirmed(false) }} /></label>
        </> : mode === 'allocate' ? <>
          {funding.error ? <p role="alert">{funding.error.message}</p> : funding.isPending ? <p role="status">{en ? 'Loading recorded payments…' : 'Đang tải khoản thu…'}</p> : funding.data ? <>
            <p>{en ? 'Schedule balance' : 'Số dư lịch thu'}: {formatMoney(funding.data.maximumAmount,funding.data.currency,locale)}</p>
            <label className="block text-sm">{en ? 'Recorded payment' : 'Khoản thu đã ghi nhận'}<select className={control} value={paymentId} required onChange={event => { const current = funding.data; if (!current) return; setPaymentId(event.target.value); const selected = current.data.find(row => row.id === event.target.value); setAmount(selected ? minimumMoney(selected.availableAmount,current.maximumAmount) : ''); setConfirmed(false) }}><option value="">{en ? 'Select a payment' : 'Chọn khoản thu'}</option>{funding.data.data.map(row => <option key={row.id} value={row.id}>{row.provider} — {formatMoney(row.availableAmount,funding.data.currency,locale)} — {date(row.receivedAt)}</option>)}</select></label>
            {funding.data.data.length === 0 ? <p>{en ? 'No recorded payments are available for allocation.' : 'Chưa có khoản thu khả dụng để phân bổ.'}</p> : null}
            <label className="block text-sm">{en ? 'Amount to allocate' : 'Số tiền phân bổ'}<input className={control} inputMode="decimal" maxLength={20} value={amount} onChange={event => { setAmount(event.target.value); setConfirmed(false) }} required /></label>
          </> : null}
        </> : <>
          <p>{target?.invoice.description}</p>
          {mode === 'cancel' ? <><p>{en ? 'Cancelling stops this schedule. It does not refund money or remove the invoice debt.' : 'Hủy lịch dừng các kỳ thu này. Thao tác này không hoàn tiền hoặc xóa công nợ hóa đơn.'}</p><label className="block text-sm">{en ? 'Reason' : 'Lý do'}<textarea className={control} maxLength={1000} value={reason} onChange={event => { setReason(event.target.value); setConfirmed(false) }} /></label></> : <p>{en ? 'Confirm the schedule and invoice before activation.' : 'Kiểm tra lịch và hóa đơn trước khi kích hoạt.'}</p>}
        </>}
        {!pending ? <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />{en ? 'I confirm the details and this change.' : 'Tôi xác nhận thông tin và thay đổi này.'}</label> : null}
        {localError || mutation.error ? <p role="alert">{localError || mutation.error?.message}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">{rejected ? <Button type="button" variant="outlined" onClick={() => { try { sessionStorage.removeItem(key); setPending(null); mutation.reset(); setConfirmed(false); void options.refetch(); void funding.refetch(); void plans.refetch() } catch { setLocalError(en ? 'Unable to update browser storage.' : 'Không thể cập nhật lưu trữ trình duyệt.') } }}>{en ? 'Review current details' : 'Kiểm tra thông tin hiện tại'}</Button> : null}
          <Button type="submit" disabled={!canWrite || mutation.isPending || rejected || (!pending && !confirmed)}>{mutation.isPending ? (en ? 'Checking…' : 'Đang xử lý…') : pending ? (en ? 'Retry this request' : 'Kiểm tra lại yêu cầu') : (en ? 'Confirm' : 'Xác nhận')}</Button></div>
      </form>
    </Dialog>
  </div>
}
function PlanRow({ plan,en,locale,date,labels,expanded,canWrite,toggle,open }: { plan: PaymentPlanView; en: boolean; locale: string; date: (value: string | null) => string;
  labels: Record<string,string>; expanded: boolean; canWrite: boolean; toggle: () => void; open: (mode: Exclude<Mode,null>, plan: PaymentPlanView) => void }) {
  return <>
    <tr className="border-t border-[var(--border-default)]"><td className="p-3"><button type="button" aria-expanded={expanded} onClick={toggle} className="text-left font-medium">{expanded ? '▾' : '▸'} {plan.invoice.description}</button>{plan.requiresReview ? <p className="mt-1 text-xs">{en ? 'Reconciliation required' : 'Cần đối soát'}</p> : null}</td><td className="p-3">{plan.customerProfile?.fullName ?? '—'}</td><td className="p-3">{labels[plan.status] ?? plan.status}</td><td className="p-3">{formatMoney(plan.collectedAmount,plan.currency,locale)}</td><td className="p-3">{formatMoney(plan.outstandingAmount,plan.currency,locale)}</td></tr>
    {expanded ? <tr><td colSpan={5} className="border-t p-4"><p className="mb-3 text-sm">{en ? 'Invoice amount' : 'Giá trị hóa đơn'}: {formatMoney(plan.invoice.amount,plan.currency,locale)}</p>
      <table className="w-full text-sm"><thead><tr>{(en ? ['Installment','Due date','Amount','Remaining','Status'] : ['Kỳ thu','Hạn trả','Số tiền','Còn lại','Trạng thái']).map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead><tbody>{plan.installments.map(row => <tr key={row.id}><td className="p-2">{row.title || row.installmentNumber}</td><td className="p-2">{date(row.dueAt)}</td><td className="p-2">{formatMoney(row.amount,plan.currency,locale)}</td><td className="p-2">{formatMoney(row.remainingAmount,plan.currency,locale)}</td><td className="p-2">{labels[row.status] ?? row.status}</td></tr>)}</tbody></table>
      {canWrite && plan.invoice.status === 'PENDING' ? <div className="mt-4 flex flex-wrap gap-2">{plan.status === 'DRAFT' ? <Button size="sm" onClick={() => open('activate',plan)}>{en ? 'Activate schedule' : 'Kích hoạt lịch'}</Button> : null}{plan.status === 'ACTIVE' ? <Button size="sm" variant="outlined" onClick={() => open('allocate',plan)}>{en ? 'Allocate recorded payment' : 'Phân bổ khoản thu'}</Button> : null}{['DRAFT','ACTIVE','DEFAULTED'].includes(plan.status) ? <Button size="sm" variant="danger-outlined" onClick={() => open('cancel',plan)}>{en ? 'Cancel schedule' : 'Hủy lịch thu'}</Button> : null}</div> : null}
    </td></tr> : null}
  </>
}
export default function PaymentPlansPage() {
  const scope = useStudioIdentity(), permissions = useStudioPermissions(), { data: session } = authClient.useSession(), ready = useSyncExternalStore(subscribe,clientReady,serverReady)
  if (!ready || !scope || session?.user.id !== scope.viewerUserId) return <p role="status">STUVIN…</p>
  return <ScopedPlans key={`${scope.organizationId}:${scope.viewerUserId}`} organizationId={scope.organizationId} actorId={scope.viewerUserId} canWrite={permissions.some(value => ['*','finance.*','finance.write'].includes(value))} />
}
