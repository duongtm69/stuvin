'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale } from 'next-intl'
import Image from 'next/image'
import { z } from 'zod'
import { useQueryClient } from '@tanstack/react-query'
import { formatMoney } from '@/lib/money'
import { studioScopeHeaders } from '@/lib/studio-scope-contract'

export interface CustomerPurchaseScope { organizationId: string; viewerUserId: string; customerProfileId: string }
export interface PurchasableCreditPack { id: string; name: string; version: number; offeringPriceId: string; price?: string | undefined; currency?: string | undefined }
const Intent = z.object({
  organizationId: z.string(), viewerUserId: z.string(), customerProfileId: z.string(),
  offeringId: z.string(), offeringPriceId: z.string(), expectedOfferingVersion: z.number().int().positive(), idempotencyKey: z.string().uuid(),
  offeringName: z.string().max(200).optional(), displayAmount: z.string().max(100).optional(), displayCurrency: z.string().max(3).optional(),
}).strict()
type PurchaseIntent = z.infer<typeof Intent>
interface Receipt {
  checkoutSessionId: string; invoiceId: string; status: string; entitlementStatus: string; offeringName: string;
  totalAmount: string; outstandingAmount: string; currency: string; paymentCode: string;
  message: string; qrUrl: string | null; bankInfo: { bankCode: string; bankAccount: string; accountName: string } | null;
}
interface VerifiedPurchaseReceipt extends Receipt { commandKey: string }

async function purchaseRequest(url: string, options: RequestInit, controller = new AbortController()) {
  const timer = window.setTimeout(() => controller.abort(), 20000)
  try {
    const response = await fetch(url, { ...options, signal: controller.signal })
    return { response, result: await response.json() }
  } catch (reason) {
    if (controller.signal.aborted || reason instanceof TypeError || reason instanceof SyntaxError)
      throw new Error('Chưa xác định được kết quả. Hãy kiểm tra đơn mua hoặc gửi lại cùng yêu cầu; mã yêu cầu đã lưu sẽ được giữ nguyên.')
    throw reason
  } finally { window.clearTimeout(timer) }
}

