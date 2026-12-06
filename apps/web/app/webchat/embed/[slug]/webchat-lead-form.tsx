'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useLocale } from 'next-intl'
import type { WebchatSettings } from '@/lib/webchat-settings'

interface Props {
  studioName: string
  studioSlug: string
  settings: WebchatSettings
}

export function WebchatLeadForm({ studioName, studioSlug, settings }: Props) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => setReady(true), [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !ready) return
    setPending(true)
    setError('')

    try {
      const response = await fetch('/api/public/webchat/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studioSlug,
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          message: message.trim(),
        }),
      })
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null
        throw new Error(
          result?.error ||
            (isVi
              ? 'Không thể gửi thông tin lúc này. Vui lòng thử lại.'
              : 'Unable to send your message right now. Please try again.')
        )
      }
      setSuccess(true)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : isVi
            ? 'Không thể gửi thông tin lúc này. Vui lòng thử lại.'
            : 'Unable to send your message right now. Please try again.'
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="min-h-screen bg-white p-5 text-slate-900 font-sans">
      <div className="mx-auto max-w-md">
        <header className="-mx-5 -mt-5 mb-5 p-5 text-white" style={{ backgroundColor: settings.widgetColor }}>
          <p className="text-xs font-medium opacity-80">{studioName}</p>
          <h1 className="mt-1 text-lg font-semibold">{isVi ? 'Liên hệ studio' : 'Contact studio'}</h1>
        </header>

        {success ? (
          <div role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">
            {isVi
              ? 'Studio đã nhận được thông tin. Nhân viên sẽ liên hệ với bạn sớm.'
              : 'The studio has received your details. Our team will reach out to you soon.'}
          </div>
        ) : (
          <>
            <p className="mb-5 text-sm leading-6 text-slate-700">{settings.greetingText}</p>
            <form onSubmit={submit} className="space-y-4">
              <div>
                <label htmlFor="webchat-name" className="mb-1 block text-sm font-medium">
                  {isVi ? 'Họ và tên *' : 'Full name *'}
                </label>
                <input id="webchat-name" name="name" autoComplete="name" required maxLength={200} disabled={!ready}
                  value={name} onChange={(event) => setName(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="webchat-phone" className="mb-1 block text-sm font-medium">
                  {isVi ? 'Số điện thoại *' : 'Phone number *'}
                </label>
                <input id="webchat-phone" name="tel" type="tel" autoComplete="tel" required minLength={8} maxLength={30} disabled={!ready}
                  value={phone} onChange={(event) => setPhone(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="webchat-email" className="mb-1 block text-sm font-medium">
                  {isVi ? 'Email (không bắt buộc)' : 'Email (optional)'}
                </label>
                <input id="webchat-email" name="email" type="email" autoComplete="email" disabled={!ready}
                  value={email} onChange={(event) => setEmail(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="webchat-message" className="mb-1 block text-sm font-medium">
                  {isVi ? 'Nội dung cần tư vấn' : 'How can we help?'}
                </label>
                <textarea id="webchat-message" name="message" rows={3} maxLength={2000} disabled={!ready}
                  value={message} onChange={(event) => setMessage(event.target.value)}
                  className="w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              <button type="submit" disabled={pending || !ready}
                className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: settings.widgetColor }}>
                {pending
                  ? isVi ? 'Đang gửi…' : 'Sending…'
                  : isVi ? 'Gửi yêu cầu tư vấn' : 'Send inquiry'}
              </button>
            </form>
            <p className="mt-4 text-center text-xs text-slate-500">
              {isVi
                ? `Thông tin của bạn được gửi trực tiếp đến ${studioName} để tư vấn.`
                : `Your details are sent directly to ${studioName} for follow-up.`}
            </p>
          </>
        )}
      </div>
    </main>
  )
}
