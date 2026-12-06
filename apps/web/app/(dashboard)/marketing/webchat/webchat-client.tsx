'use client'

import React, { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle,
  Copy,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'

export function WebchatClient() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [widgetColor, setWidgetColor] = useState('#4F46E5')
  const [greetingText, setGreetingText] = useState(
    isEn
      ? 'Hello! How can we help you choose a class or membership package today?'
      : 'Xin chào! Studio có thể giúp bạn chọn lớp học hoặc tư vấn gói tập nào hôm nay?'
  )
  const [studioSlug, setStudioSlug] = useState('')
  const [isEnabled, setIsEnabled] = useState(false)
  const [publishedEnabled, setPublishedEnabled] = useState(false)
  const [appOrigin, setAppOrigin] = useState('')
  const [copiedSnippet, setCopiedSnippet] = useState(false)
  const [webchatSaveMessage, setWebchatSaveMessage] = useState<string | null>(null)

  // Live preview interactive simulation state
  const [simName, setSimName] = useState('')
  const [simPhone, setSimPhone] = useState('')
  const [simSending, setSimSending] = useState(false)
  const [simSuccess, setSimSuccess] = useState(false)

  useEffect(() => setAppOrigin(window.location.origin), [])

  const { data: webchatRes } = useQuery<{
    data: { widgetColor: string; greetingText: string; isEnabled: boolean; hasLeadPipeline: boolean; studioSlug?: string }
  }>({
    queryKey: ['marketing-webchat-settings'],
    queryFn: async () => {
      const res = await fetch('/api/marketing/webchat')
      if (!res.ok) return null
      return res.json()
    },
  })

  useEffect(() => {
    if (webchatRes?.data) {
      if (webchatRes.data.widgetColor) setWidgetColor(webchatRes.data.widgetColor)
      if (webchatRes.data.greetingText) setGreetingText(webchatRes.data.greetingText)
      if (webchatRes.data.studioSlug) setStudioSlug(webchatRes.data.studioSlug)
      setIsEnabled(webchatRes.data.isEnabled)
      setPublishedEnabled(webchatRes.data.isEnabled && webchatRes.data.hasLeadPipeline)
    }
  }, [webchatRes])

  const saveWebchatMutation = useMutation({
    mutationFn: async (payload: { widgetColor: string; greetingText: string; isEnabled: boolean }) => {
      const res = await fetch('/api/marketing/webchat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to save settings' : 'Không thể lưu cấu hình'))
      return json
    },
    onSuccess: (data, variables) => {
      setPublishedEnabled(variables.isEnabled)
      void queryClient.invalidateQueries({ queryKey: ['marketing-webchat-settings'] })
      setWebchatSaveMessage(data.message || (isEn ? 'Settings saved successfully!' : 'Đã lưu cấu hình thành công!'))
      setTimeout(() => setWebchatSaveMessage(null), 4000)
    },
    onError: (err: Error) => {
      alert(err.message)
    },
  })

  const sendSimLead = async () => {
    if (!studioSlug) {
      alert(isEn ? 'Studio information is not available yet' : 'Chưa tải được thông tin studio')
      return
    }
    if (!simName.trim() || !simPhone.trim()) {
      alert(isEn ? 'Please enter name and phone number' : 'Vui lòng nhập tên và số điện thoại')
      return
    }
    setSimSending(true)
    try {
      const res = await fetch('/api/public/webchat/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studioSlug,
          name: simName.trim(),
          phone: simPhone.trim(),
          message: 'Khách hàng gửi yêu cầu tư vấn qua biểu mẫu thử trong STUVIN',
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Submission failed' : 'Gửi thất bại'))
      setSimSuccess(true)
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : (isEn ? 'Failed to send inquiry' : 'Không thể gửi yêu cầu'))
    } finally {
      setSimSending(false)
    }
  }

  const installationCode = appOrigin && studioSlug
    ? `<script src="${appOrigin}/webchat-widget.js" data-studio="${studioSlug}" async></script>`
    : ''

  const copyInstallationCode = async () => {
    if (!installationCode) return
    try {
      await navigator.clipboard.writeText(installationCode)
      setCopiedSnippet(true)
      setTimeout(() => setCopiedSnippet(false), 3000)
    } catch {
      alert(isEn ? 'Could not copy installation code' : 'Không thể sao chép mã cài đặt')
    }
  }

  return (
    <div className="space-y-6 font-inter max-w-full">
      <PageHeader
        title={isEn ? 'Lead capture widget' : 'Khung chat tư vấn website'}
        subtitle={
          isEn
            ? 'Embed a contact form on your studio website and save inquiries directly in CRM.'
            : 'Nhúng khung chat và biểu mẫu liên hệ lên website của studio để thu nhận thông tin khách hàng tiềm năng trực tiếp vào CRM.'
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Configurator Card */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs space-y-5">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
              {isEn ? 'Widget preferences' : 'Cấu hình khung chat'}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {isEn
                ? 'Customize brand appearance and greeting text for your floating website widget.'
                : 'Tùy chỉnh màu sắc nhận diện thương hiệu và lời chào mở đầu tự động trên website của bạn.'}
            </p>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <label className="font-semibold block mb-1">
                {isEn ? 'Primary Brand Color' : 'Màu sắc thương hiệu chủ đạo'}
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={widgetColor}
                  onChange={(e) => setWidgetColor(e.target.value)}
                  className="w-10 h-10 rounded-xl border border-[var(--border-default)] cursor-pointer"
                />
                <input
                  type="text"
                  value={widgetColor}
                  onChange={(e) => setWidgetColor(e.target.value)}
                  className="w-28 px-3 py-2 rounded-xl border border-[var(--border-default)] font-mono uppercase bg-[var(--bg-surface)] text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold block mb-1">
                {isEn ? 'Greeting Message' : 'Lời chào mở đầu'}
              </label>
              <textarea
                rows={3}
                value={greetingText}
                onChange={(e) => setGreetingText(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
              />
            </div>

            <label className="flex items-start gap-3 rounded-xl border border-[var(--border-default)] p-3 cursor-pointer">
              <input type="checkbox" checked={isEnabled} onChange={(event) => setIsEnabled(event.target.checked)}
                className="mt-0.5 h-4 w-4" />
              <span>
                <span className="block font-semibold">{isEn ? 'Enable lead capture widget' : 'Bật khung chat tư vấn trên website'}</span>
                <span className="block mt-1 text-[var(--text-muted)]">
                  {isEn ? 'Visitors can submit their contact details to your CRM.' : 'Khách truy cập website có thể để lại thông tin liên hệ và tự động lưu vào CRM của studio.'}
                </span>
              </span>
            </label>

            {webchatRes?.data && !webchatRes.data.hasLeadPipeline && (
              <p className="rounded-xl border border-[var(--state-warning-border)] bg-[var(--state-warning-bg)] p-3 text-[var(--state-warning-text)]">
                {isEn
                  ? 'Create a lead pipeline with at least one stage before enabling the widget.'
                  : 'Hãy tạo quy trình khách hàng tiềm năng với ít nhất một giai đoạn trước khi bật khung chat.'}
              </p>
            )}

            {publishedEnabled && installationCode && (
              <div className="rounded-xl border border-[var(--border-default)] p-4 space-y-2">
                <p className="font-semibold text-[var(--text-primary)]">{isEn ? 'Installation code' : 'Mã cài đặt'}</p>
                <p className="text-[var(--text-muted)]">
                  {isEn ? 'Place this before the closing body tag on your studio website.' : 'Đặt đoạn mã này trước thẻ đóng </body> trên website của studio.'}
                </p>
                <code className="block break-all rounded-lg bg-[var(--bg-surface-muted)] text-[var(--text-primary)] p-3 text-[11px] select-all">{installationCode}</code>
                <button type="button" onClick={copyInstallationCode}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] px-3 py-2 font-semibold transition-colors cursor-pointer">
                  <Copy size={14} />{copiedSnippet ? (isEn ? 'Copied' : 'Đã sao chép') : (isEn ? 'Copy code' : 'Sao chép mã')}
                </button>
              </div>
            )}

            <div className="pt-2 flex items-center justify-between border-t border-[var(--border-default)]">
              {webchatSaveMessage && (
                <span className="text-[var(--state-success-text)] font-semibold text-xs flex items-center gap-1">
                  <CheckCircle size={15} weight="bold" />
                  {webchatSaveMessage}
                </span>
              )}
              <div className="ml-auto">
                <button
                  type="button"
                  disabled={saveWebchatMutation.isPending}
                  onClick={() => saveWebchatMutation.mutate({ widgetColor, greetingText, isEnabled })}
                  className="px-5 py-2.5 rounded-xl bg-[#6366F1] hover:bg-[#5558E6] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  {saveWebchatMutation.isPending
                    ? (isEn ? 'Saving...' : 'Đang lưu...')
                    : (isEn ? 'Save Widget Configuration' : 'Lưu cấu hình khung chat')}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Live Interactive Preview */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
              {isEn ? 'CRM lead form test' : 'Thử nghiệm biểu mẫu tư vấn CRM'}
            </h4>
            <span className="text-[11px] text-[var(--state-success-text)] font-semibold bg-[var(--state-success-bg)] px-2 py-0.5 rounded-md border border-[var(--state-success-border)]">
              {isEn ? 'Creates a real CRM lead' : 'Lưu khách tiềm năng thật vào CRM'}
            </span>
          </div>
          <div className="h-96 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-md relative p-4 flex flex-col justify-between">
            <div className="p-3 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] flex items-center justify-between">
              <span>{studioSlug ? (isEn ? `Studio: ${studioSlug}` : `Studio: ${studioSlug}`) : (isEn ? 'Loading studio…' : 'Đang tải studio…')}</span>
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            </div>

            {/* Chat Bubble Simulation */}
            <div className="space-y-3 max-w-xs self-end">
              <div
                className="p-3 rounded-2xl text-xs text-white shadow-lg space-y-2"
                style={{ backgroundColor: widgetColor }}
              >
                <p className="font-semibold">{greetingText}</p>
                {simSuccess ? (
                  <div className="pt-2 border-t border-white/20 space-y-2 text-[11px] bg-white/10 p-2 rounded-lg">
                    <p className="font-bold">
                      {isEn ? `✓ Thank you, ${simName}!` : `✓ Cảm ơn ${simName}!`}
                    </p>
                    <p className="text-white/90">
                      {isEn
                        ? 'We received your inquiry. A studio consultant will contact your phone/Zalo shortly!'
                        : 'Studio đã nhận được yêu cầu tư vấn và sẽ liên hệ qua Zalo của bạn ngay nhé!'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSimSuccess(false)
                        setSimName('')
                        setSimPhone('')
                      }}
                      className="w-full py-1 rounded bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 font-bold hover:bg-white dark:hover:bg-slate-900 transition-colors cursor-pointer"
                    >
                      {isEn ? 'Test Again' : 'Thử lại'}
                    </button>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-white/20 space-y-1.5 text-[11px]">
                    <input
                      type="text"
                      value={simName}
                      onChange={(e) => setSimName(e.target.value)}
                      placeholder={isEn ? 'Enter your name...' : 'Nhập tên của bạn...'}
                      className="w-full px-2 py-1 rounded bg-white/95 dark:bg-slate-900/85 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400"
                    />
                    <input
                      type="text"
                      value={simPhone}
                      onChange={(e) => setSimPhone(e.target.value)}
                      placeholder={isEn ? 'Phone or Zalo number...' : 'Số điện thoại Zalo...'}
                      className="w-full px-2 py-1 rounded bg-white/95 dark:bg-slate-900/85 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400"
                    />
                    <button
                      type="button"
                      disabled={simSending || !studioSlug || !publishedEnabled}
                      onClick={sendSimLead}
                      className="w-full py-1.5 rounded bg-white/95 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 font-bold hover:bg-white dark:hover:bg-slate-900 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {simSending ? (isEn ? 'Sending...' : 'Đang gửi...') : (isEn ? 'Submit inquiry' : 'Gửi yêu cầu tư vấn')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
