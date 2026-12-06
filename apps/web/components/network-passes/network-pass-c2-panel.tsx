'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { networkPassC2CanonicalJson, canonicalNetworkPassEligibilityTargets, readNetworkPassShareLinkDelivery, type NetworkPassEligibilityWorkspace, type NetworkPassEligibilityPreview, type NetworkPassC2CatalogKind, type NetworkPassC2CatalogPage, type NetworkPassEligibilityTarget, type NetworkPassC2CommandView, type NetworkPassShareLinkView } from '@stuvin/organization/network-pass-eligibility-contract'
import type { NetworkPassClassCatalogItem, NetworkPassC2LocationLabel } from '@stuvin/organization/network-pass-eligibility-contract'
import type { NetworkPassView, NetworkPassAgreementView } from '@stuvin/organization/network-pass-contract'
import { authClient } from '@/lib/auth-client'
import { C2ClientController, c2RenderKey, type C2ClientScope, type C2ClientIntent, type C2JournalStorage } from './c2-client-controller'
import { C2HttpError, c2Dependencies, c2PassEndpoint, c2Read, c2ScopeBody, c2WorkspaceFor, c2CatalogFor, c2PreviewFor, c2MergeLinkPage } from './c2-api'

const button = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700'
const input = 'min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white'
const equal = (a: unknown, b: unknown) => networkPassC2CanonicalJson(a) === networkPassC2CanonicalJson(b)
const say = (en: boolean, vi: string, english: string) => en ? english : vi
function classTypeLabel(type: NetworkPassClassCatalogItem['classType'], en: boolean) {
  const names = { CLASS: ['Lớp học', 'Class'], COURSE: ['Khóa học', 'Course'], SEMESTER: ['Học kỳ', 'Semester'], PRIVATE_CLASS: ['Private Class', 'Private Class'], WORKSHOP: ['Workshop', 'Workshop'] } as const
  return names[type][en ? 1 : 0]
}
const configurationStatusLabel = (status: 'CONFIRMED' | 'REVOKED', en: boolean) => status === 'CONFIRMED' ? say(en, 'Đã xác nhận', 'Confirmed') : say(en, 'Đã thu hồi', 'Revoked')
const linkStatusLabel = (status: 'PUBLISHED' | 'REVOKED', en: boolean) => status === 'PUBLISHED' ? say(en, 'Đang hiệu lực', 'Published') : say(en, 'Đã thu hồi', 'Revoked')
const browserStorage: C2JournalStorage = { getItem: key => window.sessionStorage.getItem(key), setItem: (key, value) => window.sessionStorage.setItem(key, value), removeItem: key => window.sessionStorage.removeItem(key) }
const message = (en: boolean) => say(en, 'Chưa xác minh được dữ liệu mới nhất. Làm mới hoặc kiểm tra yêu cầu đã lưu trước khi thao tác tiếp.', 'The latest state could not be verified. Refresh or check the saved request before continuing.')
interface Props { scope: { organizationId: string; actorId: string }; sessionId: string; pass: NetworkPassView | null; agreements: NetworkPassAgreementView[]; canWrite: boolean; enabled: boolean; ready: boolean; locale: string }

