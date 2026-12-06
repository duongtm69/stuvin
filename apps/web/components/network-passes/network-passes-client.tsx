'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { ArrowLeft, ArrowsClockwise, Plus, ShareNetwork } from '@phosphor-icons/react'
import type { NetworkPartnerView, NetworkPassView, NetworkPassAgreementView, NetworkPassTerms, NetworkPassOperation } from '@stuvin/organization/network-pass-contract'
import { matchesScopedPermission } from '@stuvin/auth/permission-match'
import { authClient } from '@/lib/auth-client'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { NetworkPassC2Panel } from './network-pass-c2-panel'
import { NetworkPassC3PolicyPanel } from './network-pass-c3-policy-panel'
import { canReleaseRejectedCommand, commandReceipt, moneyLabel, readPending, readTerms, scopeHeaders, scopeKey, storageKey, type NetworkScope, type PendingCommand } from './client-state'

const inputClass = 'mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white'
const buttonClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium transition-colors motion-reduce:transition-none hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800'
const primaryClass = `${buttonClass} border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700 dark:border-indigo-500 dark:hover:bg-indigo-700`
const panelClass = 'rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900'
const choose = (en: boolean, vi: string, english: string) => en ? english : vi
type Agreement = NetworkPassAgreementView
type Action = { kind: 'create' } | { kind: 'invite'; pass: NetworkPassView; agreement?: Agreement } | { kind: 'decision'; pass: NetworkPassView; agreement: Agreement; operation: 'ACCEPT' | 'DECLINE' | 'REVOKE' }

class RequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}
async function request<T>(url: string, scope: NetworkScope, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...options, credentials: 'same-origin', cache: 'no-store',
    headers: { ...scopeHeaders(scope), ...options.headers }, signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) })
  const body: unknown = await response.json().catch(() => null)
  const value = body as { data?: T; error?: string; code?: string } | null
  if (!response.ok) throw new RequestError(response.status, value?.code ?? '', value?.error ?? `HTTP ${response.status}`)
  if (!value || !('data' in value)) throw new Error('STUVIN response missing data')
  return value.data as T
}
function storage(): Storage | null { try { return window.sessionStorage } catch { return null } }

export function NetworkPassesClient() {
  const locale = useLocale(), en = locale === 'en'
  const identity = useStudioIdentity(), permissions = useStudioPermissions()
  const { data: session, isPending } = authClient.useSession()
  const read = permissions.some(value => matchesScopedPermission(value, 'org.settings.read'))
  const write = permissions.some(value => matchesScopedPermission(value, 'org.settings.write'))
  if (isPending || !identity) return <p role="status" className="p-8">{choose(en, 'Đang xác minh phiên đăng nhập…', 'Checking your session…')}</p>
  if (!session || session.user.id !== identity.viewerUserId) return <p role="alert" className="p-8">{choose(en, 'Phiên đăng nhập đã thay đổi. Hãy tải lại trang.', 'Your session changed. Reload this page.')}</p>
  if (!read) return <p role="alert" className="p-8">{choose(en, 'Bạn chưa có quyền xem thẻ liên studio.', 'You do not have permission to view network passes.')}</p>
  const scope = { organizationId: identity.organizationId, actorId: identity.viewerUserId }
  return <Workspace key={`${scopeKey(scope)}:${session.session.id}`} scope={scope} sessionId={session.session.id} canWrite={write} locale={locale} />
}

