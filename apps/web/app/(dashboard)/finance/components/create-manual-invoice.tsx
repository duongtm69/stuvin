'use client'

import { useDeferredValue, useState, useSyncExternalStore } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { ApiError, apiClient, studioLocalDateTimeToISO, type ManualInvoiceInput } from '@stuvin/api-client'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { authClient } from '@/lib/auth-client'
import { Dialog } from '@/components/ui/overlays'
import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/money'

const subscribeToHydration = () => () => {}
const clientSnapshot = () => true
const serverSnapshot = () => false

function restored(key: string): ManualInvoiceInput | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (value && typeof value === 'object' && 'confirmed' in value && value.confirmed === true
      && ['customerProfileId', 'amount', 'currency', 'description', 'quoteHash', 'commandKey'].every(field => field in value && typeof (value as Record<string, unknown>)[field] === 'string'))
      return value as ManualInvoiceInput
  } catch { /* A failed write below prevents submitting without a retained intent. */ }
  return null
}
function Issuance({ organizationId, actorId, onCreated }: { organizationId: string; actorId: string; onCreated: (id: string) => void }) {
  const locale = useLocale(), en = locale === 'en', client = useQueryClient()
  const storageKey = `STUVIN:manual-invoice:v1:${organizationId}:${actorId}`
  const [pending, setPending] = useState(() => restored(storageKey)), [open, setOpen] = useState(Boolean(pending))
  const [search, setSearch] = useState(''), deferredSearch = useDeferredValue(search)
  const [customerId, setCustomerId] = useState(''), [currency, setCurrency] = useState(''), [amount, setAmount] = useState('')
  const [description, setDescription] = useState(''), [dueAt, setDueAt] = useState(''), [confirmed, setConfirmed] = useState(false), [localError, setLocalError] = useState('')
  const options = useQuery({ queryKey: ['finance', 'manual-options', organizationId, actorId, deferredSearch],
    queryFn: ({ signal }) => apiClient.finance.invoices.manualOptions(deferredSearch, { signal }), enabled: open && !pending, retry: false,
  })
  const selectedCurrency = currency || options.data?.defaultCurrency || ''
  const quote = useQuery({ queryKey: ['finance', 'manual-quote', organizationId, actorId, customerId, selectedCurrency],
    queryFn: ({ signal }) => apiClient.finance.invoices.manualQuote(customerId, selectedCurrency, { signal }),
    enabled: open && !pending && !!customerId && !!selectedCurrency, retry: false,
  })
  const mutation = useMutation({ mutationFn: (input: ManualInvoiceInput) => apiClient.finance.invoices.createManual(input),
    onSuccess: result => {
      try { sessionStorage.removeItem(storageKey) } catch { /* Stored command can safely replay the committed invoice. */ }
      setPending(null); setOpen(false); setConfirmed(false); setAmount(''); setDescription(''); setDueAt('')
      void client.invalidateQueries({ queryKey: ['finance'] }); void client.invalidateQueries({ queryKey: ['dunning-queue'] }); onCreated(result.data.id)
    },
  })
  function submit() {
    if (mutation.isPending) return
    setLocalError('')
    const q = quote.data
    if (!pending && (!confirmed || !q || q.organizationId !== organizationId || q.actorId !== actorId || q.customerProfileId !== customerId || q.currency !== selectedCurrency)) return
    try {
      const input: ManualInvoiceInput = pending ?? { customerProfileId: customerId, amount, currency: selectedCurrency, description: description.trim(),
        ...(dueAt ? { dueAt: studioLocalDateTimeToISO(dueAt, q!.timezone) } : {}), quoteHash: q!.quoteHash, commandKey: crypto.randomUUID(), confirmed: true }
      sessionStorage.setItem(storageKey, JSON.stringify(input)); setPending(input); mutation.mutate(input)
    } catch (error) { setLocalError(error instanceof Error ? error.message : (en ? 'Unable to retain this request. Check browser storage.' : 'Không thể lưu yêu cầu. Vui lòng kiểm tra lưu trữ trình duyệt.')) }
  }
  const rejected = mutation.error instanceof ApiError && [400, 409, 413].includes(mutation.error.status) && !['INVOICE_COMMAND_CONFLICT', 'INVOICE_RECONCILIATION_REQUIRED'].includes(mutation.error.rawCode)
  const disabled = mutation.isPending || rejected || (!pending && (!confirmed || !amount || !description.trim() || !quote.data || !!quote.error || quote.isFetching))
  const control = 'mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]'
  return <>
    <Button onClick={() => setOpen(true)}>{en ? 'Create manual invoice' : 'Tạo hóa đơn thủ công'}</Button>
    <Dialog isOpen={open} onClose={() => { if (!mutation.isPending) setOpen(false) }} maxWidth="xl"
      title={en ? 'Create manual invoice' : 'Tạo hóa đơn thủ công'} description={en ? 'Record an agreed charge for a customer. Payment is recorded separately.' : 'Lập khoản phải thu đã thỏa thuận với khách. Tiền nhận được ghi nhận ở bước riêng.'}>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); submit() }}>
        {pending ? <p role="status">{en ? 'A creation request is awaiting its result. Retry this request before creating another invoice.' : 'Có yêu cầu tạo hóa đơn đang chờ kết quả. Kiểm tra lại yêu cầu này trước khi tạo hóa đơn khác.'} {formatMoney(pending.amount, pending.currency, locale)}</p> : <>
          <label className="block text-sm">{en ? 'Find customer by name, code or phone' : 'Tìm khách theo tên, mã hoặc số điện thoại'}
            <input className={control} value={search} onChange={event => { setSearch(event.target.value); setCustomerId(''); setConfirmed(false) }} maxLength={100} />
          </label>
          {options.error ? <p role="alert">{options.error.message}</p> : null}
          <label className="block text-sm">{en ? 'Customer' : 'Khách hàng'}
            <select className={control} value={customerId} onChange={event => { setCustomerId(event.target.value); setConfirmed(false) }} required>
              <option value="">{options.isPending ? (en ? 'Loading…' : 'Đang tải…') : (en ? 'Select a customer' : 'Chọn khách hàng')}</option>
              {options.data?.customers.map(customer => <option key={customer.id} value={customer.id}>{customer.fullName}{customer.code ? ` (${customer.code})` : ''}</option>)}
            </select>
          </label>
          {options.data?.hasMore ? <p className="text-xs">{en ? 'Refine the search to find more customers.' : 'Nhập từ khóa cụ thể hơn để tìm khách hàng khác.'}</p> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">{en ? 'Currency' : 'Tiền tệ'}<select className={control} value={selectedCurrency} onChange={event => { setCurrency(event.target.value); setConfirmed(false) }} required>
              {options.data?.currencies.map(code => <option key={code} value={code}>{code}</option>)}
            </select></label>
            <label className="block text-sm">{en ? 'Agreed amount' : 'Số tiền đã thỏa thuận'}<input className={control} inputMode="decimal" maxLength={20} value={amount} onChange={event => { setAmount(event.target.value); setConfirmed(false) }} required /></label>
          </div>
          <label className="block text-sm">{en ? 'Charge description' : 'Nội dung khoản thu'}<textarea className={control} value={description} onChange={event => { setDescription(event.target.value); setConfirmed(false) }} maxLength={500} required /></label>
          <label className="block text-sm">{en ? 'Due date and time (optional)' : 'Hạn thanh toán (không bắt buộc)'} — {quote.data?.timezone ?? options.data?.timezone}
            <input className={control} type="datetime-local" value={dueAt} onChange={event => { setDueAt(event.target.value); setConfirmed(false) }} />
          </label>
          {quote.error ? <p role="alert">{quote.error.message}</p> : null}
          {quote.data ? <p className="text-sm">{quote.data.customerName} — {amount ? formatMoney(amount, selectedCurrency, locale) : selectedCurrency}</p> : null}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />{en ? 'I confirm the customer, amount and charge terms above are correct.' : 'Tôi xác nhận khách hàng, số tiền và nội dung công nợ ở trên là chính xác.'}</label>
        </>}
        {localError || mutation.error ? <p role="alert" className="text-sm text-red-700">{localError || mutation.error?.message}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          {rejected ? <Button type="button" variant="secondary" onClick={() => { sessionStorage.removeItem(storageKey); setPending(null); mutation.reset(); setConfirmed(false); void quote.refetch() }}>{en ? 'Review current details' : 'Kiểm tra lại thông tin'}</Button> : null}
          <Button type="submit" disabled={disabled}>{mutation.isPending ? (en ? 'Checking…' : 'Đang xử lý…') : pending ? (en ? 'Retry this request' : 'Kiểm tra lại yêu cầu') : (en ? 'Create invoice' : 'Tạo hóa đơn')}</Button>
        </div>
      </form>
    </Dialog>
  </>
}
export function CreateManualInvoice({ onCreated }: { onCreated: (id: string) => void }) {
  const scope = useStudioIdentity(), permissions = useStudioPermissions(), { data: session } = authClient.useSession()
  const hydrated = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot)
  if (!hydrated || !scope || session?.user.id !== scope.viewerUserId || !permissions.some(value => ['*', 'finance.*', 'finance.write'].includes(value))) return null
  return <Issuance key={`${scope.organizationId}:${scope.viewerUserId}`} organizationId={scope.organizationId} actorId={scope.viewerUserId} onCreated={onCreated} />
}