/** Persist the exact command before sending; recovery reads never create a new purchase. */
export function CustomerCreditPackPurchase({ scope, offering, recoveryOnly = false }: { scope: CustomerPurchaseScope; offering: PurchasableCreditPack; recoveryOnly?: boolean }) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const flight = useRef(false)
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [intent, setIntent] = useState<PurchaseIntent | null>(null)
  const [receipt, setReceipt] = useState<VerifiedPurchaseReceipt | null>(null)
  const [receiptVerified, setReceiptVerified] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [canReset, setCanReset] = useState(false)
  const storageKey = 'STUVIN:customer-pack:v1:' + JSON.stringify([scope.organizationId, scope.viewerUserId, scope.customerProfileId, offering.id])
  const scopeHeaders = () => studioScopeHeaders(scope)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setReady(false)
    setIntent(null)
    setReceipt(null)
    setReceiptVerified(false)
    setError(null)
    setCanReset(false)
    try {
      const stored = localStorage.getItem(storageKey)
      if (stored) {
        if (stored.length > 5000) throw new Error('Invalid stored request')
        const parsed = Intent.parse(JSON.parse(stored))
        if (parsed.organizationId !== scope.organizationId || parsed.viewerUserId !== scope.viewerUserId || parsed.customerProfileId !== scope.customerProfileId || parsed.offeringId !== offering.id) throw new Error('Stored request scope mismatch')
        setIntent(parsed)
        const query = new URLSearchParams({ organizationId: parsed.organizationId, idempotencyKey: parsed.idempotencyKey })
        void purchaseRequest('/api/customer/package-purchases?' + query, { headers: studioScopeHeaders({ organizationId: scope.organizationId, viewerUserId: scope.viewerUserId }), cache: 'no-store' }, controller).then(({ response, result }) => {
          if (!response.ok) throw new Error(result.error || 'Không thể kiểm tra đơn mua trước.')
          if (active && result.found) { setReceipt({ ...result.data, commandKey: parsed.idempotencyKey }); setReceiptVerified(true) }
        }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Không thể kiểm tra đơn mua trước.') }).finally(() => { if (active) setReady(true) })
      } else {
        // Storage must work before a request can leave this page.
        const probe = storageKey + ':probe'
        localStorage.setItem(probe, '1')
        localStorage.removeItem(probe)
        setReady(true)
      }
    } catch { setError('Không thể lưu yêu cầu mua trên trình duyệt này. Hãy cho phép lưu trữ rồi tải lại trang để tránh mua trùng.') }
    return () => { active = false; controller.abort() }
    // The server-issued scope and offering identity define the durable command slot.
  }, [storageKey, scope.organizationId, scope.viewerUserId, scope.customerProfileId, offering.id])

  useEffect(() => { if (open && !dialog.current?.open) dialog.current?.showModal(); if (!open && dialog.current?.open) dialog.current.close() }, [open])

  useEffect(() => {
    if (open && !busy && dialog.current?.open && document.hasFocus() && !dialog.current.contains(document.activeElement)) closeButton.current?.focus()
  }, [open, busy, receipt, error])

  async function submit() {
    if (flight.current || !ready) return
    flight.current = true
    closeButton.current?.focus()
    setBusy(true); setReceiptVerified(false); setError(null); setCanReset(false)
    try {
      if (!navigator.locks) throw new Error('Trình duyệt chưa hỗ trợ khóa yêu cầu giữa các tab. Hãy cập nhật trình duyệt để mua gói an toàn.')
      await navigator.locks.request(storageKey, async () => {
      const stored = localStorage.getItem(storageKey)
      if (stored && stored.length > 5000) throw new Error('Yêu cầu đã lưu không hợp lệ. Vui lòng liên hệ studio để kiểm tra.')
      const existing = stored ? Intent.parse(JSON.parse(stored)) : null
      if (existing && (existing.organizationId !== scope.organizationId || existing.viewerUserId !== scope.viewerUserId || existing.customerProfileId !== scope.customerProfileId || existing.offeringId !== offering.id)) throw new Error('Yêu cầu đã lưu không thuộc tài khoản hoặc studio hiện tại.')
      const previousComplete = receipt && receipt.commandKey === intent?.idempotencyKey && ['COMPLETED', 'CANCELLED', 'FAILED', 'EXPIRED'].includes(receipt.status)
      const replaceCompleted = previousComplete && existing?.idempotencyKey === intent?.idempotencyKey
      const pending = existing ?? (!previousComplete ? intent : null)
      if (recoveryOnly && !pending) throw new Error('Không tìm thấy yêu cầu đã lưu. Vui lòng liên hệ studio để kiểm tra đơn mua.')
      const command = pending && !replaceCompleted ? pending : { ...scope, offeringId: offering.id, offeringPriceId: offering.offeringPriceId, expectedOfferingVersion: offering.version, idempotencyKey: crypto.randomUUID(), offeringName: offering.name, displayAmount: offering.price, displayCurrency: offering.currency }
      const serialized = JSON.stringify(command)
      localStorage.setItem(storageKey, serialized)
      if (localStorage.getItem(storageKey) !== serialized) throw new Error('Không thể lưu yêu cầu mua. Chưa gửi yêu cầu tới studio.')
      setIntent(command)
      // A completed receipt authorizes replacing only its own command. While
      // this purchase is unknown, retry must keep its persisted command.
      setReceipt(null)
      window.dispatchEvent(new Event('STUVIN:customer-pack-changed'))
      const body = { organizationId: command.organizationId, customerProfileId: command.customerProfileId, offeringId: command.offeringId, offeringPriceId: command.offeringPriceId, expectedOfferingVersion: command.expectedOfferingVersion, idempotencyKey: command.idempotencyKey }
      const { response, result } = await purchaseRequest('/api/customer/package-purchases', { method: 'POST', headers: { 'Content-Type': 'application/json', ...scopeHeaders() }, body: JSON.stringify(body) })
      if (!response.ok) {
        setCanReset(['PURCHASE_CATALOG_CHANGED', 'PRICE_NOT_FOUND', 'PLAN_CONFIGURATION_REQUIRED'].includes(result.code))
        throw new Error(result.error || 'Chưa xác định được kết quả. Hãy kiểm tra đơn mua hoặc gửi lại cùng yêu cầu.')
      }
      setReceipt({ ...result, commandKey: command.idempotencyKey })
      setReceiptVerified(true)
      void queryClient.invalidateQueries({ queryKey: ['customer-memberships'] })
      })
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Chưa xác định được kết quả. Hãy kiểm tra hoặc gửi lại cùng yêu cầu.') }
    finally { flight.current = false; setBusy(false) }
  }

  const refresh = useCallback(async () => {
    if (!intent || flight.current) return
    flight.current = true
    if (dialog.current?.contains(document.activeElement) && document.activeElement !== closeButton.current) closeButton.current?.focus()
    setBusy(true)
    try {
      const { response, result } = await purchaseRequest('/api/customer/package-purchases?' + new URLSearchParams({ organizationId: intent.organizationId, idempotencyKey: intent.idempotencyKey }), { headers: studioScopeHeaders({ organizationId: scope.organizationId, viewerUserId: scope.viewerUserId }), cache: 'no-store' })
      if (!response.ok) throw new Error(result.error || 'Không thể kiểm tra đơn mua.')
      if (result.found) { setReceipt({ ...result.data, commandKey: intent.idempotencyKey }); setReceiptVerified(true); setError(null); void queryClient.invalidateQueries({ queryKey: ['customer-memberships'] }) }
      else { setReceiptVerified(false); setError('Chưa tìm thấy đơn đã ghi nhận. Bạn có thể gửi lại cùng yêu cầu; mã yêu cầu được giữ nguyên.') }
    } catch (reason) { setReceiptVerified(false); setError(reason instanceof Error ? reason.message : 'Không thể kiểm tra đơn mua.') }
    finally { flight.current = false; setBusy(false) }
  }, [intent, scope.organizationId, scope.viewerUserId, queryClient])

  useEffect(() => {
    if (!open || !intent) return
    void refresh()
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, 10000)
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => { window.clearInterval(poll); window.removeEventListener('focus', onFocus) }
  }, [open, intent, refresh])

  async function resetRejectedIntent() {
    if (flight.current || !intent || !canReset) return
    flight.current = true; setBusy(true)
    try {
      if (!navigator.locks) throw new Error('Hãy cập nhật trình duyệt để kiểm tra yêu cầu đã lưu.')
      await navigator.locks.request(storageKey, async () => {
        const raw = localStorage.getItem(storageKey)
        const current = raw ? Intent.parse(JSON.parse(raw)) : null
        if (current && current.idempotencyKey !== intent.idempotencyKey)
          throw new Error('Một tab khác đã cập nhật yêu cầu. Vui lòng tải lại trang và kiểm tra đơn mua.')
        localStorage.removeItem(storageKey)
        if (localStorage.getItem(storageKey) !== null) throw new Error('Không thể cập nhật yêu cầu đã lưu.')
        setIntent(null); setError(null); setCanReset(false)
        window.dispatchEvent(new Event('STUVIN:customer-pack-changed'))
        void queryClient.invalidateQueries({ queryKey: ['customer-memberships'] })
      })
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không thể cập nhật yêu cầu đã lưu.') }
    finally { flight.current = false; setBusy(false) }
  }

  const terminal = receipt && ['COMPLETED', 'CANCELLED', 'FAILED', 'EXPIRED'].includes(receipt.status)
  return <>
    <button type="button" onClick={() => setOpen(true)} disabled={!ready || busy}
      className="w-full min-h-11 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-sm font-bold disabled:opacity-50">
      {!ready
        ? (isVi ? 'Đang kiểm tra...' : 'Checking...')
        : recoveryOnly || (intent && !terminal)
          ? (isVi ? 'Xem đơn mua gói' : 'View pack order')
          : terminal
            ? (isVi ? 'Mua thêm gói' : 'Buy another pack')
            : (isVi ? 'Mua gói này' : 'Buy this pack')}
    </button>
    {!ready && error ? <p role="alert" className="mt-2 text-sm text-[var(--text-secondary)]">{error}</p> : null}
    <dialog ref={dialog} aria-label={isVi ? `Mua gói ${offering.name}` : `Buy pack ${offering.name}`} onCancel={() => setOpen(false)}
      className="m-auto w-[calc(100%-2rem)] max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-6 backdrop:bg-black/60">
      <h2 className="text-lg font-bold">{receipt?.offeringName || offering.name}</h2>
      <p className="mt-2 text-sm">
        {receipt
          ? (isVi ? 'Tổng giá trị đơn: ' : 'Order total: ') + formatMoney(receipt.totalAmount, receipt.currency)
          : offering.price !== undefined && offering.currency
            ? (isVi ? 'Giá gói: ' : 'Pack price: ') + formatMoney(offering.price, offering.currency)
            : (isVi ? 'Đang lấy thông tin đơn mua đã lưu.' : 'Loading saved order details.')}
      </p>
      {terminal && !recoveryOnly && offering.currency ? (
        <p className="mt-2 text-sm">
          {isVi ? 'Giá gói mua thêm:' : 'Additional pack price:'} {formatMoney(offering.price, offering.currency)}
        </p>
      ) : null}
      {receipt ? <div className="mt-4 space-y-3 text-sm">
        <p role="status">
          {receiptVerified
            ? receipt.message
            : (isVi ? 'Chưa xác minh được trạng thái hiện tại. Vui lòng kiểm tra đơn trước khi thanh toán.' : 'Current status not yet verified. Please check the order before paying.')}
        </p>
        <p>
          {isVi ? 'Mã hóa đơn:' : 'Payment code:'} <span className="break-all font-mono">{receipt.paymentCode}</span>
        </p>
        <p>
          {receiptVerified
            ? (isVi ? 'Còn cần thanh toán' : 'Amount due')
            : (isVi ? 'Số còn thiếu được ghi nhận gần nhất' : 'Last recorded balance due')}: {formatMoney(receipt.outstandingAmount, receipt.currency)}
        </p>
        {receipt.qrUrl ? <>
          {/* The receipt contains the server-selected bank and exact VND remainder. */}
          <div className="relative mx-auto h-56 w-56 rounded-lg bg-white">
            <Image unoptimized src={receipt.qrUrl} alt={isVi ? 'Mã VietQR thanh toán gói' : 'VietQR pack payment code'} width={224} height={224} aria-hidden={!receiptVerified || busy} className={`rounded-lg ${receiptVerified && !busy ? '' : 'invisible'}`} />
            {!receiptVerified || busy ? (
              <p aria-live="off" className="absolute inset-0 flex items-center justify-center p-5 text-center text-sm text-slate-700">
                {busy
                  ? (isVi ? 'Đang kiểm tra thông tin thanh toán...' : 'Checking payment details...')
                  : (isVi ? 'Vui lòng kiểm tra đơn để hiển thị mã thanh toán.' : 'Please check the order to display the payment code.')}
              </p>
            ) : null}
          </div>
          <p className="break-all">{receipt.bankInfo?.bankCode} · {receipt.bankInfo?.bankAccount}</p>
          <p>{receipt.bankInfo?.accountName}</p>
        </> : null}
      </div> : (
        <p className="mt-3 text-sm">
          {isVi
            ? 'Gói có phí chỉ được kích hoạt sau khi khoản thu được xác nhận. Bạn có thể đóng hộp và quay lại kiểm tra đơn; nếu mất phản hồi, hãy gửi lại cùng yêu cầu đã lưu.'
            : 'Paid packs activate once payment is verified. You can close this dialog and check back later; if a request times out, resubmit the same saved request.'}
        </p>
      )}
      {error ? <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p> : null}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button ref={closeButton} type="button" onClick={() => setOpen(false)} className="min-h-11 px-4 rounded-lg border border-[var(--border-default)]">
          {isVi ? 'Đóng' : 'Close'}
        </button>
        {intent ? (
          <button type="button" disabled={busy} onClick={() => void refresh()} className="min-h-11 px-4 rounded-lg border border-[var(--border-default)]">
            {isVi ? 'Kiểm tra đơn mua' : 'Check order'}
          </button>
        ) : null}
        {canReset && !recoveryOnly ? (
          <button type="button" disabled={busy} onClick={() => void resetRejectedIntent()} className="min-h-11 px-4 rounded-lg border border-[var(--border-default)]">
            {isVi ? 'Tải lại lựa chọn' : 'Reload selection'}
          </button>
        ) : null}
        {!receipt || (terminal && !recoveryOnly) ? (
          <button type="button" disabled={busy || !ready || canReset} onClick={() => void submit()} className="min-h-11 px-4 rounded-lg bg-[var(--brand-primary)] text-white">
            {busy
              ? (isVi ? 'Đang xử lý...' : 'Processing...')
              : terminal
                ? (isVi ? 'Xác nhận mua thêm' : 'Confirm additional purchase')
                : intent
                  ? (isVi ? 'Gửi lại cùng yêu cầu' : 'Resubmit same request')
                  : (isVi ? 'Xác nhận mua gói' : 'Confirm purchase')}
          </button>
        ) : null}
      </div>
    </dialog>
  </>
}

