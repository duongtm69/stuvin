'use client'

import { useDeferredValue, useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@stuvin/api-client'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { formatMoney } from '@/lib/money'
import { Button } from '@/components/ui/button'
import { BankReceiptApplication } from './bank-receipt-application'
import styles from './bank-receipts.module.css'

type Status = 'ALL' | 'APPLIED' | 'PARTIALLY_APPLIED' | 'UNAPPLIED' | 'REVIEW' | 'UNVERIFIED'
export function BankReceipts({ onSelectInvoice }: { onSelectInvoice: (id: string) => void }) {
  const locale = useLocale(), isEn = locale === 'en', scope = useStudioIdentity()
  const permissions = useStudioPermissions(), canWrite = permissions.some(value => ['*', 'finance.*', 'finance.write'].includes(value))
  const [applicationReceiptId, setApplicationReceiptId] = useState<string | null>(null)
  const [status, setStatus] = useState<Status>('ALL'), [search, setSearch] = useState(''), [page, setPage] = useState(1)
  const deferredSearch = useDeferredValue(search)
  const receipts = useQuery({
    queryKey: ['finance', scope?.organizationId, scope?.viewerUserId, 'bank-receipts', status, deferredSearch, page],
    queryFn: ({ signal }) => apiClient.finance.bankReceipts.list({ status, search: deferredSearch, page, pageSize: 20 }, { signal }),
    enabled: !!scope, retry: false,
  })
  const overview = useQuery({ queryKey: ['finance', scope?.organizationId, scope?.viewerUserId, 'overview'],
    queryFn: () => apiClient.finance.overview(), enabled: !!scope, retry: false })
  const labels = isEn
    ? { ALL: 'All receipts', APPLIED: 'Applied to invoice', PARTIALLY_APPLIED: 'Partially applied', UNAPPLIED: 'Not yet applied', REVIEW: 'Review required', UNVERIFIED: 'Unverified legacy data' }
    : { ALL: 'Tất cả chứng từ', APPLIED: 'Đã phân bổ vào hóa đơn', PARTIALLY_APPLIED: 'Đã phân bổ một phần', UNAPPLIED: 'Chưa phân bổ', REVIEW: 'Cần đối soát', UNVERIFIED: 'Dữ liệu cũ chưa xác thực' }
  const matchLabels: Record<string, string> = isEn
    ? { EXACT: 'Amount matched', UNDERPAID: 'Below invoice amount', OVERPAID: 'Above invoice amount', UNMATCHED: 'No matching obligation' }
    : { EXACT: 'Khớp số tiền', UNDERPAID: 'Chuyển thiếu', OVERPAID: 'Chuyển dư', UNMATCHED: 'Chưa khớp nghĩa vụ thanh toán' }
  const date = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  return <section className={styles.section} aria-labelledby="bank-receipts-title">
    <div className={styles.heading}>
      <div><h2 id="bank-receipts-title">{isEn ? 'Bank receipts' : 'Chứng từ chuyển khoản'}</h2>
        <p>{isEn ? 'Authenticated incoming bank transfers are recorded in full. Invoice matching alone does not settle an invoice.' : 'Ghi nhận toàn bộ tiền chuyển vào đã xác thực. Khớp mã hoặc số tiền chưa đồng nghĩa hóa đơn đã được thanh toán.'}</p></div>
      <Button variant="outlined" disabled={receipts.isFetching || overview.isFetching} onClick={() => { void Promise.all([receipts.refetch(), overview.refetch()]) }}>{isEn ? 'Refresh' : 'Làm mới'}</Button>
    </div>
    <div className={styles.balances} aria-live="polite">
      <h3>{isEn ? 'Unapplied bank funds — all time' : 'Tiền ngân hàng chưa phân bổ — toàn bộ thời gian'}</h3>
      {overview.isPending ? <p>{isEn ? 'Loading balances…' : 'Đang tải số dư…'}</p> : overview.error ? <p role="alert">{isEn ? 'Unable to load balances.' : 'Không thể tải số dư.'}</p> :
        <ul>{overview.data?.currencies.map(item => <li key={item.currency}><strong>{formatMoney(item.unappliedBankBalance, item.currency, locale)}</strong>
          <span>{item.unappliedBankCount} {isEn ? `unapplied receipt${item.unappliedBankCount === 1 ? '' : 's'}` : 'chứng từ chưa phân bổ'}</span>
          {item.bankReviewCount > 0 ? <span>{item.bankReviewCount} {isEn ? `${item.bankReviewCount === 1 ? 'requires' : 'require'} review; balance is unknown` : 'giao dịch cần đối soát; chưa xác định số dư'}</span> : null}</li>)}</ul>}
      <p>{isEn ? 'Held funds are included in recorded cash. They do not grant classes, credits or membership benefits until applied.' : 'Tiền này đã nằm trong tổng tiền ghi nhận. Quyền học, số lượt và quyền lợi hội viên chỉ được cấp sau khi phân bổ hợp lệ.'}</p>
    </div>
    <div className={styles.toolbar}>
      <label>{isEn ? 'Transaction or payment code' : 'Mã giao dịch hoặc mã thanh toán'}<input maxLength={100} type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1) }} /></label>
      <label>{isEn ? 'Status' : 'Trạng thái'}<select value={status} onChange={event => { setStatus(event.target.value as Status); setPage(1) }}>{(Object.keys(labels) as Status[]).map(value => <option key={value} value={value}>{labels[value]}</option>)}</select></label>
    </div>
    {receipts.data && receipts.data.legacyUnverifiedCount > 0 ? <p role="status">{isEn ? `Legacy transactions without an authenticated receipt: ${receipts.data.legacyUnverifiedCount}. These amounts have not been confirmed as received.` : `${receipts.data.legacyUnverifiedCount} giao dịch cũ chưa có chứng từ xác thực. Chưa thể xem số tiền này là tiền thực nhận đã xác nhận.`}</p> : null}
    {receipts.isPending ? <p role="status">{isEn ? 'Loading receipts…' : 'Đang tải chứng từ…'}</p> : receipts.error ? <p role="alert">{isEn ? 'Unable to load bank receipts. Refresh to try again.' : 'Không thể tải chứng từ chuyển khoản. Hãy làm mới để thử lại.'}</p> : receipts.data ? <>
      <p aria-live="polite">{receipts.data.pagination.total} {isEn ? receipts.data.pagination.total === 1 ? 'result' : 'results' : 'kết quả'}</p>
      {receipts.data.data.length === 0 ? <p>{isEn ? 'No receipts match these filters.' : 'Không có chứng từ phù hợp với bộ lọc.'}</p> : <ul className={styles.list}>{receipts.data.data.map(receipt => <li key={receipt.id}>
        <div className={styles.receiptHeading}><strong>{formatMoney(receipt.amount, receipt.currency, locale)}</strong><span className={styles.status}>{labels[receipt.status]}</span></div>
        <dl className={styles.facts}>
          <div><dt>{isEn ? 'Bank transaction' : 'Giao dịch ngân hàng'}</dt><dd>{receipt.externalTransactionId}</dd></div>
          <div><dt>{isEn ? 'Received' : 'Ngày nhận'}</dt><dd><time dateTime={receipt.receivedAt}>{date(receipt.receivedAt)}</time></dd></div>
          <div><dt>{isEn ? 'Receiving account' : 'Tài khoản nhận'}</dt><dd>{receipt.gateway || '—'}{receipt.accountSuffix ? ` · •••• ${receipt.accountSuffix}` : ''}</dd></div>
          <div><dt>{isEn ? 'Applied amount' : 'Số tiền đã phân bổ'}</dt><dd>{formatMoney(receipt.appliedAmount, receipt.currency, locale)}</dd></div>
          <div><dt>{isEn ? 'Unapplied amount' : 'Số tiền chưa phân bổ'}</dt><dd>{formatMoney(receipt.unappliedAmount, receipt.currency, locale)}</dd></div>
          <div><dt>{isEn ? 'Original matching result' : 'Kết quả khớp ban đầu'}</dt><dd>{matchLabels[receipt.originalMatch] ?? (isEn ? 'Review required' : 'Cần đối soát')}</dd></div>
          <div><dt>{isEn ? 'Payment code' : 'Mã thanh toán'}</dt><dd>{receipt.paymentCode || '—'}</dd></div>
        </dl>
        {receipt.status === 'REVIEW' ? <p role="status">{receipt.cashConfirmed
          ? (isEn ? 'Received cash is recorded; its application requires reconciliation.' : 'Tiền thực nhận đã được ghi nhận; việc phân bổ cần được đối soát.')
          : (isEn ? 'Conflicting or insufficient evidence prevents confirming this amount.' : 'Chứng từ xung đột hoặc chưa đủ bằng chứng để xác nhận số tiền này.')}</p> : null}
        {receipt.customerName ? <p>{isEn ? 'Invoice customer: ' : 'Khách hàng trên hóa đơn: '}{receipt.customerName}</p> : null}
        {receipt.recordedAt ? <p className={styles.muted}>{isEn ? 'Receipt recorded: ' : 'Thời điểm ghi chứng từ: '}{date(receipt.recordedAt)}</p> : null}
        <div className={styles.receiptActions}>
          {receipt.invoiceId ? <Button variant="outlined" onClick={() => onSelectInvoice(receipt.invoiceId!)}>{receipt.applicationCount > 0 || receipt.status === 'APPLIED' ? (isEn ? 'View invoice' : 'Xem hóa đơn') : (isEn ? 'View suggested invoice' : 'Xem hóa đơn gợi ý')}</Button> : null}
          {canWrite && receipt.bankReceiptId && receipt.cashConfirmed && receipt.currency === 'VND' && ['APPLIED', 'PARTIALLY_APPLIED', 'UNAPPLIED'].includes(receipt.status) ? <Button variant="outlined" onClick={() => setApplicationReceiptId(receipt.bankReceiptId)}>{receipt.status === 'APPLIED' ? (isEn ? 'View allocations' : 'Xem phân bổ') : (isEn ? 'Allocate received funds' : 'Phân bổ tiền đã nhận')}</Button> : null}
        </div>
      </li>)}</ul>}
      <nav className={styles.pagination} aria-label={isEn ? 'Bank receipt pages' : 'Phân trang chứng từ'}>
        <Button variant="outlined" disabled={page <= 1 || receipts.isFetching} onClick={() => setPage(value => value - 1)}>{isEn ? 'Previous' : 'Trước'}</Button>
        <span>{isEn ? 'Page' : 'Trang'} {page} / {Math.max(1, receipts.data.pagination.totalPages)}</span>
        <Button variant="outlined" disabled={page >= receipts.data.pagination.totalPages || receipts.isFetching} onClick={() => setPage(value => value + 1)}>{isEn ? 'Next' : 'Sau'}</Button>
      </nav>
    </> : null}
    <BankReceiptApplication receiptId={applicationReceiptId} onClose={() => setApplicationReceiptId(null)} onSelectInvoice={onSelectInvoice} />
  </section>
}
