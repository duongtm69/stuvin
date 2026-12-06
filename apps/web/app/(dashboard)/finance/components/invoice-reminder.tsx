'use client'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { ApiError, apiClient } from '@stuvin/api-client'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { authClient } from '@/lib/auth-client'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlays'

function Reminder({ invoiceId, organizationId, actorId }: { invoiceId: string; organizationId: string; actorId: string }) {
  const en = useLocale() === 'en', [open, setOpen] = useState(false), [localError, setLocalError] = useState('')
  const storageKey = `STUVIN:invoice-reminder:v1:${organizationId}:${actorId}:${invoiceId}`
  const mutation = useMutation({ mutationFn: (key: string) => apiClient.finance.invoices.remind(invoiceId, key), onSuccess: result => {
    // Keep uncertain outcomes attached to the same command until reconciled.
    if (!['UNKNOWN', 'REJECTED'].includes(result.status)) {
      try { sessionStorage.removeItem(storageKey) } catch { /* Retained replay remains safe. */ }
    }
  } })
  function submit() {
    if (mutation.isPending) return
    setLocalError('')
    try {
      const key = sessionStorage.getItem(storageKey) || crypto.randomUUID()
      sessionStorage.setItem(storageKey, key)
      mutation.mutate(key)
    } catch { setLocalError(en ? 'Unable to retain the reminder request. Check browser storage.' : 'Không thể lưu mã yêu cầu nhắc nợ. Vui lòng kiểm tra lưu trữ trình duyệt.') }
  }
  const rejected = mutation.error instanceof ApiError && [400, 403, 404, 409].includes(mutation.error.status)
  return <>
    <Button variant="secondary" onClick={() => setOpen(true)}>{en ? 'Payment reminder' : 'Nhắc thanh toán'}</Button>
    <Dialog isOpen={open} onClose={() => { if (!mutation.isPending) setOpen(false) }} title={en ? 'Queue a payment reminder' : 'Yêu cầu gửi email nhắc thanh toán'} maxWidth="md">
      <div className="space-y-4 whitespace-normal break-words text-sm">
        <p>{en ? 'The server checks the remaining balance and emails the payer recorded on this invoice. At most one reminder can be queued per invoice in 24 hours. The worker checks the debt and recipient again before sending.' : 'Hệ thống kiểm tra số dư và gửi email tới người thanh toán trên hóa đơn. Mỗi hóa đơn được nhắc tối đa một lần trong 24 giờ. Worker kiểm tra lại công nợ và người nhận trước khi gửi.'}</p>
        {mutation.data ? <p role="status">{mutation.data.message} ({mutation.data.status})</p> : null}
        {localError || mutation.error ? <p role="alert">{localError || mutation.error?.message}</p> : null}
        {!mutation.data && !rejected ? <Button disabled={mutation.isPending} onClick={submit}>{mutation.isPending ? (en ? 'Checking…' : 'Đang xử lý…') : mutation.error ? (en ? 'Check this request again' : 'Kiểm tra lại yêu cầu') : (en ? 'Confirm reminder request' : 'Xác nhận yêu cầu nhắc thanh toán')}</Button> : null}
      </div>
    </Dialog>
  </>
}
export function InvoiceReminder({ invoiceId }: { invoiceId: string }) {
  const scope = useStudioIdentity(), permissions = useStudioPermissions(), { data: session } = authClient.useSession()
  if (!scope || scope.viewerUserId !== session?.user.id || !permissions.some(value => ['*', 'finance.*', 'finance.write'].includes(value))) return null
  return <Reminder key={`${scope.organizationId}:${scope.viewerUserId}:${invoiceId}`} invoiceId={invoiceId} organizationId={scope.organizationId} actorId={scope.viewerUserId} />
}