export function NetworkPassC2Panel(props: Props) {
  const [origin, setOrigin] = useState<string | null>(null)
  useEffect(() => { setOrigin(window.location.origin) }, [])
  return origin ? <C2Workspace key={c2RenderKey({ ...props.scope, sessionId: props.sessionId, origin })} {...props} origin={origin} /> : null
}
function C2Workspace({ scope: identity, sessionId, origin, pass, agreements, canWrite, enabled, ready: parentReady, locale }: Props & { origin: string }) {
  const en = locale === 'en', { organizationId, actorId } = identity
  const scope = useMemo(() => ({ origin, organizationId, actorId, sessionId }), [origin, organizationId, actorId, sessionId])
  const controller = useMemo(() => new C2ClientController(scope, c2Dependencies(scope, { storage: browserStorage, fetch: (...args) => fetch(...args), verifySession: async expected => {
    const fresh = await authClient.getSession({ query: { disableCookieCache: true } })
    return !fresh.error && fresh.data?.user.id === expected.actorId && fresh.data?.session.id === expected.sessionId
  } })), [scope])
  const command = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const [revision, setRevision] = useState(0)
  const [workspace, setWorkspace] = useState<{ key: string; token: object | null; value: NetworkPassEligibilityWorkspace | null; loading: boolean; error: boolean; blocked: boolean }>({ key: '', token: null, value: null, loading: false, error: false, blocked: false })
  const passId = pass?.id ?? '', passVersion = pass?.version, issuerOrganizationId = pass?.issuerOrganizationId
  const requestKey = JSON.stringify([c2RenderKey(scope), passId, passVersion])
  const readToken = useMemo(() => ({ requestKey, revision, parentReady, enabled }), [requestKey, revision, parentReady, enabled])
  const allowedPass = Boolean(pass && pass.issuerState === 'RECORDED' && !pass.issuerReviewRequired)
  const liveWorkspace = workspace.key === requestKey ? workspace.value : null
  const live = enabled && parentReady && allowedPass && Boolean(liveWorkspace) && workspace.token === readToken && !workspace.loading && !workspace.error
  const mayWrite = live && canWrite && !command.pending && !['PENDING', 'RESTORING', 'BLOCKED', 'REJECTED'].includes(command.phase)
  const canConfigure = Boolean(pass?.status === 'ACTIVE' && liveWorkspace && (liveWorkspace.binding.kind === 'ISSUER_LOCAL' || agreements.some(row => row.passId === passId && row.partnerOrganizationId === organizationId && row.status === 'ACCEPTED' && equal(liveWorkspace.binding, { kind: 'PARTNER', passVersion: pass!.version, agreementId: row.id, agreementVersion: row.version, termsHash: row.termsHash }))))
  useEffect(() => { controller.activate(); void controller.restore(); return () => controller.deactivate() }, [controller])
  useEffect(() => { controller.setAllowed(enabled && !workspace.blocked, canWrite) }, [controller, enabled, canWrite, workspace.blocked])
  useEffect(() => {
    if (!passId || !allowedPass || !enabled || !parentReady) return
    const abort = new AbortController()
    setWorkspace(old => ({ key: requestKey, token: readToken, value: old.key === requestKey ? old.value : null, loading: true, error: false, blocked: false }))
    void c2Read(`${c2PassEndpoint(passId)}/eligibility`, scope, raw => c2WorkspaceFor(raw, scope, { id: passId, version: passVersion!, issuerOrganizationId: issuerOrganizationId! }), abort.signal).then(value => { if (!abort.signal.aborted) setWorkspace({ key: requestKey, token: readToken, value, loading: false, error: false, blocked: false }) })
      .catch(cause => { if (!abort.signal.aborted) setWorkspace(old => ({ key: requestKey, token: readToken, value: old.key === requestKey ? old.value : null, loading: false, error: true,
        blocked: cause instanceof C2HttpError && [401, 403, 409].includes(cause.status) })) })
    return () => abort.abort()
  }, [passId, passVersion, issuerOrganizationId, allowedPass, enabled, requestKey, scope, organizationId, revision, readToken, parentReady])
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1)
    window.addEventListener('focus', refresh); window.addEventListener('online', refresh)
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh) }
  }, [])
  useEffect(() => { if (command.phase === 'RECORDED') setRevision(value => value + 1) }, [command.phase, command.receipt])
  const refresh = () => setRevision(value => value + 1)
  return <section aria-label={say(en, 'Phạm vi và link chia sẻ', 'Eligibility and share links')} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">{say(en, 'Phạm vi tại studio của bạn', 'Eligibility at your studio')}</h2><button className={button} onClick={refresh} disabled={!enabled || !passId}>{say(en, 'Làm mới phạm vi', 'Refresh eligibility')}</button></div>
    <p className="text-sm text-slate-600 dark:text-slate-300">{say(en, 'Mỗi studio tự chọn catalog của mình. Cấu hình này chưa cấp quyền đặt chỗ hoặc mở bán. Điều khoản hợp tác đã chấp thuận được giữ nguyên.', 'Each studio selects its own catalog. This configuration does not grant booking or checkout. Accepted partner terms remain unchanged.')}</p>
    {command.phase === 'BLOCKED' && <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">{say(en, 'Không thể xác minh hoặc dọn yêu cầu đã lưu. STUVIN đã dừng thao tác mới. Khôi phục bộ nhớ rồi tải lại; không tạo yêu cầu thay thế.', 'The saved request could not be verified or cleared. New actions are blocked. Restore storage and reload; do not create a replacement request.')}</p>}
    {command.pending && <div className="space-y-3 rounded-lg border border-amber-400 p-4"><h3 className="font-medium">{say(en, 'Kiểm tra yêu cầu đã lưu', 'Check the saved request')}</h3><p className="text-sm">{say(en, 'Yêu cầu giữ nguyên mã và phạm vi dù bạn đóng panel, tải lại hoặc đăng nhập lại. Không gửi tự động.', 'The request keeps the same key and scope across panel close, reload or renewed sign-in. It is never sent automatically.')}</p>
      <div className="flex flex-wrap gap-2"><button className={button} disabled={!live || command.phase === 'PENDING' || command.phase === 'BLOCKED'} onClick={() => void controller.recover('LOOKUP')}>{say(en, 'Kiểm tra kết quả', 'Check result')}</button><button className={button} disabled={!live || !canWrite || command.phase === 'PENDING' || command.phase === 'BLOCKED'} onClick={() => void controller.recover('REPLAY')}>{say(en, 'Gửi lại đúng yêu cầu', 'Resend saved request')}</button></div></div>}
    {command.phase === 'REJECTED' && <div className="space-y-2"><p className="text-sm">{say(en, 'Máy chủ xác nhận yêu cầu bị từ chối trước khi ghi nhận. Kiểm tra dữ liệu mới rồi chọn sửa để chuẩn bị yêu cầu mới.', 'The server confirmed this request was rejected without committing. Review the latest state, then choose Edit to prepare a new request.')}</p><button className={button} disabled={!live || !canWrite} onClick={() => controller.editRejected()}>{say(en, 'Sửa yêu cầu bị từ chối', 'Edit rejected request')}</button></div>}
    {command.error && command.phase !== 'BLOCKED' && <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">{message(en)}</p>}
    {command.phase === 'RECORDED' && <p role="status" className="text-sm text-emerald-800 dark:text-emerald-200">{say(en, 'Đã ghi nhận yêu cầu. Đang đối chiếu trạng thái hiện tại.', 'The request was recorded. Checking the current state.')}</p>}
    {!allowedPass ? <p className="text-sm">{say(en, 'Chọn thẻ có studio phát hành đã xác minh. Thao tác mới cần thẻ đang hoạt động và thỏa thuận C1 còn chấp thuận.', 'Select a pass with a verified issuer. New configuration requires an active pass and currently accepted C1 consent.')}</p> : workspace.loading ? <p role="status" className="text-sm">{say(en, 'Đang xác minh phạm vi…', 'Checking eligibility…')}</p> : workspace.error ? <p role="alert" className="text-sm">{message(en)}</p> : null}
    {/* Same-scope forms stay mounted through revalidation; cached catalog/actions are withheld. */}
    {liveWorkspace && <div style={!live ? { display: 'none' } : undefined} inert={!live}>
      <EligibilityEditor key={JSON.stringify([passId, liveWorkspace.binding])} workspace={liveWorkspace} readToken={readToken} scope={scope} en={en} enabled={live} canConfigure={canConfigure} canWrite={mayWrite} submit={intent => void controller.submit(intent)} onInvalidate={refresh} commandReceipt={command.receipt} />
    </div>}
  </section>
}

type DraftTarget = { kind: 'CLASS_SCHEDULE' | 'APPOINTMENT_SERVICE'; id: string; offeringId?: string; label: string; mode: 'ONLINE' | 'LOCATIONS'; locationIds: string[] }
const targetKey = (value: DraftTarget) => `${value.kind}:${value.id}`
function fromTarget(value: NetworkPassEligibilityTarget): DraftTarget {
  return { kind: value.kind, id: value.kind === 'CLASS_SCHEDULE' ? value.classScheduleId : value.serviceProfileId,
    ...(value.kind === 'APPOINTMENT_SERVICE' ? { offeringId: value.offeringId } : {}), label: '', mode: value.venueScope.mode,
    locationIds: value.venueScope.mode === 'LOCATIONS' ? [...value.venueScope.locationIds] : [] }
}
function targetsFromDraft(draft: DraftTarget[]) {
  return canonicalNetworkPassEligibilityTargets(draft.map(value => ({ kind: value.kind,
    ...(value.kind === 'CLASS_SCHEDULE' ? { classScheduleId: value.id } : { serviceProfileId: value.id, offeringId: value.offeringId }),
    venueScope: value.mode === 'ONLINE' ? { mode: 'ONLINE' } : { mode: 'LOCATIONS', locationIds: value.locationIds } })))
}
function EligibilityEditor({ workspace, readToken, scope, en, enabled, canConfigure, canWrite, submit, onInvalidate, commandReceipt }: { workspace: NetworkPassEligibilityWorkspace; readToken: object; scope: C2ClientScope; en: boolean; enabled: boolean; canConfigure: boolean; canWrite: boolean; submit(intent: C2ClientIntent): void; onInvalidate(): void; commandReceipt: NetworkPassC2CommandView | null }) {
  const [draft, setDraft] = useState(() => (workspace.config?.snapshot.targets ?? []).map(value => {
    const row = fromTarget(value), label = workspace.targetLabels.find(item => item.kind === row.kind && item.id === row.id)
    return { ...row, label: label?.name ?? '' }
  }))
  const [draftLocationNames, setDraftLocationNames] = useState<Record<string, string>>({})
  const savedLocations = useMemo(() => new Map<string, NetworkPassC2LocationLabel>((workspace.locationLabels ?? []).map(location => [location.id, location])), [workspace.locationLabels])
  const locationLabel = (id: string) => {
    const saved = savedLocations.get(id)
    const name = saved?.name ?? draftLocationNames[id]
    return name ? name + (saved && !saved.available ? say(en, ' (không còn khả dụng)', ' (unavailable)') : '') : say(en, 'Địa điểm không còn khả dụng', 'Location unavailable')
  }
  const [preview, setPreview] = useState<{ key: string; token: object; value: NetworkPassEligibilityPreview } | null>(null), [previewBusy, setPreviewBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false), [error, setError] = useState(false), [reason, setReason] = useState('')
  const previewAbort = useRef<AbortController | null>(null)
  useEffect(() => { setPreviewBusy(false); return () => previewAbort.current?.abort() }, [readToken])
  const expectedConfigVersion = workspace.config?.version ?? 0, expectedConfigHash = workspace.config?.scopeHash ?? null
  const draftKey = networkPassC2CanonicalJson({ draft: draft.map(value => ({ kind: value.kind, id: value.id, ...(value.offeringId ? { offeringId: value.offeringId } : {}), mode: value.mode, locationIds: value.locationIds })), expectedConfigVersion, expectedConfigHash, binding: workspace.binding })
  const currentPreview = preview?.key === draftKey && preview.token === readToken ? preview.value : null
  function edit(next: DraftTarget[]) { previewAbort.current?.abort(); setPreviewBusy(false); setDraft(next); setPreview(null); setConfirmed(false); setError(false) }
  async function checkPreview() {
    if (!canWrite || !canConfigure || previewBusy) return
    let targets: NetworkPassEligibilityTarget[]
    try { targets = targetsFromDraft(draft) } catch { setError(true); return }
    previewAbort.current?.abort(); const abort = new AbortController(); previewAbort.current = abort; setPreviewBusy(true); setError(false); setPreview(null); setConfirmed(false)
    try {
      const value = await c2Read(`${c2PassEndpoint(workspace.passId)}/eligibility/preview`, scope, raw => c2PreviewFor(raw, scope, workspace, targets), abort.signal, fetch, { schemaVersion: 1, expectedScope: c2ScopeBody(scope), expectedBinding: workspace.binding, expectedConfigVersion, expectedConfigHash, targets })
      if (!abort.signal.aborted) setPreview({ key: draftKey, token: readToken, value })
    } catch { if (!abort.signal.aborted) setError(true) }
    finally { if (!abort.signal.aborted) setPreviewBusy(false) }
  }
  function save() {
    if (!canWrite || !canConfigure || !confirmed || !currentPreview) return
    submit({ operation: 'SAVE_CONFIG', passId: workspace.passId, payload: { expectedBinding: workspace.binding, expectedConfigVersion, expectedConfigHash,
      scopeHash: currentPreview.scopeHash, catalogEvidenceHash: currentPreview.catalogEvidenceHash, targets: currentPreview.snapshot.targets } })
  }
  const add = (page: NetworkPassC2CatalogPage, index: number) => {
    const row = page.items[index]; if (!row) return
    const value: DraftTarget | null = page.kind === 'CLASS_SCHEDULE' && 'deliveryMode' in row ? { kind: page.kind, id: row.id, label: row.name, mode: row.deliveryMode === 'ONLINE' ? 'ONLINE' : 'LOCATIONS', locationIds: [] }
      : page.kind === 'APPOINTMENT_SERVICE' && 'serviceProfileId' in row ? { kind: page.kind, id: row.serviceProfileId, offeringId: row.offeringId, label: row.name, mode: 'LOCATIONS', locationIds: [] } : null
    if (value && !draft.some(old => targetKey(old) === targetKey(value)) && draft.length < 100) edit([...draft, value])
  }
  return <div className="space-y-5">
    <p className="text-sm">{!canConfigure ? say(en, 'Thỏa thuận hợp tác hiện không cho phép cấu hình mới. Bạn vẫn có thể thu hồi cấu hình hoặc link cũ của studio mình.', 'Current partner consent does not allow new configuration. You can still revoke your studio’s earlier configuration or links.') : null}</p><details className="space-y-4" open style={!canConfigure ? { display: 'none' } : undefined} inert={!canConfigure}><summary className="cursor-pointer py-2 font-medium">{say(en, 'Chọn lớp, dịch vụ và địa điểm', 'Select classes, services and locations')}</summary>
      <p className="text-sm">{say(en, 'Chọn các lớp học, khóa học, học kỳ, lớp riêng, workshop và dịch vụ được áp dụng. Mục mới cần được thêm vào phạm vi này.', 'Choose the classes, courses, semesters, private classes, workshops and appointment services included in this pass. Add new items here when needed.')}</p>
      <div className="grid gap-4 lg:grid-cols-2"><CatalogPicker kind="CLASS_SCHEDULE" workspace={workspace} readToken={readToken} scope={scope} enabled={enabled} en={en} disabled={!canWrite || draft.length >= 100} onSelect={add} /><CatalogPicker kind="APPOINTMENT_SERVICE" workspace={workspace} readToken={readToken} scope={scope} enabled={enabled} en={en} disabled={!canWrite || draft.length >= 100} onSelect={add} /></div>
      <ul className="space-y-3">{draft.map((target, index) => <li key={targetKey(target)} className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div className="flex flex-wrap items-center justify-between gap-2"><span className="break-all text-sm font-medium">{workspace.targetLabels.find(row => row.kind === target.kind && row.id === target.id)?.name || target.label || say(en, 'Mục không còn khả dụng', 'Item unavailable')}{workspace.targetLabels.some(row => row.kind === target.kind && row.id === target.id && !row.available) && <span className="ml-2">{say(en, 'Không còn khả dụng', 'Unavailable')}</span>}</span><button className={button} disabled={!canWrite} onClick={() => edit(draft.filter((_, position) => position !== index))}>{say(en, 'Bỏ chọn', 'Remove')}</button></div>
        {target.mode === 'ONLINE' ? <p className="text-sm">{say(en, 'Áp dụng cho lớp trực tuyến này.', 'Applies to this online class.')}</p> : <><p className="text-sm">{say(en, 'Chọn từng địa điểm được áp dụng:', 'Select each eligible location:')} {target.locationIds.length}/50</p><div className="flex flex-wrap gap-2">{target.locationIds.map(id => <button key={id} className={`${button} max-w-full break-all`} disabled={!canWrite} onClick={() => edit(draft.map((row, position) => position === index ? { ...row, locationIds: row.locationIds.filter(value => value !== id) } : row))}>{locationLabel(id)} ×</button>)}</div>
          <CatalogPicker kind="LOCATION" {...(target.kind === 'APPOINTMENT_SERVICE' ? { serviceProfileId: target.id } : {})} workspace={workspace} readToken={readToken} scope={scope} enabled={enabled} en={en} disabled={!canWrite || target.locationIds.length >= 50} onSelect={(page, itemIndex) => { const location = page.items[itemIndex]; if (page.kind !== 'LOCATION' || !location || !('id' in location) || target.locationIds.includes(location.id)) return; setDraftLocationNames(old => ({ ...old, [location.id]: location.name })); edit(draft.map((row, position) => position === index ? { ...row, locationIds: [...row.locationIds, location.id] } : row)) }} /></>}
      </li>)}</ul>
      {!draft.length && <p className="rounded-lg border border-amber-300 p-3 text-sm">{say(en, 'Phạm vi rỗng: không có quyền lợi và không thể phát hành link.', 'Empty eligibility: no benefits and no link publication.')}</p>}
      <button className={button} disabled={!canWrite || previewBusy} onClick={() => void checkPreview()}>{previewBusy ? say(en, 'Đang kiểm tra…', 'Checking…') : say(en, 'Kiểm tra phạm vi để xác nhận', 'Preview eligibility for confirmation')}</button>
      {error && <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">{say(en, 'Phạm vi chưa hợp lệ hoặc catalog đã thay đổi. Mỗi mục tại studio cần ít nhất một địa điểm; Trực tuyến chỉ dành cho lớp học qua mạng. Kiểm tra lại và làm mới.', 'The selection is invalid or catalog changed. Each local item needs at least one location; Online applies only to online classes. Review and refresh.')}</p>}
      {currentPreview && <div className="space-y-3 rounded-lg border border-indigo-300 p-3"><p className="text-sm">{say(en, 'Phạm vi được kiểm tra', 'Checked eligibility')}: {currentPreview.snapshot.targets.length} {say(en, 'mục', 'items')} · {say(en, 'Phiên bản mới', 'New version')} {currentPreview.snapshot.configVersion}</p><label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-4" checked={confirmed} disabled={!canWrite} onChange={event => setConfirmed(event.target.checked)} />{say(en, 'Tôi xác nhận đúng các mục và địa điểm đã chọn cho studio của mình. Thao tác không mở bán hoặc cấp quyền đặt chỗ.', 'I confirm the selected items and locations for my studio. This does not enable checkout or booking.')}</label><button className={button} disabled={!canWrite || !confirmed} onClick={save}>{say(en, 'Xác nhận và lưu phiên bản', 'Confirm and save version')}</button></div>}
    </details>
    <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700"><h3 className="font-medium">{say(en, 'Cấu hình đã ghi nhận', 'Recorded configuration')}</h3><p className="text-sm">{workspace.config ? `${configurationStatusLabel(workspace.config.status, en)} · v${workspace.config.version} · ${workspace.config.snapshot.targets.length} ${say(en, 'mục', 'items')}` : say(en, 'Chưa có cấu hình. Không áp dụng cho catalog nào.', 'No configuration. No catalog entries are eligible.')}</p>
      <label className="block space-y-1 text-sm"><span>{say(en, 'Lý do thu hồi cấu hình hoặc link (ít nhất 5 ký tự)', 'Reason for revoking configuration or a link (at least 5 characters)')}</span><textarea className={input} value={reason} maxLength={1000} disabled={!canWrite} onChange={event => setReason(event.target.value)} /></label>
      {workspace.config?.status === 'CONFIRMED' && <button className={button} disabled={!canWrite || reason.trim().length < 5} onClick={() => submit({ operation: 'REVOKE_CONFIG', passId: workspace.passId, payload: { expectedBinding: workspace.config!.snapshot.binding, expectedConfigVersion: workspace.config!.version, expectedConfigHash: workspace.config!.scopeHash, reason } })}>{say(en, 'Thu hồi cấu hình hiện tại', 'Revoke current configuration')}</button>}
    </div>
    <ShareLinks workspace={workspace} readToken={readToken} onInvalidate={onInvalidate} scope={scope} en={en} enabled={enabled} canConfigure={canConfigure} canWrite={canWrite} reason={reason} submit={submit} receipt={commandReceipt} />
  </div>
}

function CatalogPicker({ kind, serviceProfileId, workspace, readToken, scope, enabled, en, disabled, onSelect }: { kind: NetworkPassC2CatalogKind; serviceProfileId?: string; workspace: NetworkPassEligibilityWorkspace; readToken: object; scope: C2ClientScope; enabled: boolean; en: boolean; disabled: boolean; onSelect(page: NetworkPassC2CatalogPage, index: number): void }) {
  const [search, setSearch] = useState(''), [cursors, setCursors] = useState<Array<string | null>>([null])
  const [page, setPage] = useState<{ key: string; token: object | null; value: NetworkPassC2CatalogPage | null; error: boolean }>({ key: '', token: null, value: null, error: false })
  const after = cursors[cursors.length - 1] ?? null
  const key = JSON.stringify([workspace.passId, workspace.binding, c2RenderKey(scope), kind, serviceProfileId, search, after, enabled, readToken])
  useEffect(() => {
    if (!enabled) return
    const abort = new AbortController(), query = new URLSearchParams({ kind, search, limit: '50' })
    if (after) query.set('after', after); if (serviceProfileId) query.set('serviceProfileId', serviceProfileId)
    void c2Read(`${c2PassEndpoint(workspace.passId)}/eligibility/catalog?${query}`, scope, raw => c2CatalogFor(raw, scope, workspace, kind), abort.signal).then(value => { if (!abort.signal.aborted) setPage({ key, token: readToken, value, error: false }) }).catch(() => { if (!abort.signal.aborted) setPage({ key, token: readToken, value: null, error: true }) })
    return () => abort.abort()
  }, [key, workspace, workspace.passId, workspace.binding, scope, kind, serviceProfileId, search, after, enabled, readToken])
  const visible = enabled && page.key === key && page.token === readToken ? page.value : null
  return <fieldset className="min-w-0 space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700"><legend className="px-1 text-sm font-medium">{kind === 'CLASS_SCHEDULE' ? say(en, 'Lớp tại studio', 'Studio classes') : kind === 'APPOINTMENT_SERVICE' ? say(en, 'Dịch vụ Appointments', 'Appointment services') : say(en, 'Địa điểm khả dụng', 'Available locations')}</legend>
    <label className="block text-sm"><span>{say(en, 'Tìm kiếm', 'Search')}</span><input className={`${input} mt-1`} value={search} maxLength={100} disabled={!enabled} onChange={event => { setSearch(event.target.value); setCursors([null]) }} /></label>
    {!visible ? <p role={page.key === key && page.error ? 'alert' : 'status'} className="text-sm">{page.key === key && page.error ? message(en) : say(en, 'Đang tải…', 'Loading…')}</p> : <><ul className="max-h-72 space-y-2 overflow-y-auto">{visible.items.map((row, index) => <li key={'serviceProfileId' in row ? row.serviceProfileId : row.id}><button className={`${button} w-full justify-start text-left`} disabled={disabled} onClick={() => onSelect(visible, index)}><span className="min-w-0 break-words">{row.name}{'classType' in row ? ` · ${classTypeLabel(row.classType, en)}${row.isPrivate && row.classType !== 'PRIVATE_CLASS' ? ' · ' + say(en, 'Riêng tư', 'Private') : ''} · ${row.deliveryMode === 'ONLINE' ? say(en, 'Trực tuyến', 'Online') : say(en, 'Tại studio', 'In person')}${row.locationName ? ` · ${row.locationName}` : ''}` : ''}</span></button></li>)}</ul>{!visible.items.length && <p className="text-sm">{say(en, 'Không có mục phù hợp.', 'No matching items.')}</p>}<div className="flex flex-wrap gap-2"><button className={button} disabled={cursors.length <= 1 || !enabled} onClick={() => setCursors(value => value.slice(0, -1))}>{say(en, 'Trang trước', 'Previous')}</button><button className={button} disabled={!visible.nextAfter || !enabled} onClick={() => { if (visible.nextAfter) setCursors(value => [...value, visible.nextAfter]) }}>{say(en, 'Trang tiếp', 'Next')}</button></div></>}
  </fieldset>
}

function ShareLinks({ workspace, readToken, onInvalidate, scope, en, enabled, canConfigure, canWrite, reason, submit, receipt }: { workspace: NetworkPassEligibilityWorkspace; readToken: object; onInvalidate(): void; scope: C2ClientScope; en: boolean; enabled: boolean; canConfigure: boolean; canWrite: boolean; reason: string; submit(intent: C2ClientIntent): void; receipt: NetworkPassC2CommandView | null }) {
  const [delivery, setDelivery] = useState<{ key: string; sharePath: string } | null>(null), [busy, setBusy] = useState(false), [copyError, setCopyError] = useState(false)
  const copyAbort = useRef<AbortController | null>(null), allowed = useRef(enabled)
  allowed.current = enabled
  useEffect(() => { if (!enabled) { copyAbort.current?.abort(); setBusy(false) } return () => copyAbort.current?.abort() }, [enabled])
  const baseKey = networkPassC2CanonicalJson({ scope: c2ScopeBody(scope), passId: workspace.passId, binding: workspace.binding, config: workspace.config, links: workspace.links })
  const [history, setHistory] = useState<{ key: string; token: object; value: NetworkPassEligibilityWorkspace } | null>(null), [historyBusy, setHistoryBusy] = useState(false), [historyError, setHistoryError] = useState(false)
  const historyAbort = useRef<AbortController | null>(null)
  useEffect(() => { setHistoryBusy(false); return () => historyAbort.current?.abort() }, [enabled, baseKey, readToken])
  const shown = history?.key === baseKey && history.token === readToken ? history.value : workspace
  async function older() {
    if (!enabled || historyBusy || !shown.nextLinkBeforeVersion) return
    historyAbort.current?.abort(); const abort = new AbortController(); historyAbort.current = abort; setHistoryBusy(true); setHistoryError(false)
    try {
      const page = await c2Read(`${c2PassEndpoint(workspace.passId)}/eligibility?linksBeforeVersion=${shown.nextLinkBeforeVersion}`, scope,
        raw => c2WorkspaceFor(raw, scope, { id: workspace.passId, version: workspace.binding.passVersion, issuerOrganizationId: workspace.issuerOrganizationId }), abort.signal)
      if (!abort.signal.aborted) setHistory({ key: baseKey, token: readToken, value: c2MergeLinkPage(shown, page) })
    } catch { if (!abort.signal.aborted) { setHistoryError(true); onInvalidate() } }
    finally { if (!abort.signal.aborted) setHistoryBusy(false) }
  }
  const config = workspace.config, latestLinkVersion = Math.max(0, ...workspace.links.map(link => link.version))
  const linkKey = (link: NetworkPassShareLinkView) => JSON.stringify([c2RenderKey(scope), workspace.passId, workspace.binding, link.id, link.version, link.configId, link.configVersion, link.scopeHash])
  const liveLink = (link: NetworkPassShareLinkView) => enabled && canConfigure && equal(link.binding, workspace.binding) && link.status === 'PUBLISHED' && config?.status === 'CONFIRMED' && link.configId === config.id && link.configVersion === config.version && link.scopeHash === config.scopeHash && config.snapshot.targets.length > 0
  async function copy(link: NetworkPassShareLinkView) {
    if (busy || !liveLink(link)) return
    let delivered = false
    const key = linkKey(link); copyAbort.current?.abort(); const abort = new AbortController(); copyAbort.current = abort; setBusy(true); setCopyError(false); setDelivery(null)
    try {
      const value = await c2Read(`${c2PassEndpoint(workspace.passId)}/share-links/${encodeURIComponent(link.id)}/delivery`, scope, readNetworkPassShareLinkDelivery, abort.signal)
      if (!abort.signal.aborted && allowed.current) { delivered = true; setDelivery({ key, sharePath: value.sharePath }); await navigator.clipboard.writeText(new URL(value.sharePath, scope.origin).href) }
    } catch { if (!abort.signal.aborted && allowed.current) { setCopyError(true); if (!delivered) onInvalidate() } }
    finally { if (!abort.signal.aborted) setBusy(false) }
  }
  // A command delivery is never synthesized into a URL or persisted. Explicit Copy revalidates live delivery.
  return <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700"><h3 className="font-medium">{say(en, 'Link chia sẻ không niêm yết', 'Unlisted share links')}</h3><p className="text-sm">{say(en, 'Mỗi lần phát hành tạo một link riêng; link cũ không tự thu hồi. Chỉ dùng URL thực do STUVIN trả về. Trang chia sẻ không mở checkout.', 'Each publication creates a separate link; earlier links remain until revoked. Use only the URL returned by STUVIN. The shared page has no checkout.')}</p>
    <button className={button} disabled={!canWrite || !canConfigure || config?.status !== 'CONFIRMED' || !config.snapshot.targets.length} onClick={() => { if (config) submit({ operation: 'PUBLISH_LINK', passId: workspace.passId, payload: { expectedBinding: workspace.binding, configVersion: config.version, scopeHash: config.scopeHash, expectedLinkVersion: latestLinkVersion } }) }}>{say(en, 'Phát hành link mới (không niêm yết)', 'Publish a new unlisted link')}</button>
    {receipt?.receipt.operation === 'PUBLISH_LINK' && receipt.receipt.passId === workspace.passId && <p role="status" className="text-sm">{say(en, 'Đã ghi nhận phát hành. Chọn Sao chép trên link hiện tại để nhận URL từ máy chủ.', 'Publication was recorded. Select Copy on the current link to retrieve its URL from the server.')}</p>}
    <ul className="space-y-3">{shown.links.map(link => <li key={link.id} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700"><p className="text-sm">v{link.version} · {linkStatusLabel(link.status, en)} · {say(en, 'Cấu hình', 'Configuration')} v{link.configVersion}</p><div className="flex flex-wrap gap-2"><button className={button} disabled={!liveLink(link) || busy} onClick={() => void copy(link)}>{say(en, 'Sao chép link', 'Copy link')}</button><button className={button} disabled={!canWrite || link.status !== 'PUBLISHED' || reason.trim().length < 5} onClick={() => submit({ operation: 'REVOKE_LINK', passId: workspace.passId, payload: { expectedBinding: link.binding, linkId: link.id, expectedLinkVersion: link.version, reason } })}>{say(en, 'Thu hồi link này', 'Revoke this link')}</button></div>
      {delivery?.key === linkKey(link) && liveLink(link) && <label className="block text-sm"><span>{say(en, 'URL thực đã xác minh (có thể chọn và sao chép)', 'Verified URL (select and copy if needed)')}</span><input readOnly className={`${input} mt-1`} value={new URL(delivery.sharePath, scope.origin).href} onFocus={event => event.target.select()} /></label>}
    </li>)}</ul>{shown.nextLinkBeforeVersion && <button className={button} disabled={!enabled || historyBusy} onClick={() => void older()}>{say(en, 'Xem liên kết cũ hơn', 'Load older links')}</button>}{historyError && <p role="alert" className="text-sm">{message(en)}</p>}{copyError && <p role="alert" className="text-sm">{say(en, 'Chưa sao chép được. Nếu URL đã hiện, chọn và sao chép trực tiếp; nếu chưa có, làm mới trạng thái link rồi thử lại.', 'Copy did not complete. If the URL is shown, select and copy it; otherwise refresh the link state and retry.')}</p>}
  </div>
}