function Workspace({ scope, sessionId, canWrite, locale }: { scope: NetworkScope; sessionId: string; canWrite: boolean; locale: string }) {
  const en = locale === 'en'
  const t = useCallback((vi: string, english: string) => choose(en, vi, english), [en])
  const [passes, setPasses] = useState<NetworkPassView[]>([]), [selected, setSelected] = useState('')
  const [agreements, setAgreements] = useState<Agreement[]>([]), [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [action, setAction] = useState<Action | null>(null), [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false)
  const [pending, setPending] = useState<PendingCommand | null>(null), [storageProblem, setStorageProblem] = useState(false)
  const [restored, setRestored] = useState(false), [revision, setRevision] = useState(0), [corruptPending, setCorruptPending] = useState(false)
  const [catalogReady, setCatalogReady] = useState(false)
  const active = useRef(true), inFlight = useRef(false), pendingRef = useRef<PendingCommand | null>(null)
  const scopeId = scopeKey(scope), organizationId = scope.organizationId, actorId = scope.actorId
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const describeError = useCallback((cause: unknown) => {
    if (cause instanceof RequestError) {
      if (cause.code === 'NETWORK_PASS_CONTEXT_CHANGED') { setBlocked(true); return choose(en, 'Studio hoặc tài khoản đã thay đổi. Tải lại trang trước khi thao tác.', 'Your studio or account changed. Reload before continuing.') }
      if (cause.status === 401) { setBlocked(true); return choose(en, 'Phiên đăng nhập đã hết hạn. Đăng nhập lại để tra cứu yêu cầu đã lưu.', 'Your session expired. Sign in again to check the saved request.') }
      if (cause.status === 403) return choose(en, 'Bạn hiện không có quyền thực hiện thao tác này.', 'You currently do not have permission for this action.')
      if (cause.status === 409) return choose(en, 'Thông tin hoặc trạng thái đã thay đổi. Hãy kiểm tra kết quả và tải dữ liệu mới trước khi tiếp tục.', 'The terms or status changed. Check the result and refresh before continuing.')
      if (cause.code === 'NETWORK_PASS_PRICE_PRECISION_INVALID') return choose(en, 'Số chữ số thập phân của giá chưa phù hợp với tiền tệ đã chọn.', 'The price has too many decimal places for the selected currency.')
      if (cause.code === 'NETWORK_PASS_PARTNER_INVALID') return choose(en, 'Studio đối tác không còn khả dụng. Tìm và chọn lại studio trước khi mời.', 'The partner studio is unavailable. Search and select a studio again before inviting.')
      if (cause.code === 'NETWORK_PASS_ISSUER_REVIEW_REQUIRED') return choose(en, 'Thẻ lịch sử cần được xác minh studio phát hành trước khi chia sẻ.', 'This historical pass needs issuer verification before sharing.')
      if (cause.status < 500) return choose(en, 'Thông tin chưa hợp lệ hoặc không còn khả dụng. Kiểm tra lại dữ liệu và trạng thái mới nhất.', 'The information is invalid or no longer available. Check the details and the latest status.')
    }
    return choose(en, 'Chưa kết nối được với STUVIN. Vui lòng thử lại.', 'Unable to connect to STUVIN. Please try again.')
  }, [en])

  useEffect(() => {
    const saved = storage()
    if (!saved) setStorageProblem(true)
    else try {
      const raw = saved.getItem(storageKey({ organizationId, actorId }))
      if (raw) { const value = readPending(raw, { organizationId, actorId }); pendingRef.current = value; setPending(value) }
    } catch { setCorruptPending(true) }
    setRestored(true)
  }, [organizationId, actorId])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    // The catalog response also carries server-resolved identity; validate it before rendering.
    void fetch('/api/networks/passes', { credentials: 'same-origin', cache: 'no-store', headers: scopeHeaders({ organizationId, actorId }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) })
      .then(async response => {
        const body = await response.json() as { data?: NetworkPassView[]; context?: NetworkScope; code?: string; error?: string }
        if (!response.ok) throw new RequestError(response.status, body.code ?? '', body.error ?? '')
        if (!body.context || scopeKey(body.context) !== scopeId || !Array.isArray(body.data)) throw new RequestError(409, 'NETWORK_PASS_CONTEXT_CHANGED', '')
        const rows = body.data
        if (!controller.signal.aborted) { setCatalogReady(true); setPasses(rows); setSelected(old => rows.some(row => row.id === old) ? old : rows[0]?.id ?? '') }
      }).catch(cause => { if (!controller.signal.aborted) { setCatalogReady(false); setError(describeError(cause)) } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [organizationId, actorId, scopeId, revision, describeError])

  useEffect(() => {
    if (!selected) { setAgreements([]); return }
    const controller = new AbortController()
    setAgreements([]); setDetailLoading(true)
    void request<Agreement[]>(`/api/networks/passes/${encodeURIComponent(selected)}/agreements`, { organizationId, actorId }, { signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) setAgreements(rows) })
      .catch(cause => { if (!controller.signal.aborted) setError(describeError(cause)) })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false) })
    return () => controller.abort()
  }, [selected, organizationId, actorId, revision, describeError])

  useEffect(() => {
    const refresh = () => { if (!inFlight.current) setRevision(value => value + 1) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  function persist(value: PendingCommand | null) {
    pendingRef.current = value; setPending(value)
    try {
      const saved = storage()
      if (!saved) throw new Error('STUVIN storage unavailable')
      if (value) saved.setItem(storageKey(scope), JSON.stringify(value))
      else saved.removeItem(storageKey(scope))
      setStorageProblem(false)
      return true
    } catch { setStorageProblem(true); return false }
  }
  async function verifySession() {
    const fresh = await authClient.getSession({ query: { disableCookieCache: true } })
    if (fresh.error || fresh.data?.user.id !== actorId || fresh.data?.session.id !== sessionId) throw new RequestError(401, 'UNAUTHORIZED', '')
  }
  function recorded(value: unknown, command: PendingCommand) {
    const receipt = commandReceipt(value, command)
    persist(null); setAction(null); setNotice(t('Thao tác đã được ghi nhận.', 'Your action was recorded.'))
    setSelected(receipt.passId); setRevision(value => value + 1)
  }
  async function send(command: PendingCommand, uncertainBeforeSend: boolean) {
    if (inFlight.current || blocked || !canWrite || !restored || corruptPending || !catalogReady) return
    inFlight.current = true; setBusy(true); setError(''); setNotice('')
    const saved = persist(command)
    setAction(null)
    if (!saved) { inFlight.current = false; setBusy(false); return }
    try {
      await verifySession()
      const value = await request<unknown>(command.endpoint, scope, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(command.body) })
      if (active.current) recorded(value, command)
    } catch (cause) {
      if (active.current) {
        if (cause instanceof RequestError && canReleaseRejectedCommand(cause.status, uncertainBeforeSend, cause.code)) persist(null)
        setError(describeError(cause)); setRevision(value => value + 1)
      }
    } finally { inFlight.current = false; if (active.current) setBusy(false) }
  }
  async function lookup() {
    const command = pendingRef.current
    if (!command || inFlight.current || blocked) return
    inFlight.current = true; setBusy(true); setError('')
    try {
      await verifySession()
      const result = await request<unknown>(`/api/networks/passes/commands/${encodeURIComponent(command.body.commandKey)}`, scope)
      if (active.current) recorded(result, command)
    } catch (cause) {
      if (active.current) setError(cause instanceof RequestError && cause.code === 'NETWORK_PASS_COMMAND_NOT_FOUND'
        ? t('Chưa có kết quả được ghi nhận. Bạn có thể gửi lại đúng yêu cầu đã lưu; mã yêu cầu được giữ nguyên.', 'No result has been recorded yet. You can resend the saved request with the same request key.') : describeError(cause))
    } finally { inFlight.current = false; if (active.current) setBusy(false) }
  }
  function submit(operation: NetworkPassOperation, endpoint: string, body: Record<string, unknown>, label: string) {
    if (pendingRef.current || inFlight.current) return
    const command: PendingCommand = { version: 1, scope, endpoint, operation, label: label.slice(0, 300),
      body: { ...body, commandKey: crypto.randomUUID(), confirmed: true } }
    void send(command, false)
  }
  const disabled = busy || blocked || Boolean(pending) || !restored || corruptPending || !canWrite || !catalogReady
  const pass = passes.find(row => row.id === selected)
  const dialogError = useCallback((cause: unknown) => setError(describeError(cause)), [describeError])
  return <main className="min-h-screen space-y-6 bg-slate-50/60 p-4 text-slate-900 sm:p-6 lg:p-8 dark:bg-slate-950 dark:text-slate-100">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><Link href="/memberships" className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-slate-600 hover:underline dark:text-slate-300"><ArrowLeft aria-hidden size={16} />{t('Gói tập & hội viên', 'Memberships & packs')}</Link>
        <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight"><ShareNetwork aria-hidden size={28} className="text-indigo-500" />{t('Thẻ liên studio', 'Network passes')}</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">{t('Thống nhất điều khoản với từng studio đối tác trước khi chia sẻ thẻ.', 'Agree on terms with each partner studio before sharing a pass.')}</p></div>
      <div className="flex flex-wrap gap-2"><button className={buttonClass} disabled={busy || loading} onClick={() => { setError(''); setRevision(value => value + 1) }}><ArrowsClockwise aria-hidden size={18} />{t('Làm mới', 'Refresh')}</button>
        <button className={primaryClass} disabled={disabled} onClick={() => setAction({ kind: 'create' })}><Plus aria-hidden size={18} />{t('Tạo thẻ', 'Create pass')}</button></div>
    </header>
    <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">{t('Chưa mở bán. Thỏa thuận giữa các studio chưa cấp quyền mua thẻ, đặt lịch hoặc sử dụng buổi tập.', 'Not available for sale yet. Studio agreements do not grant pass purchases, bookings or credits.')}</p>
    {error && <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">{error}{blocked && <button className={`${buttonClass} ml-3`} onClick={() => window.location.reload()}>{t('Tải lại trang', 'Reload page')}</button>}</div>}
    {notice && <p role="status" className="rounded-lg border border-emerald-300 p-4 text-sm dark:border-emerald-800">{notice}</p>}
    {storageProblem && <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">{t('Không thể cập nhật mã phục hồi trên trình duyệt. Thao tác mới chỉ được gửi khi mã đã lưu thành công. Kiểm tra quyền lưu trữ của trình duyệt rồi thử lại yêu cầu đang giữ.', 'The browser recovery record could not be updated. New actions are sent only after their recovery key is saved. Check browser storage permissions, then retry the retained request.')}</p>}
    {corruptPending && <p role="alert" className={panelClass}>{t('Yêu cầu lưu trên thiết bị không đọc được. Dừng thao tác mới và liên hệ hỗ trợ STUVIN để kiểm tra kết quả trước đó.', 'The saved request cannot be read. Pause new actions and contact STUVIN support to check the previous result.')}</p>}
    {pending && <section aria-label={t('Yêu cầu đang kiểm tra', 'Request recovery')} className={`${panelClass} space-y-3 border-amber-300 dark:border-amber-700`}>
      <h2 className="font-semibold">{t('Cần kiểm tra kết quả trước khi thao tác tiếp', 'Check the result before continuing')}</h2><p className="text-sm">{pending.label}</p>
      <p className="text-sm text-slate-600 dark:text-slate-300">{t('Yêu cầu được giữ cho đúng studio và tài khoản này. Gửi lại sử dụng cùng mã để tránh tạo trùng. Nếu vẫn chưa xác minh được kết quả, liên hệ hỗ trợ STUVIN trước khi tạo yêu cầu thay thế.', 'This request belongs to this studio and account. Resending uses the same key to prevent duplicates. If the result remains unresolved, contact STUVIN support before creating a replacement.')}</p>
      <div className="flex flex-wrap gap-2"><button className={buttonClass} disabled={busy || blocked} onClick={() => void lookup()}>{t('Kiểm tra kết quả', 'Check result')}</button><button className={buttonClass} disabled={busy || blocked || !canWrite} onClick={() => void send(pending, true)}>{t('Gửi lại yêu cầu đã lưu', 'Resend saved request')}</button></div>
    </section>}
    {loading && !passes.length ? <p role="status">{t('Đang tải thẻ…', 'Loading passes…')}</p> : !passes.length ? catalogReady ? <section className={`${panelClass} py-12 text-center`}><h2 className="text-lg font-semibold">{t('Chưa có thẻ liên studio', 'No network passes yet')}</h2><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('Tạo thẻ do studio của bạn phát hành hoặc chờ lời mời từ studio đối tác.', 'Create a pass issued by your studio, or wait for a partner invitation.')}</p></section> : <p className="text-sm">{t('Chưa tải được danh sách thẻ. Nhấn Làm mới để thử lại.', 'The pass list could not be loaded. Select Refresh to try again.')}</p> :
      <div className="grid gap-5 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2fr)]">
        <nav aria-label={t('Danh sách thẻ', 'Pass list')} className={`${panelClass} space-y-2 p-3`}>
          {passes.map(row => <button key={row.id} aria-current={row.id === selected ? 'true' : undefined} onClick={() => setSelected(row.id)} className={`w-full rounded-lg border p-4 text-left focus-visible:outline-2 focus-visible:outline-indigo-500 ${row.id === selected ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-950/40' : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800'}`}><span className="block break-words font-semibold">{row.name}</span><span className="mt-1 block text-sm text-slate-600 dark:text-slate-300">{moneyLabel(row.price, row.currency, locale)}</span><span className="mt-2 block text-xs">{row.issuerOrganizationId === organizationId ? t('Studio của bạn phát hành', 'Issued by your studio') : row.issuerReviewRequired ? t('Cần xác minh studio phát hành', 'Issuer review needed') : row.issuerOrganizationName ?? t('Nhận từ studio đối tác', 'From a partner studio')}</span></button>)}
        </nav>
        {pass && <section className={`${panelClass} space-y-5`}>
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{pass.name}</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{moneyLabel(pass.price, pass.currency, locale)} · {pass.validDays} {t('ngày', 'days')}{pass.credits !== null ? ` · ${pass.credits} ${t('buổi', 'credits')}` : ''}</p></div><span className="rounded-full border px-3 py-1 text-xs">{t('Chưa mở bán', 'Not for sale')}</span></div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('Phiên bản thẻ', 'Pass version')} {pass.version} · {pass.status === 'ACTIVE' ? t('Đang hoạt động', 'Active') : t('Không còn hoạt động', 'Unavailable')}{pass.issuerOrganizationName ? ` · ${t('Phát hành bởi', 'Issued by')} ${pass.issuerOrganizationName}` : ''}</p>
          {pass.description && <p className="whitespace-pre-wrap break-words text-sm">{pass.description}</p>}
          {pass.issuerReviewRequired ? <p className="text-sm text-amber-800 dark:text-amber-200">{t('Thẻ lịch sử cần được xác minh studio phát hành trước khi gửi lời mời.', 'This historical pass needs issuer verification before invitations can be sent.')}</p> : pass.issuerOrganizationId === organizationId && <button className={buttonClass} disabled={disabled || detailLoading || pass.status !== 'ACTIVE'} onClick={() => setAction({ kind: 'invite', pass })}>{t('Mời studio đối tác', 'Invite partner studio')}</button>}
          <h3 className="border-t border-slate-200 pt-5 font-semibold dark:border-slate-800">{t('Thỏa thuận với đối tác', 'Partner agreements')}</h3>
          {detailLoading ? <p role="status" className="text-sm">{t('Đang tải thỏa thuận…', 'Loading agreements…')}</p> : !agreements.length ? <p className="text-sm text-slate-500 dark:text-slate-400">{t('Chưa có lời mời cho thẻ này.', 'There are no invitations for this pass.')}</p> : agreements.map(agreement => {
            const issuer = agreement.issuerOrganizationId === organizationId, partner = agreement.partnerOrganizationId === organizationId
            return <article key={agreement.id} className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-700">
              <div className="flex flex-wrap justify-between gap-2"><h4 className="font-medium">{issuer ? agreement.partnerOrganizationName ?? t('Studio đối tác', 'Partner studio') : agreement.issuerOrganizationName ?? t('Studio phát hành', 'Issuing studio')}</h4><span className="rounded-full bg-slate-100 px-3 py-1 text-xs dark:bg-slate-800">{statusLabel(agreement.status, en)}</span></div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('Phiên bản', 'Version')} {agreement.version} · {t('Cập nhật', 'Updated')} {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(agreement.updatedAt))}</p>
              <details><summary className="cursor-pointer py-2 text-sm text-indigo-700 focus-visible:outline-2 dark:text-indigo-300">{t('Xem điều khoản đã gửi', 'View sent terms')}</summary><Terms terms={readTerms(agreement.termsSnapshot)} locale={locale} /></details>
              <div className="flex flex-wrap gap-2">
                {partner && agreement.status === 'INVITED' && <><button className={primaryClass} disabled={disabled} onClick={() => setAction({ kind: 'decision', pass, agreement, operation: 'ACCEPT' })}>{t('Chấp thuận', 'Accept')}</button><button className={buttonClass} disabled={disabled} onClick={() => setAction({ kind: 'decision', pass, agreement, operation: 'DECLINE' })}>{t('Từ chối', 'Decline')}</button></>}
                {((issuer && ['INVITED', 'ACCEPTED'].includes(agreement.status)) || (partner && agreement.status === 'ACCEPTED')) && <button className={buttonClass} disabled={disabled} onClick={() => setAction({ kind: 'decision', pass, agreement, operation: 'REVOKE' })}>{t('Thu hồi thỏa thuận', 'Revoke agreement')}</button>}
                {issuer && ['DECLINED', 'REVOKED'].includes(agreement.status) && <button className={buttonClass} disabled={disabled} onClick={() => setAction({ kind: 'invite', pass, agreement })}>{t('Mời lại', 'Invite again')}</button>}
              </div>
            </article>
          })}
        </section>}
      </div>}
    <NetworkPassC2Panel scope={scope} sessionId={sessionId} pass={pass ?? null} agreements={agreements} canWrite={canWrite} enabled={!blocked} ready={catalogReady && !loading && !detailLoading && !busy && !pending && !corruptPending} locale={locale} />
    <NetworkPassC3PolicyPanel scope={scope} sessionId={sessionId} pass={pass ?? null} canWrite={canWrite} enabled={!blocked} ready={catalogReady && !loading && !detailLoading && !busy && !pending && !corruptPending} locale={locale} />
    {action && <ActionDialog action={action} scope={scope} locale={locale} busy={busy} onClose={() => setAction(null)} onSubmit={submit} onError={dialogError} />}
  </main>
}

