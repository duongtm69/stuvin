'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { NetworkPurchaseReceipt } from '@stuvin/organization/network-pass-purchase-contract'
import type { NetworkPurchaseQuoteView } from '@stuvin/organization/network-pass-purchase-protocol'
import { networkPurchaseCurrencyPolicy } from '@stuvin/organization/network-pass-purchase-currency'
import type { NetworkPurchaseBuyerPartyPage, NetworkPurchaseBeneficiaryPartyPage, NetworkPurchasePartyOption } from '@stuvin/organization/network-pass-purchase-parties-contract'
import { authClient } from '@/lib/auth-client'
import { purchaseDependencies } from './purchase-api'
import { PurchaseClientController, purchaseExpectedHeaders, purchaseRenderKey, type PurchaseClientScope, type PurchaseJournalStorage } from './purchase-client-controller'

const button = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700'
const input = 'min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white'
const say = (en: boolean, vi: string, english: string) => (en ? english : vi)
const currencies = networkPurchaseCurrencyPolicy()
const browserLocalStorage: PurchaseJournalStorage = {
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: key => window.localStorage.removeItem(key),
}

function hasPendingPurchaseJournal(issuerOrganizationId: string): boolean {
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key && key.startsWith('STUVIN:network-purchase:v1:') && key.includes(JSON.stringify(issuerOrganizationId))) {
        return true
      }
    }
  } catch {
    return false
  }
  return false
}

export function NetworkPassC3PurchasePanel({
  token,
  pass,
  seller,
  en,
}: {
  token: string
  pass: { id: string; name: string }
  seller: { organizationId: string; name: string }
  en: boolean
}) {
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    if (hasPendingPurchaseJournal(seller.organizationId)) setOpened(true)
  }, [seller.organizationId])

  if (!opened) {
    return (
      <section aria-label={say(en, 'Đặt mua thẻ tại studio phát hành', 'Purchase pass at issuing studio')} className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {say(
            en,
            'Nếu bạn đã đăng nhập tài khoản khách hàng tại studio phát hành, bạn có thể tạo đơn đặt mua thẻ (C3) để ghi nhận hóa đơn chờ thanh toán.',
            'If you are signed in to a customer account at the issuing studio, you can create a pass purchase order (C3) to record a pending invoice.',
          )}
        </p>
        <button className={button} onClick={() => setOpened(true)}>
          {say(en, 'Mở khung đặt mua thẻ (C3)', 'Open pass purchase (C3)')}
        </button>
      </section>
    )
  }

  return <ActivePurchaseFlow token={token} pass={pass} seller={seller} en={en} />
}

function ActivePurchaseFlow({
  token,
  pass,
  seller,
  en,
}: {
  token: string
  pass: { id: string; name: string }
  seller: { organizationId: string; name: string }
  en: boolean
}) {
  const { data: session, isPending } = authClient.useSession()
  const [origin, setOrigin] = useState<string | null>(null)
  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  if (isPending || !origin) {
    return (
      <p role="status" className="text-sm">
        {say(en, 'Đang xác minh phiên khách hàng STUVIN…', 'Verifying STUVIN customer session…')}
      </p>
    )
  }
  if (!session?.user.id || !session.session.id) {
    return (
      <section aria-label={say(en, 'Đặt mua thẻ tại studio phát hành', 'Purchase pass at issuing studio')} className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <p role="alert" className="text-sm">
          {say(
            en,
            'Vui lòng đăng nhập tài khoản khách hàng tại studio phát hành trước khi lấy báo giá hoặc đặt mua thẻ.',
            'Please sign in to your customer account at the issuing studio before requesting a quote or purchasing this pass.',
          )}
        </p>
      </section>
    )
  }

  const scope: PurchaseClientScope = {
    origin,
    issuerOrganizationId: seller.organizationId,
    actorId: session.user.id,
    sessionId: session.session.id,
  }
  return <SignedBuyerPurchaseWorkspace key={purchaseRenderKey(scope)} scope={scope} token={token} pass={pass} seller={seller} en={en} />
}

