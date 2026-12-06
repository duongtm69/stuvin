'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { TuitionRosterItem } from '@stuvin/finance/tuition-roster-types'
import { formatTuitionMoney } from '@/lib/tuition-roster-contract'

type Disposition = 'KEEP' | 'REDUCE' | 'CANCEL'

interface ObligationScope {
  organizationId: string
  actorId: string
  sessionId: string
}

interface CandidateRefundOption {
  id: string
  paymentId: string
  amount: string
  remainingToReverse: string
  currency: string
  reason: string | null
}

interface InvoiceObligationOptions {
  scope: ObligationScope
  invoiceId: string
  currency: string
  refunds: CandidateRefundOption[]
}

interface SavedObligationCommand {
  schemaVersion: 1
  commandKey: string
  confirmed: true
  expectedScope: ObligationScope
  refundId: string
  disposition: Disposition
  allocations: null
  reason: string
}

export function TuitionRefundObligationDialog({
  item,
  isEn,
  onClose,
  onResolved,
}: {
  item: TuitionRosterItem
  isEn: boolean
  onClose(): void
  onResolved(): void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const storageKey = `STUVIN:tuition-refund-obligation:${item.enrollmentId}`

  const [saved, setSaved] = useState<SavedObligationCommand | null>(null)
  const [ready, setReady] = useState(false)
  const [refundId, setRefundId] = useState('')
  const [disposition, setDisposition] = useState<Disposition>('REDUCE')
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const el = dialogRef.current
    const prevOverflow = document.body.style.overflow
    el?.showModal()
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    try {
      const raw = window.sessionStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw) as SavedObligationCommand
        if (parsed && parsed.schemaVersion === 1 && parsed.commandKey && parsed.refundId) {
          setSaved(parsed)
          setRefundId(parsed.refundId)
          setDisposition(parsed.disposition)
          setReason(parsed.reason)
          setConfirmed(true)
        }
      }
      setReady(true)
    } catch {
      setError(
        isEn
          ? 'Could not read saved obligation command. Reconcile before submitting again.'
          : 'Không đọc được lệnh xử lý nghĩa vụ đã lưu tại STUVIN.',
      )
    }
    return () => {
      el?.close()
      document.body.style.overflow = prevOverflow
    }
  }, [storageKey, isEn])

  const optionsQuery = useQuery({
    queryKey: ['tuition-refund-obligation-options', item.invoiceId],
    enabled: ready && !saved && Boolean(item.invoiceId),
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }): Promise<InvoiceObligationOptions> => {
      const response = await fetch(
        `/api/finance/tuition-refund-obligations/invoices/${encodeURIComponent(item.invoiceId!)}`,
        { cache: 'no-store', signal },
      )
      const body = (await response.json().catch(() => null)) as {
        data?: InvoiceObligationOptions
        error?: string
      } | null
      if (!response.ok || !body?.data) {
        throw new Error(
          body?.error ||
            (isEn
              ? 'Could not load refund obligation options at STUVIN.'
              : 'Không tải được chứng từ hoàn tiền cần đối soát tại STUVIN.'),
        )
      }
      return body.data
    },
  })

  useEffect(() => {
    if (optionsQuery.data && !saved && !refundId && optionsQuery.data.refunds.length > 0) {
      setRefundId(optionsQuery.data.refunds[0]!.id)
    }
  }, [optionsQuery.data, saved, refundId])

  async function submit() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      let command = saved
      if (!command) {
        const scope = optionsQuery.data?.scope
        if (!scope || !refundId.trim() || !reason.trim() || !confirmed) {
          throw new Error(
            isEn
              ? 'Select a refund, enter the disposition reason, and confirm.'
              : 'Vui lòng chọn khoản hoàn tiền, nhập lý do xử lý và tích xác nhận tại STUVIN.',
          )
        }
        command = {
          schemaVersion: 1,
          commandKey: window.crypto.randomUUID(),
          confirmed: true,
          expectedScope: scope,
          refundId: refundId.trim(),
          disposition,
          allocations: null,
          reason: reason.trim(),
        }
        window.sessionStorage.setItem(storageKey, JSON.stringify(command))
        setSaved(command)
      }

      const response = await fetch('/api/finance/tuition-refund-obligations/commands', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'content-type': 'application/json',
          'x-stuvin-expected-organization-id': command.expectedScope.organizationId,
          'x-stuvin-expected-actor-id': command.expectedScope.actorId,
          'x-stuvin-expected-session-id': command.expectedScope.sessionId,
        },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(15_000),
      })
      const body = (await response.json().catch(() => null)) as {
        data?: { state: 'RECORDED' }
        code?: string
        error?: string
      } | null
      if (!response.ok || body?.data?.state !== 'RECORDED') {
        if (response.status === 400 || response.status === 404) {
          window.sessionStorage.removeItem(storageKey)
          setSaved(null)
          setConfirmed(false)
        }
        throw new Error(
          body?.error ||
            (isEn
              ? 'Could not record tuition obligation disposition at STUVIN.'
              : 'Chưa thể ghi nhận xử lý nghĩa vụ học phí tại STUVIN.'),
        )
      }
      window.sessionStorage.removeItem(storageKey)
      onResolved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'STUVIN_OBLIGATION_ERROR')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={e => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      aria-labelledby="tuition-obligation-b3-title"
      className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-[var(--text-primary)] shadow-xl backdrop:bg-black/40"
    >
      <h2 id="tuition-obligation-b3-title" className="text-lg font-bold">
        {isEn ? 'Resolve tuition obligation after refund (B3)' : 'Xử lý nghĩa vụ học phí sau hoàn tiền (B3)'}
      </h2>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        {item.studentName} · {item.className}
      </p>
      {saved && (
        <p role="status" className="mt-3 text-sm text-[var(--state-warning-text)]">
          {isEn
            ? 'A saved obligation request awaits acknowledgement. Retry this same request to reconcile.'
            : 'Lệnh xử lý nghĩa vụ đã được lưu tại STUVIN và đang chờ xác nhận. Thử lại cùng lệnh để đối chiếu.'}
        </p>
      )}
      {optionsQuery.isPending && !saved && (
        <p role="status" className="mt-4 text-sm">
          {isEn ? 'Loading refund records…' : 'Đang tải chứng từ hoàn tiền…'}
        </p>
      )}
      {optionsQuery.error && !saved && (
        <p role="alert" className="mt-4 text-sm text-[var(--state-danger-text)]">
          {optionsQuery.error.message}
        </p>
      )}
      {(optionsQuery.data || saved) && (
        <form
          className="mt-4 space-y-4"
          onSubmit={e => {
            e.preventDefault()
            void submit()
          }}
        >
          <label className="block text-sm font-medium">
            {isEn ? 'Refund record to dispose' : 'Khoản hoàn tiền cần xử lý nghĩa vụ'}
            {saved ? (
              <input
                type="text"
                value={refundId}
                readOnly
                className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
              />
            ) : (
              <select
                aria-label={isEn ? 'Refund record to dispose' : 'Khoản hoàn tiền cần xử lý nghĩa vụ'}
                value={refundId}
                onChange={e => setRefundId(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
              >
                {optionsQuery.data!.refunds.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.id} · {formatTuitionMoney(r.remainingToReverse, r.currency, isEn)}
                  </option>
                ))}
              </select>
            )}
          </label>
          <label className="block text-sm font-medium">
            {isEn ? 'Obligation disposition' : 'Quyết định nghĩa vụ học phí'}
            <select
              aria-label={isEn ? 'Obligation disposition' : 'Quyết định nghĩa vụ học phí'}
              value={disposition}
              disabled={Boolean(saved)}
              onChange={e => setDisposition(e.target.value as Disposition)}
              className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
            >
              <option value="REDUCE">
                {isEn
                  ? 'REDUCE — Reduce tuition obligation (credit note)'
                  : 'REDUCE — Giảm trừ công nợ học phí tương ứng khoản hoàn'}
              </option>
              <option value="KEEP">
                {isEn
                  ? 'KEEP — Keep tuition obligation and reopen collectible balance'
                  : 'KEEP — Giữ nguyên nghĩa vụ và mở lại số dư cần thu'}
              </option>
              <option value="CANCEL">
                {isEn
                  ? 'CANCEL — Cancel enrollment and terminate obligation'
                  : 'CANCEL — Hủy ghi danh và kết thúc nghĩa vụ học phí'}
              </option>
            </select>
          </label>
          <label className="block text-sm font-medium">
            {isEn ? 'Disposition reason' : 'Lý do xử lý nghĩa vụ tại STUVIN'}
            <input
              aria-label={isEn ? 'Disposition reason' : 'Lý do xử lý nghĩa vụ tại STUVIN'}
              type="text"
              value={reason}
              readOnly={Boolean(saved)}
              onChange={e => setReason(e.target.value)}
              required
              maxLength={1000}
              className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
            />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={Boolean(saved)}
              onChange={e => setConfirmed(e.target.checked)}
              required
              className="mt-1"
            />
            <span>
              {isEn
                ? 'I confirm this STUVIN tuition obligation disposition matches the verified refund.'
                : 'Tôi xác nhận quyết định nghĩa vụ học phí STUVIN này khớp chứng từ hoàn tiền đã đối chiếu.'}
            </span>
          </label>
          {error && (
            <p role="alert" className="text-sm text-[var(--state-danger-text)]">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={!ready || busy || !confirmed || !refundId.trim() || !reason.trim()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy
              ? isEn
                ? 'Recording…'
                : 'Đang ghi nhận…'
              : saved
                ? isEn
                  ? 'Retry same request'
                  : 'Thử lại cùng lệnh'
                : isEn
                  ? 'Confirm obligation disposition'
                  : 'Xác nhận xử lý nghĩa vụ'}
          </button>
        </form>
      )}
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        disabled={busy}
        className="mt-4 rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] px-4 py-2 text-sm"
      >
        {isEn ? 'Close' : 'Đóng'}
      </button>
    </dialog>
  )
}