function statusLabel(value: Agreement['status'], en: boolean) {
  return ({ INVITED: choose(en, 'Đang chờ phản hồi', 'Awaiting response'), ACCEPTED: choose(en, 'Đã chấp thuận', 'Accepted'), DECLINED: choose(en, 'Đã từ chối', 'Declined'), REVOKED: choose(en, 'Đã thu hồi', 'Revoked') })[value]
}

function Terms({ terms, locale }: { terms: NetworkPassTerms | null; locale: string }) {
  const en = locale === 'en'
  const t = useCallback((vi: string, english: string) => choose(en, vi, english), [en])
  if (!terms) return <p role="alert" className="text-sm text-red-700 dark:text-red-300">{t('Không đọc được điều khoản. Hãy tải lại trước khi quyết định.', 'Unable to read the terms. Reload before deciding.')}</p>
  return <div className="mt-3 space-y-3 rounded-lg bg-slate-50 p-4 text-sm dark:bg-slate-950">
    <h3 className="break-words font-semibold">{terms.name}</h3>{terms.description && <p className="whitespace-pre-wrap break-words">{terms.description}</p>}
    <dl className="grid grid-cols-2 gap-3"><dt>{t('Giá thẻ', 'Pass price')}</dt><dd className="text-right font-medium">{moneyLabel(terms.price, terms.currency, locale)}</dd><dt>{t('Thời hạn', 'Validity')}</dt><dd className="text-right">{terms.validDays} {t('ngày', 'days')}</dd><dt>{t('Số buổi', 'Credits')}</dt><dd className="text-right">{terms.credits ?? t('Chưa cấu hình', 'Not configured')}</dd></dl>
    <p>{t('Studio phát hành nhận toàn bộ tiền bán thẻ. Việc thanh toán giữa các studio được thống nhất và thực hiện riêng.', 'The issuing studio receives all pass revenue. Settlements between studios are agreed and handled separately.')}</p>
    <p className="text-slate-600 dark:text-slate-300">{t('Chưa mở bán; chưa cấu hình lớp và dịch vụ được sử dụng. Chấp thuận điều khoản chưa kích hoạt quyền lợi cho khách hàng.', 'Not for sale yet; eligible classes and services are not configured. Accepting these terms does not activate customer benefits.')}</p>
  </div>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-sm font-medium">{label}{children}</label>
}

