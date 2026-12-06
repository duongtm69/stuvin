'use client'

import { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import { parseNetworkPassShareToken, readNetworkPassPublicShareView, type NetworkPassPublicShareView } from '@stuvin/organization/network-pass-eligibility-contract'
import { NetworkPassC3PurchasePanel } from './network-pass-c3-purchase-panel'

/** Capability resolution returns only the explicit public projection; no tenant/session data is fetched. */
export function NetworkPassShareClient({ token }: { token: string }) {
  const en = useLocale() === 'en'
  const [result, setResult] = useState<{ token: string; value: NetworkPassPublicShareView | null; failed: boolean }>({ token: '', value: null, failed: false })
  useEffect(() => {
    const abort = new AbortController()
    let parsed: string
    try { parsed = parseNetworkPassShareToken(token) } catch { setResult({ token, value: null, failed: true }); return }
    void fetch(`/api/public/network-passes/share/${encodeURIComponent(parsed)}`, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: abort.signal })
      .then(async response => {
        if (!response.ok) throw new Error('STUVIN_SHARE_UNAVAILABLE')
        const body: unknown = await response.json(), value = readNetworkPassPublicShareView((body as { data?: unknown })?.data)
        if (!abort.signal.aborted) setResult({ token, value, failed: false })
      }).catch(() => { if (!abort.signal.aborted) setResult({ token, value: null, failed: true }) })
    return () => abort.abort()
  }, [token])
  const current = result.token === token ? result : null
  return <main className="mx-auto max-w-xl space-y-5 px-5 py-14 text-slate-900 dark:text-slate-100"><p className="font-bold tracking-wide">STUVIN</p>
    {!current ? <p role="status">{en ? 'Checking shared pass…' : 'Đang kiểm tra thẻ được chia sẻ…'}</p> : current.failed || !current.value?.available ? <><h1 className="text-2xl font-semibold">{en ? 'Shared pass unavailable' : 'Thẻ chia sẻ không còn khả dụng'}</h1><p>{en ? 'Ask the studio for a current link.' : 'Liên hệ studio để nhận link hiện tại.'}</p></> : <>
      <h1 className="break-words text-2xl font-semibold">{current.value.pass.name}</h1><p className="break-words">{en ? 'Issued and sold by' : 'Studio phát hành và bán'}: {current.value.seller.name}</p><p>{en ? 'This is an unlisted preview. Checkout and booking are not available.' : 'Đây là trang xem trước không niêm yết. Chưa mở thanh toán hoặc đặt chỗ.'}</p>
      <NetworkPassC3PurchasePanel token={token} pass={current.value.pass} seller={current.value.seller} en={en} />
    </>}
  </main>
}
