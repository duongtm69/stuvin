'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { ApiError, apiClient, type InvoiceCollectionInput } from '@stuvin/api-client'
import { authClient } from '@/lib/auth-client'
import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/money'

function readPending(key: string): InvoiceCollectionInput | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (value && typeof value === 'object' && 'confirmed' in value && value.confirmed === true
      && 'commandKey' in value && typeof value.commandKey === 'string'
      && 'quoteHash' in value && typeof value.quoteHash === 'string'
      && 'amount' in value && typeof value.amount === 'string'
      && 'currency' in value && typeof value.currency === 'string'
      && 'paymentMethod' in value && ['CASH', 'BANK_TRANSFER_MANUAL'].includes(String(value.paymentMethod)))
      return value as InvoiceCollectionInput
  } catch { /* Unavailable storage must never silently replace an uncertain command. */ }
  return null
}
function CollectionForm({ invoiceId, organizationId, actorId, status }: { invoiceId: string; organizationId: string; actorId: string; status: string }) {
  const locale = useLocale(), en = locale === 'en', client = useQueryClient()
  const storageKey = `STUVIN:invoice-collection:v1:${organizationId}:${actorId}:${invoiceId}`
  const [pending, setPending] = useState(() => readPending(storageKey))
  const [open, setOpen] = useState(Boolean(pending))
  const [amount, setAmount] = useState(''), [method, setMethod] = useState<InvoiceCollectionInput['paymentMethod']>('CASH')
  const [confirmed, setConfirmed] = useState(false), [note, setNote] = useState(''), [localError, setLocalError] = useState('')
  const quote = useQuery({ queryKey: ['finance', 'collection-quote', organizationId, actorId, invoiceId],
    queryFn: () => apiClient.finance.invoices.collectionQuote(invoiceId), enabled: open && !pending && status === 'PENDING', retry: false,
  })
  const mutation = useMutation({
    mutationFn: (input: InvoiceCollectionInput) => apiClient.finance.invoices.confirmPayment(invoiceId, input),
    onSuccess: () => {
      sessionStorage.removeItem(storageKey)
      setPending(null); setOpen(false); setConfirmed(false); setAmount(''); setNote('')
      void client.invalidateQueries({ queryKey: ['finance'] })
      void client.invalidateQueries({ queryKey: ['dunning-queue'] })
    },
  })
  function submit() {
    setLocalError('')
    if (mutation.isPending) return
    const q = quote.data
    if (!pending && (!q || !confirmed || q.actorId !== actorId || q.organizationId !== organizationId || q.invoiceId !== invoiceId)) return
    const input = pending ?? { amount: amount || q!.maximumAmount, currency: q!.currency, paymentMethod: method,
      quoteHash: q!.quoteHash, commandKey: crypto.randomUUID(), confirmed: true as const, ...(note.trim() ? { note: note.trim() } : {}) }
    try { sessionStorage.setItem(storageKey, JSON.stringify(input)) }
    catch { setLocalError(en ? 'Unable to save the receipt command. Enable browser storage before collecting.' : 'Không thể lưu lệnh thu tiền. Vui lòng bật lưu trữ trình duyệt trước khi thu.'); return }
    setPending(input)
    mutation.mutate(input)
  }
  const rejected = mutation.error instanceof ApiError && [400, 409].includes(mutation.error.status) && mutation.error.rawCode !== 'COLLECTION_COMMAND_CONFLICT'
  if (status !== 'PENDING' && !pending) return null
  if (!open) return <Button variant="primary" size="md" onClick={() => setOpen(true)}>{en ? 'Record manual payment' : 'Ghi nhận thu tiền thủ công'}</Button>
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
    {pending ? <p>{en ? 'A receipt is awaiting confirmation. Retry this receipt to check its result.' : 'Có khoản thu đang chờ xác nhận kết quả. Gửi lại khoản thu này để kiểm tra.'} {formatMoney(pending.amount, pending.currency, locale)}</p> : <>
      {quote.isPending ? <p>{en ? 'Checking outstanding balance…' : 'Đang kiểm tra công nợ…'}</p> : null}
      {quote.error ? <p role="alert">{quote.error.message}</p> : null}
      {quote.data ? <>
        <p>{en ? 'Outstanding balance: ' : 'Còn phải thu: '}{formatMoney(quote.data.maximumAmount, quote.data.currency, locale)}</p>
        <label>{en ? 'Amount received' : 'Số tiền đã nhận'} ({quote.data.currency})
          <input inputMode="decimal" value={amount || quote.data.maximumAmount} onChange={e => setAmount(e.target.value)} disabled={mutation.isPending} />
        </label>
        <label>{en ? 'Payment method' : 'Phương thức nhận tiền'}
          <select value={method} onChange={e => setMethod(e.target.value as InvoiceCollectionInput['paymentMethod'])} disabled={mutation.isPending}>
            <option value="CASH">{en ? 'Cash' : 'Tiền mặt'}</option>
            <option value="BANK_TRANSFER_MANUAL">{en ? 'Bank transfer verified by staff' : 'Chuyển khoản đã được nhân viên kiểm tra'}</option>
          </select>
        </label>
        <label>{en ? 'Note (optional)' : 'Ghi chú (không bắt buộc)'}<textarea value={note} maxLength={1000} onChange={e => setNote(e.target.value)} /></label>
        <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{en ? 'I confirm the studio has actually received this amount.' : 'Tôi xác nhận studio đã thực nhận số tiền này.'}</label>
      </> : null}
    </>}
    {localError || mutation.error ? <p role="alert">{localError || mutation.error?.message}</p> : null}
    <Button variant="primary" size="md" onClick={submit} disabled={mutation.isPending || rejected || (!pending && (!confirmed || !quote.data))}>
      {mutation.isPending ? (en ? 'Checking…' : 'Đang xử lý…') : pending ? (en ? 'Retry this receipt' : 'Kiểm tra lại khoản thu này') : (en ? 'Record received money' : 'Ghi nhận tiền đã nhận')}
    </Button>
    {!pending || rejected ? <Button variant="secondary" size="md" onClick={() => {
      if (pending) { sessionStorage.removeItem(storageKey); setPending(null); mutation.reset(); void quote.refetch(); setConfirmed(false) }
      else setOpen(false)
    }}>{rejected ? (en ? 'Review current balance' : 'Kiểm tra lại công nợ') : (en ? 'Cancel' : 'Hủy')}</Button> : null}
  </div>
}
export function ManualInvoiceCollection(props: { invoiceId: string; organizationId: string; status: string }) {
  const { data: session } = authClient.useSession()
  if (!session?.user.id) return null
  return <CollectionForm key={`${props.organizationId}:${session.user.id}:${props.invoiceId}`} {...props} actorId={session.user.id} />
}