function ActionDialog({ action, scope, locale, busy, onClose, onSubmit, onError }: {
  action: Action; scope: NetworkScope; locale: string; busy: boolean; onClose: () => void;
  onSubmit: (operation: NetworkPassOperation, endpoint: string, body: Record<string, unknown>, label: string) => void;
  onError: (cause: unknown) => void;
}) {
  const en = locale === 'en'
  const t = useCallback((vi: string, english: string) => choose(en, vi, english), [en])
  const dialog = useRef<HTMLDialogElement>(null)
  const [confirmed, setConfirmed] = useState(false), [reason, setReason] = useState('')
  const [query, setQuery] = useState(''), [partners, setPartners] = useState<NetworkPartnerView[]>([]), [searching, setSearching] = useState(false)
  const [partner, setPartner] = useState<NetworkPartnerView | null>(null), [preview, setPreview] = useState<{ terms: NetworkPassTerms; hash: string } | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false), [localError, setLocalError] = useState('')
  const title = action.kind === 'create' ? t('Tạo thẻ liên studio', 'Create network pass') : action.kind === 'invite' ? t('Mời studio đối tác', 'Invite partner studio') : action.operation === 'ACCEPT' ? t('Chấp thuận điều khoản', 'Accept terms') : action.operation === 'DECLINE' ? t('Từ chối lời mời', 'Decline invitation') : t('Thu hồi thỏa thuận', 'Revoke agreement')
  const fixedPartnerId = action.kind === 'invite' ? action.agreement?.partnerOrganizationId : undefined
  const partnerId = fixedPartnerId ?? partner?.id
  const kind = action.kind, passId = action.kind === 'create' ? '' : action.pass.id
  const organizationId = scope.organizationId, actorId = scope.actorId
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close() }, [])
  useEffect(() => {
    if (kind !== 'invite' || fixedPartnerId || query.trim().length < 2) { setPartners([]); setSearching(false); return }
    const controller = new AbortController()
    const timeout = setTimeout(() => {
      setSearching(true); setLocalError('')
      void request<NetworkPartnerView[]>(`/api/networks/partners?q=${encodeURIComponent(query.trim())}`, { organizationId, actorId }, { signal: controller.signal })
        .then(rows => { if (!controller.signal.aborted) setPartners(rows) })
        .catch(cause => { if (!controller.signal.aborted) { onError(cause); setLocalError(t('Không tải được danh sách studio. Thử tìm lại.', 'Unable to load studios. Try searching again.')) } })
        .finally(() => { if (!controller.signal.aborted) setSearching(false) })
    }, 300)
    return () => { clearTimeout(timeout); controller.abort() }
  }, [query, fixedPartnerId, kind, organizationId, actorId, onError, t])
  useEffect(() => {
    setPreview(null); setConfirmed(false)
    if (kind !== 'invite' || !partnerId) { setPreviewLoading(false); return }
    const controller = new AbortController()
    setPreviewLoading(true); setLocalError('')
    void request<{ terms: unknown; hash: string }>(`/api/networks/passes/${encodeURIComponent(passId)}/terms?partnerOrganizationId=${encodeURIComponent(partnerId)}`, { organizationId, actorId }, { signal: controller.signal })
      .then(value => {
        const terms = readTerms(value.terms)
        if (!terms || terms.partnerOrganizationId !== partnerId || terms.passId !== passId || terms.issuerOrganizationId !== organizationId || !/^[a-f0-9]{64}$/.test(value.hash)) throw new Error('STUVIN terms response invalid')
        if (!controller.signal.aborted) setPreview({ terms, hash: value.hash })
      }).catch(cause => { if (!controller.signal.aborted) { onError(cause); setLocalError(t('Không đọc được điều khoản mới nhất. Đóng và mở lại lời mời để thử lại.', 'Unable to load the latest terms. Close and reopen this invitation to retry.')) } })
      .finally(() => { if (!controller.signal.aborted) setPreviewLoading(false) })
    return () => controller.abort()
  }, [partnerId, passId, kind, organizationId, actorId, onError, t])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !confirmed) return
    setLocalError('')
    if (action.kind === 'create') {
      const data = new FormData(event.currentTarget), name = String(data.get('name') ?? '').trim(), price = String(data.get('price') ?? '').trim()
      const currency = String(data.get('currency') ?? '').trim().toUpperCase(), validDays = Number(data.get('validDays')), rawCredits = String(data.get('credits') ?? '').trim(), credits = rawCredits ? Number(rawCredits) : null
      if (!name || !/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(price) || !/^[A-Z]{3}$/.test(currency) || !Number.isInteger(validDays) || validDays < 1 || validDays > 3660 || (credits !== null && (!Number.isInteger(credits) || credits < 1 || credits > 1000000))) { setLocalError(t('Kiểm tra tên, giá và số ngày/buổi hợp lệ.', 'Enter a valid name, price, duration and credits.')); return }
      onSubmit('CREATE_PASS', '/api/networks/passes', { name, description: String(data.get('description') ?? '').trim() || null, price, currency, validDays, credits, networkName: null }, `${title}: ${name}`)
    } else if (action.kind === 'invite') {
      if (!preview || !partnerId) return
      onSubmit('INVITE', `/api/networks/passes/${encodeURIComponent(action.pass.id)}/agreements`, { partnerOrganizationId: partnerId, expectedVersion: action.agreement?.version ?? 0, termsHash: preview.hash }, `${title}: ${action.pass.name} → ${partner?.name ?? action.agreement?.partnerOrganizationName ?? ''}`)
    } else {
      if (!readTerms(action.agreement.termsSnapshot) || (action.operation !== 'ACCEPT' && reason.trim().length < 5)) return
      onSubmit(action.operation, `/api/networks/passes/${encodeURIComponent(action.pass.id)}/agreements/${encodeURIComponent(action.agreement.id)}`, { operation: action.operation, expectedVersion: action.agreement.version, termsHash: action.agreement.termsHash, reason: action.operation === 'ACCEPT' ? null : reason.trim() }, `${title}: ${action.pass.name}`)
    }
  }
  const terms = action.kind === 'decision' ? readTerms(action.agreement.termsSnapshot) : preview?.terms ?? null
  const ready = action.kind === 'create' || (action.kind === 'invite' ? Boolean(preview) : Boolean(terms) && (action.operation === 'ACCEPT' || reason.trim().length >= 5))
  return <dialog ref={dialog} aria-labelledby="network-action-title" onCancel={event => { if (busy) event.preventDefault(); else onClose() }} className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-black/40 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
    <form onSubmit={submit} className="space-y-5 p-6"><h2 id="network-action-title" className="text-xl font-semibold">{title}</h2>
      {action.kind === 'create' ? <>
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('Studio hiện tại sẽ là studio phát hành. Giá và điều khoản của thẻ được giữ cố định sau khi tạo.', 'Your current studio will be the issuer. The price and terms remain fixed after creation.')}</p>
        <Field label={t('Tên thẻ', 'Pass name')}><input name="name" required maxLength={200} className={inputClass} /></Field>
        <Field label={t('Mô tả', 'Description')}><textarea name="description" rows={3} maxLength={2000} className={inputClass} /></Field>
        <div className="grid grid-cols-2 gap-4"><Field label={t('Giá', 'Price')}><input name="price" required inputMode="decimal" placeholder="0" aria-describedby="network-price-help" className={inputClass} /></Field><Field label={t('Mã tiền tệ', 'Currency code')}><input name="currency" required defaultValue="VND" minLength={3} maxLength={3} pattern="[A-Za-z]{3}" className={inputClass} /></Field><Field label={t('Thời hạn (ngày)', 'Validity (days)')}><input name="validDays" type="number" required defaultValue={30} min={1} max={3660} step={1} className={inputClass} /></Field><Field label={t('Số buổi (không bắt buộc)', 'Credits (optional)')}><input name="credits" type="number" min={1} max={1000000} step={1} className={inputClass} /></Field></div>
        <p id="network-price-help" className="text-xs text-slate-500 dark:text-slate-400">{t('Nhập giá không có dấu phân cách hàng nghìn; dùng dấu chấm cho phần thập phân nếu tiền tệ cho phép.', 'Enter the price without thousands separators. Use a decimal point only if the currency allows decimal amounts.')}</p>
      </> : action.kind === 'invite' ? <>
        {fixedPartnerId ? <p className="text-sm">{t('Gửi lại lời mời đến', 'Invite again:')} <strong>{action.agreement?.partnerOrganizationName ?? t('studio đối tác của thỏa thuận này', 'the partner on this agreement')}</strong></p> : <>
          <Field label={t('Tìm studio theo tên hoặc địa chỉ trang', 'Search studios by name or page address')}><input value={query} maxLength={100} onChange={event => { setQuery(event.target.value); setPartner(null); setPartners([]); setPreview(null); setSearching(event.target.value.trim().length >= 2) }} className={inputClass} autoComplete="off" /></Field>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('Nhập ít nhất 2 ký tự, sau đó chọn đúng studio.', 'Enter at least 2 characters, then choose the correct studio.')}</p>
          {searching ? <p role="status" className="text-sm">{t('Đang tìm…', 'Searching…')}</p> : query.trim().length >= 2 && !partners.length && !partner ? <p className="text-sm">{t('Không tìm thấy studio phù hợp.', 'No matching studios found.')}</p> : null}
          {partners.length > 0 && <ul className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">{partners.map(row => <li key={row.id}><button type="button" aria-pressed={partner?.id === row.id} onClick={() => { setPartner(row); setConfirmed(false) }} className={`min-h-11 w-full px-4 py-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-indigo-500 ${partner?.id === row.id ? 'bg-indigo-50 dark:bg-indigo-950' : 'hover:bg-slate-50 dark:hover:bg-slate-800'}`}><strong className="block">{row.name}</strong><span className="text-xs text-slate-500 dark:text-slate-400">{row.slug}</span></button></li>)}</ul>}
          {partner && <p className="text-sm">{t('Studio đã chọn:', 'Selected studio:')} <strong>{partner.name}</strong> · {partner.slug}</p>}
        </>}
        {previewLoading ? <p role="status" className="text-sm">{t('Đang lấy điều khoản từ STUVIN…', 'Loading terms from STUVIN…')}</p> : preview && <Terms terms={preview.terms} locale={locale} />}
      </> : <><p className="text-sm">{action.agreement.issuerOrganizationName ?? t('Studio phát hành', 'Issuing studio')} → {action.agreement.partnerOrganizationName ?? t('Studio đối tác', 'Partner studio')}</p><Terms terms={terms} locale={locale} />{action.operation !== 'ACCEPT' && <Field label={t('Lý do (ít nhất 5 ký tự)', 'Reason (at least 5 characters)')}><textarea required minLength={5} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} className={inputClass} rows={3} /></Field>}</>}
      {localError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{localError}</p>}
      <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-indigo-600" /><span>{action.kind === 'create' ? t('Tôi xác nhận studio hiện tại phát hành thẻ với thông tin trên.', 'I confirm that my studio issues this pass with the details above.') : t('Tôi đã đọc điều khoản và xác nhận thực hiện thao tác này thay mặt studio hiện tại.', 'I have read the terms and confirm this action on behalf of my current studio.')}</span></label>
      <footer className="flex flex-wrap justify-end gap-3"><button type="button" className={buttonClass} disabled={busy} onClick={onClose}>{t('Đóng', 'Close')}</button><button className={primaryClass} type="submit" disabled={busy || !confirmed || !ready}>{busy ? t('Đang kiểm tra…', 'Checking…') : title}</button></footer>
    </form>
  </dialog>
}
