'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { NetworkPassView } from '@stuvin/organization/network-pass-contract'
import { networkPurchaseExpectedHeaders, type NetworkPurchaseScope } from '@stuvin/organization/network-pass-purchase-contract'
import { networkPurchaseCurrencyPolicy } from '@stuvin/organization/network-pass-purchase-currency'
import { parseNetworkPurchasePolicyCommand, type NetworkPurchasePolicy, type NetworkPurchasePolicyCommand } from '@stuvin/organization/network-pass-purchase-policy-contract'
import { authClient } from '@/lib/auth-client'

const button = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700'
const input = 'min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white'
const say = (en: boolean, vi: string, english: string) => (en ? english : vi)
const currencies = networkPurchaseCurrencyPolicy()

interface PolicyCurrentResponse {
  issuerOrganizationId: string
  pass: {
    id: string
    version: number
    name: string
    price: string
    currency: string
    validDays: number
    credits: number | null
    status: string
    issuerState: string
    deleted: boolean
  }
  policy: NetworkPurchasePolicy | null
}

interface PendingPolicyJournal {
  schemaVersion: 1
  owner: { origin: string; issuerOrganizationId: string; actorId: string; passId: string }
  command: NetworkPurchasePolicyCommand
}

function policyStorageKey(origin: string, issuerOrganizationId: string, actorId: string, passId: string) {
  return `STUVIN:network-c3-policy:v1:${JSON.stringify([origin, issuerOrganizationId, actorId, passId])}`
}

interface Props {
  scope: { organizationId: string; actorId: string }
  sessionId: string
  pass: NetworkPassView | null
  canWrite: boolean
  enabled: boolean
  ready: boolean
  locale: string
}

export function NetworkPassC3PolicyPanel(props: Props) {
  const [origin, setOrigin] = useState<string | null>(null)
  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])
  if (!origin || !props.pass || props.pass.issuerOrganizationId !== props.scope.organizationId) return null
  return (
    <C3PolicyWorkspace
      key={JSON.stringify([origin, props.scope.organizationId, props.scope.actorId, props.sessionId, props.pass.id])}
      {...props}
      pass={props.pass}
      origin={origin}
    />
  )
}