/** Orders remain reachable when the studio archives the offering or removes its current price. */
export function CustomerPackagePurchaseRecovery({ scope, catalogIds }: { scope: CustomerPurchaseScope; catalogIds: string[] }) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [orders, setOrders] = useState<PurchaseIntent[]>([])
  const visibleIds = JSON.stringify([...catalogIds].sort())
  useEffect(() => {
    function read() {
      try {
        const visible = new Set<string>(JSON.parse(visibleIds))
        const rows: PurchaseIntent[] = []
        for (const key of Object.keys(localStorage).filter(key => key.startsWith('STUVIN:customer-pack:v1:'))) {
          const raw = localStorage.getItem(key)
          if (!raw || raw.length > 5000) continue
          let parsed
          try { parsed = Intent.safeParse(JSON.parse(raw)) } catch { continue }
          if (parsed.success && parsed.data.organizationId === scope.organizationId && parsed.data.viewerUserId === scope.viewerUserId && parsed.data.customerProfileId === scope.customerProfileId && !visible.has(parsed.data.offeringId)) rows.push(parsed.data)
        }
        setOrders(rows)
      } catch { setOrders([]) }
    }
    read()
    window.addEventListener('storage', read)
    window.addEventListener('STUVIN:customer-pack-changed', read)
    return () => { window.removeEventListener('storage', read); window.removeEventListener('STUVIN:customer-pack-changed', read) }
  }, [scope.organizationId, scope.viewerUserId, scope.customerProfileId, visibleIds])
  if (!orders.length) return null
  return <section aria-label={isVi ? 'Đơn mua gói đã lưu' : 'Saved pack orders'} className="space-y-3 rounded-2xl border border-[var(--border-default)] p-5">
    <h2 className="font-bold">{isVi ? 'Đơn mua gói đã lưu' : 'Saved pack orders'}</h2>
    <p className="text-sm text-[var(--text-secondary)]">
      {isVi
        ? 'Các gói này hiện không có trong danh sách bán. Bạn vẫn có thể kiểm tra đơn đã gửi.'
        : 'These packs are no longer listed for sale, but you can still check your submitted orders.'}
    </p>
    {orders.map(order => <div key={order.offeringId} className="space-y-2">
      <p className="text-sm">{order.offeringName || (isVi ? 'Đơn mua gói trước' : 'Previous pack order')}</p>
      <CustomerCreditPackPurchase scope={scope} recoveryOnly offering={{ id: order.offeringId, name: order.offeringName || (isVi ? 'Đơn mua gói trước' : 'Previous pack order'), version: order.expectedOfferingVersion, offeringPriceId: order.offeringPriceId, price: order.displayAmount, currency: order.displayCurrency }} />
    </div>)}
  </section>
}