function SignedBuyerPurchaseWorkspace({
  scope,
  token,
  pass,
  seller,
  en,
}: {
  scope: PurchaseClientScope
  token: string
  pass: { id: string; name: string }
  seller: { organizationId: string; name: string }
  en: boolean
}) {
  const controller = useMemo(
    () =>
      new PurchaseClientController<NetworkPurchaseReceipt>(
        scope,
        purchaseDependencies(scope, currencies, {
          storage: browserLocalStorage,
          fetch: (...args) => fetch(...args),
          verifySession: async expected => {
            const fresh = await authClient.getSession({ query: { disableCookieCache: true } })
            return !fresh.error && fresh.data?.user.id === expected.actorId && fresh.data?.session.id === expected.sessionId
          },
        }),
      ),
    [scope],
  )
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const [partyState, setPartyState] = useState<'LOADING' | 'READY' | 'ONBOARDING_REQUIRED' | 'ERROR'>('LOADING')
  const [buyers, setBuyers] = useState<NetworkPurchasePartyOption[]>([])
  const [buyerId, setBuyerId] = useState('')
  const [beneficiaries, setBeneficiaries] = useState<NetworkPurchasePartyOption[]>([])
  const [beneficiaryId, setBeneficiaryId] = useState('')
  const [quote, setQuote] = useState<NetworkPurchaseQuoteView | null>(null)
  const [quoteBusy, setQuoteBusy] = useState(false)
  const [quoteError, setQuoteError] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [onboardingConfirmed, setOnboardingConfirmed] = useState(false)
  const [onboardingBusy, setOnboardingBusy] = useState(false)
  const [onboardingError, setOnboardingError] = useState('')

  useEffect(() => {
    controller.activate()
    controller.setAllowed(true, true)
    void controller.restore()
    return () => controller.deactivate()
  }, [controller])

  useEffect(() => {
    const abort = new AbortController()
    setPartyState('LOADING')
    void fetch('/api/network-pass-purchases/parties?limit=25', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: purchaseExpectedHeaders(scope),
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20_000)]),
    })
      .then(async response => {
        const body = (await response.json().catch(() => null)) as { data?: NetworkPurchaseBuyerPartyPage } | null
        if (!response.ok || !body?.data) throw new Error('STUVIN_PARTIES_UNAVAILABLE')
        if (abort.signal.aborted) return
        if (body.data.state === 'ONBOARDING_REQUIRED') {
          setPartyState('ONBOARDING_REQUIRED')
          setBuyers([])
          setBuyerId('')
          return
        }
        setBuyers(body.data.items)
        setBuyerId(old => (body.data!.items.some(item => item.id === old) ? old : body.data!.items[0]?.id ?? ''))
        setPartyState('READY')
      })
      .catch(() => {
        if (!abort.signal.aborted) setPartyState('ERROR')
      })
    return () => abort.abort()
  }, [scope])

  useEffect(() => {
    if (partyState !== 'READY' || !buyerId) {
      setBeneficiaries([])
      setBeneficiaryId('')
      return
    }
    const abort = new AbortController()
    void fetch(`/api/network-pass-purchases/parties/${encodeURIComponent(buyerId)}/beneficiaries?limit=25`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: purchaseExpectedHeaders(scope),
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20_000)]),
    })
      .then(async response => {
        const body = (await response.json().catch(() => null)) as { data?: NetworkPurchaseBeneficiaryPartyPage } | null
        if (!response.ok || !body?.data) throw new Error('STUVIN_BENEFICIARIES_UNAVAILABLE')
        if (abort.signal.aborted) return
        setBeneficiaries(body.data.items)
        setBeneficiaryId(old => (body.data!.items.some(item => item.id === old) ? old : body.data!.items[0]?.id ?? ''))
      })
      .catch(() => {
        if (!abort.signal.aborted) setPartyState('ERROR')
      })
    return () => abort.abort()
  }, [partyState, buyerId, scope])

  async function requestQuote() {
    if (!buyerId || !beneficiaryId || quoteBusy || state.pending) return
    setQuoteBusy(true)
    setQuoteError('')
    setQuote(null)
    setAcceptedTerms(false)
    try {
      const response = await fetch('/api/network-pass-purchases/quotes', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...purchaseExpectedHeaders(scope),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          schemaVersion: 1,
          expectedScope: {
            issuerOrganizationId: scope.issuerOrganizationId,
            actorId: scope.actorId,
            sessionId: scope.sessionId,
          },
          shareToken: token,
          buyerCustomerProfileId: buyerId,
          beneficiaryCustomerProfileId: beneficiaryId,
        }),
        signal: AbortSignal.timeout(20_000),
      })
      const body = (await response.json().catch(() => null)) as { data?: NetworkPurchaseQuoteView; error?: string } | null
      if (!response.ok || !body?.data) throw new Error(body?.error ?? 'STUVIN_QUOTE_UNAVAILABLE')
      setQuote(body.data)
    } catch {
      setQuoteError(
        say(
          en,
          'Chưa tạo được báo giá mua thẻ STUVIN. Kiểm tra chính sách của studio phát hành hoặc phạm vi thẻ.',
          'Could not create a STUVIN pass purchase quote. Verify the issuer policy or pass eligibility.',
        ),
      )
    } finally {
      setQuoteBusy(false)
    }
  }

  function submitPurchase() {
    if (!quote || !acceptedTerms || state.pending || state.phase !== 'IDLE') return
    void controller.submit({
      schemaVersion: 1,
      operation: 'PURCHASE',
      quoteId: quote.snapshot.quoteId,
      expectedQuoteHash: quote.quoteHash,
      acceptedTermsHash: quote.snapshot.terms.hash,
    })
  }

  async function submitBuyerOnboarding() {
    if (!onboardingConfirmed || onboardingBusy) return
    setOnboardingBusy(true)
    setOnboardingError('')
    const storageKey = `STUVIN:network-buyer-onboarding:v1:${scope.issuerOrganizationId}:${scope.actorId}`
    let commandKey = ''
    try {
      const savedKey = window.localStorage.getItem(storageKey)
      if (savedKey && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(savedKey)) {
        commandKey = savedKey
      } else {
        commandKey = window.crypto.randomUUID()
        window.localStorage.setItem(storageKey, commandKey)
      }
      const response = await fetch('/api/network-pass-purchases/onboarding', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...purchaseExpectedHeaders(scope),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          schemaVersion: 1,
          operation: 'ACTIVATE_BUYER_PROFILE',
          commandKey,
          confirmed: true,
          expectedScope: {
            issuerOrganizationId: scope.issuerOrganizationId,
            actorId: scope.actorId,
            sessionId: scope.sessionId,
          },
        }),
        signal: AbortSignal.timeout(20_000),
      })
      const body = (await response.json().catch(() => null)) as {
        data?: { state: 'READY'; receipt: { buyer: NetworkPurchasePartyOption } }
        error?: string
      } | null
      if (!response.ok || !body?.data?.receipt?.buyer) {
        throw new Error(body?.error ?? 'STUVIN_ONBOARDING_FAILED')
      }
      window.localStorage.removeItem(storageKey)
      const createdBuyer = body.data.receipt.buyer
      setBuyers([createdBuyer])
      setBuyerId(createdBuyer.id)
      setPartyState('READY')
    } catch {
      setOnboardingError(
        say(
          en,
          'Chưa kích hoạt được hồ sơ khách hàng tại studio phát hành STUVIN. Bạn có thể bấm lại để đối chiếu yêu cầu đã lưu.',
          'Could not activate your customer profile at the STUVIN issuing studio. Click again to reconcile your saved request.',
        ),
      )
    } finally {
      setOnboardingBusy(false)
    }
  }

  return (
    <section
      aria-label={say(en, 'Đặt mua thẻ tại studio phát hành', 'Purchase pass at issuing studio')}
      className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800"
    >
      <h2 className="font-semibold">
        {say(en, 'Đặt mua thẻ liên studio (C3)', 'Network pass purchase order (C3)')}
      </h2>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {say(
          en,
          `Đơn mua được ghi nhận tại ${seller.name} cho thẻ ${pass.name}. Ghi nhận đơn chỉ tạo hóa đơn chờ thanh toán; chưa xác nhận tiền và chưa kích hoạt thẻ.`,
          `The purchase order is recorded at ${seller.name} for ${pass.name}. Recording an order only creates a pending invoice; payment is not verified and the pass is not activated yet.`,
        )}
      </p>

      {state.phase === 'BLOCKED' && (
        <div role="alert" className="space-y-2 rounded-lg border border-amber-400 p-3 text-sm">
          <p>
            {say(
              en,
              'Đang có khóa trình duyệt khác hoặc chưa đọc được nhật ký yêu cầu mua thẻ. STUVIN đã chặn tạo yêu cầu mới.',
              'Another browser tab holds the purchase lock or the purchase journal could not be verified. STUVIN blocked new purchase requests.',
            )}
          </p>
          {state.error === 'STUVIN_JOURNAL_IN_USE' && (
            <button className={button} onClick={() => void controller.resync()}>
              {say(en, 'Đồng bộ lại trạng thái khóa', 'Resync lock state')}
            </button>
          )}
        </div>
      )}

      {state.pending && (
        <div className="space-y-3 rounded-lg border border-amber-400 p-4">
          <h3 className="font-medium">{say(en, 'Kiểm tra yêu cầu mua thẻ đã lưu', 'Check saved purchase request')}</h3>
          <p className="text-sm">
            {say(
              en,
              'Yêu cầu mua thẻ giữ nguyên mã lệnh và báo giá qua tải lại trang hoặc đăng nhập lại. Không tự động gửi yêu cầu mới.',
              'The purchase request preserves its command key and quote across reload or renewed sign-in. No new request is sent automatically.',
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className={button}
              disabled={state.phase === 'PENDING' || state.phase === 'BLOCKED'}
              onClick={() => void controller.recover('LOOKUP')}
            >
              {say(en, 'Kiểm tra kết quả mua thẻ', 'Check purchase result')}
            </button>
            <button
              className={button}
              disabled={state.phase === 'PENDING' || state.phase === 'BLOCKED'}
              onClick={() => void controller.recover('REPLAY')}
            >
              {say(en, 'Gửi lại yêu cầu mua thẻ', 'Resend purchase request')}
            </button>
          </div>
        </div>
      )}

      {state.error && state.phase !== 'BLOCKED' && (
        <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">
          {say(
            en,
            'Chưa xác nhận được phản hồi mua thẻ. Vui lòng kiểm tra kết quả yêu cầu đã lưu.',
            'Could not confirm the purchase response. Please check the saved purchase request result.',
          )}
        </p>
      )}

      {state.phase === 'RECORDED' && state.receipt && (
        <div role="status" className="space-y-2 rounded-lg border border-emerald-400 p-4 text-sm">
          <h3 className="font-semibold">
            {say(en, 'Đã ghi nhận đơn đặt mua thẻ (chờ thanh toán)', 'Purchase order recorded (awaiting payment)')}
          </h3>
          <p>
            {say(en, 'Mã hóa đơn', 'Invoice ID')}: {state.receipt.invoice.id} · {state.receipt.invoice.amount}{' '}
            {state.receipt.invoice.currency} · {say(en, 'Trạng thái hóa đơn', 'Invoice status')}: {state.receipt.invoice.status}
          </p>
          <p>
            {say(
              en,
              'Trạng thái thanh toán: Chưa xác minh tiền · Quyền sử dụng thẻ: Chưa kích hoạt',
              'Payment status: Not verified · Pass entitlement: Not activated',
            )}
          </p>
        </div>
      )}

      {partyState === 'LOADING' ? (
        <p role="status" className="text-sm">
          {say(en, 'Đang kiểm tra hồ sơ khách hàng tại studio phát hành…', 'Checking customer profile at issuing studio…')}
        </p>
      ) : partyState === 'ONBOARDING_REQUIRED' ? (
        <div className="space-y-3 rounded-lg border border-amber-400 p-3 text-sm">
          <p role="alert" className="text-amber-800 dark:text-amber-200">
            {say(
              en,
              'Tài khoản của bạn chưa có hồ sơ khách hàng Portal đang hoạt động tại studio phát hành. Vui lòng kích hoạt hồ sơ tại studio phát hành trước khi mua thẻ.',
              'Your account does not have an active customer Portal profile at the issuing studio yet. Activate your profile at the issuing studio before purchasing.',
            )}
          </p>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-4"
              checked={onboardingConfirmed}
              disabled={onboardingBusy}
              onChange={e => setOnboardingConfirmed(e.target.checked)}
            />
            {say(
              en,
              `Tôi đồng ý tạo và kích hoạt hồ sơ khách hàng Portal tại ${seller.name} trên hệ thống STUVIN.`,
              `I agree to create and activate my customer Portal profile at ${seller.name} on STUVIN.`,
            )}
          </label>
          {onboardingError && (
            <p role="alert" className="text-amber-800 dark:text-amber-200">
              {onboardingError}
            </p>
          )}
          <button
            className={button}
            disabled={!onboardingConfirmed || onboardingBusy}
            onClick={() => void submitBuyerOnboarding()}
          >
            {onboardingBusy
              ? say(en, 'Đang kích hoạt hồ sơ…', 'Activating profile…')
              : say(en, 'Kích hoạt hồ sơ mua thẻ tại studio phát hành', 'Activate buyer profile at issuing studio')}
          </button>
        </div>
      ) : partyState === 'ERROR' ? (
        <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">
          {say(
            en,
            'Chưa xác minh được hồ sơ khách hàng tại studio phát hành STUVIN.',
            'Could not verify customer profiles at the STUVIN issuing studio.',
          )}
        </p>
      ) : !state.pending && state.phase !== 'RECORDED' ? (
        <div className="space-y-3">
          <label className="block space-y-1 text-sm">
            <span>{say(en, 'Hồ sơ người thanh toán', 'Buyer profile')}</span>
            <select
              className={input}
              value={buyerId}
              disabled={state.phase !== 'IDLE'}
              onChange={e => {
                setBuyerId(e.target.value)
                setQuote(null)
                setAcceptedTerms(false)
              }}
            >
              {buyers.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span>{say(en, 'Hồ sơ người thụ hưởng thẻ', 'Beneficiary profile')}</span>
            <select
              className={input}
              value={beneficiaryId}
              disabled={state.phase !== 'IDLE' || !beneficiaries.length}
              onChange={e => {
                setBeneficiaryId(e.target.value)
                setQuote(null)
                setAcceptedTerms(false)
              }}
            >
              {beneficiaries.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className={button}
            disabled={!buyerId || !beneficiaryId || quoteBusy || state.phase !== 'IDLE'}
            onClick={() => void requestQuote()}
          >
            {quoteBusy
              ? say(en, 'Đang lấy báo giá…', 'Requesting quote…')
              : say(en, 'Lấy báo giá mua thẻ', 'Request purchase quote')}
          </button>
          {quoteError && (
            <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">
              {quoteError}
            </p>
          )}
          {quote && (
            <div className="space-y-3 rounded-lg border border-indigo-300 p-3 text-sm">
              <p className="font-medium">
                {say(en, 'Báo giá đã khóa', 'Locked quote')}: {quote.snapshot.price.totalAmount}{' '}
                {quote.snapshot.price.currency} ({say(en, 'Thuế', 'Tax')}: {quote.snapshot.price.taxAmount}{' '}
                {quote.snapshot.price.currency})
              </p>
              <p className="whitespace-pre-wrap break-words">{quote.snapshot.terms.body}</p>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 size-4"
                  checked={acceptedTerms}
                  disabled={state.phase !== 'IDLE'}
                  onChange={e => setAcceptedTerms(e.target.checked)}
                />
                {say(
                  en,
                  'Tôi đồng ý điều khoản mua thẻ STUVIN và hiểu rằng thẻ chỉ kích hoạt sau khi studio phát hành xác nhận thanh toán.',
                  'I accept the STUVIN pass purchase terms and understand that benefits activate only after the issuing studio verifies payment.',
                )}
              </label>
              <button
                className={button}
                disabled={!acceptedTerms || state.phase !== 'IDLE'}
                onClick={submitPurchase}
              >
                {say(en, 'Xác nhận đặt mua thẻ', 'Confirm pass purchase')}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </section>
  )
}