function C3PolicyWorkspace({
  scope: identity,
  sessionId,
  origin,
  pass,
  canWrite,
  enabled,
  ready: parentReady,
  locale,
}: Omit<Props, 'pass'> & { pass: NetworkPassView; origin: string }) {
  const en = locale === 'en'
  const authority: NetworkPurchaseScope = useMemo(
    () => ({ issuerOrganizationId: identity.organizationId, actorId: identity.actorId, sessionId }),
    [identity.organizationId, identity.actorId, sessionId],
  )
  const storageKey = useMemo(
    () => policyStorageKey(origin, authority.issuerOrganizationId, authority.actorId, pass.id),
    [origin, authority.issuerOrganizationId, authority.actorId, pass.id],
  )
  const [current, setCurrent] = useState<PolicyCurrentResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState<PendingPolicyJournal | null>(null)
  const [corruptStorage, setCorruptStorage] = useState(false)
  const [revision, setRevision] = useState(0)
  const [termsId, setTermsId] = useState(`terms_${pass.id.slice(-12)}`)
  const [termsBody, setTermsBody] = useState(
    say(
      en,
      'Điều khoản mua thẻ liên studio STUVIN: Studio phát hành là đơn vị bán và thu tiền.',
      'STUVIN network pass purchase terms: The issuing studio is the seller and collects payment.',
    ),
  )
  const [confirmed, setConfirmed] = useState(false)
  const active = useRef(true)

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(storageKey)
      if (!raw) {
        setPending(null)
        return
      }
      const parsed = JSON.parse(raw) as PendingPolicyJournal
      if (
        parsed?.schemaVersion !== 1 ||
        parsed.owner?.origin !== origin ||
        parsed.owner?.issuerOrganizationId !== authority.issuerOrganizationId ||
        parsed.owner?.actorId !== authority.actorId ||
        parsed.owner?.passId !== pass.id
      ) {
        throw new Error('STUVIN_POLICY_JOURNAL_INVALID')
      }
      parseNetworkPurchasePolicyCommand(parsed.command, currencies)
      setPending(parsed)
    } catch {
      setCorruptStorage(true)
    }
  }, [storageKey, origin, authority.issuerOrganizationId, authority.actorId, pass.id])

  useEffect(() => {
    if (!enabled || !parentReady) return
    const abort = new AbortController()
    setLoading(true)
    void fetch(`/api/networks/passes/${encodeURIComponent(pass.id)}/purchase-policy`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: networkPurchaseExpectedHeaders(authority),
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20_000)]),
    })
      .then(async response => {
        const body = (await response.json().catch(() => null)) as { data?: PolicyCurrentResponse; error?: string } | null
        if (!response.ok || !body?.data) throw new Error(body?.error ?? 'STUVIN_POLICY_READ_FAILED')
        if (!abort.signal.aborted) {
          setCurrent(body.data)
          if (body.data.policy) {
            setTermsId(body.data.policy.configuration.terms.id)
            setTermsBody(body.data.policy.configuration.terms.body)
          }
          setError('')
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setError(
            say(
              en,
              'Chưa xác minh được chính sách mua thẻ mới nhất tại STUVIN.',
              'Could not verify the latest purchase policy at STUVIN.',
            ),
          )
        }
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false)
      })
    return () => abort.abort()
  }, [pass.id, authority, enabled, parentReady, revision, en])

  async function verifySession(): Promise<boolean> {
    const fresh = await authClient.getSession({ query: { disableCookieCache: true } })
    return !fresh.error && fresh.data?.user.id === authority.actorId && fresh.data?.session.id === authority.sessionId
  }

  function clearPending(expected: PendingPolicyJournal) {
    const raw = window.sessionStorage.getItem(storageKey)
    if (raw !== JSON.stringify(expected)) throw new Error('STUVIN_POLICY_JOURNAL_CHANGED')
    window.sessionStorage.removeItem(storageKey)
    setPending(null)
  }

  async function submitNewPolicy() {
    if (!canWrite || !enabled || !parentReady || busy || pending || corruptStorage || !current || !confirmed) return
    const scale = currencies.recognizedScale(current.pass.currency)
    if (scale === null) {
      setError(say(en, 'Tiền tệ của thẻ chưa nằm trong danh mục chính sách C3 STUVIN.', 'Pass currency is not supported by the STUVIN C3 registry.'))
      return
    }
    const expectedVersion = current.policy?.version ?? 0
    const nextTermsVersion = (current.policy?.configuration.terms.version ?? 0) + 1
    const zeroPrice = Number(current.pass.price) === 0
    let command: NetworkPurchasePolicyCommand
    try {
      command = parseNetworkPurchasePolicyCommand(
        {
          schemaVersion: 1,
          commandKey: crypto.randomUUID(),
          confirmed: true,
          expectedScope: authority,
          expectedVersion,
          configuration: {
            schemaVersion: 1,
            passVersion: current.pass.version,
            price: {
              currency: current.pass.currency,
              scale,
              listedAmount: current.pass.price,
              netAmount: current.pass.price,
              taxAmount: '0.0000',
              totalAmount: current.pass.price,
              tax: {
                policyId: 'stuvin_issuer_no_tax',
                policyVersion: 1,
                mode: 'NO_TAX',
                jurisdiction: 'STUVIN Studio Jurisdiction',
                reason: 'STUVIN studio direct pass policy',
                rounding: 'HALF_UP',
                components: [],
              },
            },
            benefits: {
              credits: current.pass.credits !== null ? { kind: 'LIMITED', count: current.pass.credits } : { kind: 'UNLIMITED' },
              validity: {
                startEvent: zeroPrice ? 'PURCHASE_RECORDED' : 'PAYMENT_VERIFIED',
                activationDeadline: null,
                duration: { kind: 'ELAPSED_HOURS', hours: current.pass.validDays * 24 },
              },
            },
            terms: {
              id: termsId.trim(),
              version: nextTermsVersion,
              body: termsBody.trim(),
            },
          },
        },
        currencies,
      )
    } catch {
      setError(say(en, 'Thông tin điều khoản chính sách chưa hợp lệ.', 'Policy terms configuration is invalid.'))
      return
    }

    const journal: PendingPolicyJournal = {
      schemaVersion: 1,
      owner: { origin, issuerOrganizationId: authority.issuerOrganizationId, actorId: authority.actorId, passId: pass.id },
      command,
    }
    try {
      if (window.sessionStorage.getItem(storageKey) !== null) throw new Error('STUVIN_POLICY_ALREADY_PENDING')
      window.sessionStorage.setItem(storageKey, JSON.stringify(journal))
      setPending(journal)
    } catch {
      setCorruptStorage(true)
      return
    }
    await dispatchPolicy(journal, false)
  }

  async function dispatchPolicy(journal: PendingPolicyJournal, lookup: boolean) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (!(await verifySession())) throw new Error('STUVIN_SESSION_CHANGED')
      const endpoint = lookup
        ? `/api/networks/passes/${encodeURIComponent(pass.id)}/purchase-policy/commands/${encodeURIComponent(journal.command.commandKey)}`
        : `/api/networks/passes/${encodeURIComponent(pass.id)}/purchase-policy`
      const payload = lookup ? undefined : { ...journal.command, expectedScope: authority }
      const response = await fetch(endpoint, {
        method: lookup ? 'GET' : 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...networkPurchaseExpectedHeaders(authority),
          ...(lookup ? {} : { 'content-type': 'application/json' }),
        },
        ...(lookup ? {} : { body: JSON.stringify(payload) }),
        signal: AbortSignal.timeout(20_000),
      })
      const body = (await response.json().catch(() => null)) as {
        data?: { state?: string; policy?: NetworkPurchasePolicy }
        error?: string
      } | null
      if (!response.ok || !body?.data) throw new Error(body?.error ?? `HTTP_${response.status}`)
      if (body.data.state !== 'RECORDED' || !body.data.policy) {
        setError(
          say(
            en,
            'Chưa tìm thấy kết quả đã ghi nhận cho mã chính sách này. Bạn có thể gửi lại đúng yêu cầu đã lưu.',
            'No recorded policy result was found for this key yet. You can resend the saved request.',
          ),
        )
        return
      }
      clearPending(journal)
      setConfirmed(false)
      setNotice(
        say(
          en,
          `Đã ghi nhận chính sách mua thẻ · v${body.data.policy.version}`,
          `Recorded purchase policy · v${body.data.policy.version}`,
        ),
      )
      setRevision(v => v + 1)
    } catch {
      if (active.current) {
        setError(
          say(
            en,
            'Chưa xác nhận được thay đổi chính sách STUVIN. Kiểm tra yêu cầu chính sách đã lưu trước khi thao tác tiếp.',
            'Could not confirm the STUVIN policy change. Check the saved policy request before continuing.',
          ),
        )
      }
    } finally {
      if (active.current) setBusy(false)
    }
  }

  return (
    <section
      aria-label={say(en, 'Chính sách mua thẻ của studio phát hành', 'Issuer pass purchase policy')}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">
          {say(en, 'Chính sách thương mại của studio phát hành (C3)', 'Issuer commercial purchase policy (C3)')}
        </h2>
        <button className={button} disabled={!enabled || busy} onClick={() => setRevision(v => v + 1)}>
          {say(en, 'Làm mới chính sách', 'Refresh policy')}
        </button>
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {say(
          en,
          'Chốt giá, thuế, thời điểm tính hạn và điều khoản mua thẻ tại studio phát hành. Cấu hình này chưa mở thu tiền tự động.',
          'Pin the price, tax rule, validity start event, and purchase terms at the issuing studio. This does not open automated payment capture.',
        )}
      </p>
      {corruptStorage && (
        <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">
          {say(
            en,
            'Không thể xác minh bản lưu yêu cầu chính sách trên trình duyệt. Khôi phục bộ nhớ phiên trước khi lưu chính sách mới.',
            'Could not verify the browser policy recovery journal. Restore session storage before saving a new policy.',
          )}
        </p>
      )}
      {pending && (
        <div className="space-y-3 rounded-lg border border-amber-400 p-4">
          <h3 className="font-medium">{say(en, 'Kiểm tra yêu cầu chính sách đã lưu', 'Check saved policy request')}</h3>
          <p className="text-sm">
            {say(
              en,
              'Yêu cầu chính sách giữ nguyên mã gốc qua tải lại trang hoặc đăng nhập lại. Không tự động tạo phiên bản thay thế.',
              'The policy request retains its original key across page reload or renewed sign-in. No replacement version is sent automatically.',
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button className={button} disabled={busy || corruptStorage} onClick={() => void dispatchPolicy(pending, true)}>
              {say(en, 'Kiểm tra kết quả chính sách', 'Check policy result')}
            </button>
            <button
              className={button}
              disabled={busy || !canWrite || corruptStorage}
              onClick={() => void dispatchPolicy(pending, false)}
            >
              {say(en, 'Gửi lại chính sách đã lưu', 'Resend saved policy')}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-emerald-800 dark:text-emerald-200">
          {notice}
        </p>
      )}
      {loading && !current ? (
        <p role="status" className="text-sm">
          {say(en, 'Đang tải chính sách mua thẻ…', 'Loading purchase policy…')}
        </p>
      ) : current ? (
        <div className="space-y-4">
          <p className="text-sm font-medium">
            {current.policy
              ? `${say(en, 'Chính sách hiện hành', 'Current policy')} · v${current.policy.version} · ${current.policy.configuration.price.totalAmount} ${current.policy.configuration.price.currency}`
              : say(en, 'Chưa có chính sách mua thẻ được lưu.', 'No purchase policy has been recorded yet.')}
          </p>
          <div className="space-y-3">
            <label className="block space-y-1 text-sm">
              <span>{say(en, 'Mã điều khoản chính sách', 'Policy terms identifier')}</span>
              <input
                className={input}
                value={termsId}
                maxLength={120}
                disabled={!canWrite || busy || Boolean(pending)}
                onChange={e => {
                  setTermsId(e.target.value)
                  setConfirmed(false)
                }}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span>{say(en, 'Nội dung điều khoản mua thẻ STUVIN', 'STUVIN pass purchase terms body')}</span>
              <textarea
                className={input}
                value={termsBody}
                maxLength={20000}
                disabled={!canWrite || busy || Boolean(pending)}
                onChange={e => {
                  setTermsBody(e.target.value)
                  setConfirmed(false)
                }}
              />
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-1 size-4"
                checked={confirmed}
                disabled={!canWrite || busy || Boolean(pending)}
                onChange={e => setConfirmed(e.target.checked)}
              />
              {say(
                en,
                'Tôi xác nhận chính sách giá, quyền lợi và điều khoản bán thẻ cho studio phát hành tại STUVIN.',
                'I confirm the price, benefit, and terms policy for the issuing studio at STUVIN.',
              )}
            </label>
            <button
              className={button}
              disabled={!canWrite || busy || Boolean(pending) || !confirmed || !termsId.trim() || !termsBody.trim()}
              onClick={() => void submitNewPolicy()}
            >
              {say(en, 'Lưu phiên bản chính sách mua thẻ', 'Save purchase policy version')}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
