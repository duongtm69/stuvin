'use client'

/**
 * apps/web/app/(dashboard)/settings/messaging/page.tsx
 *
 * Trang cấu hình Omnichannel Messaging — 4 Provider tabs:
 * 1. Routing Strategy — chọn chiến lược định tuyến tự động hay thủ công
 * 2. Telnyx SMS — SMS Quốc tế, rẻ nhất (~100đ/SMS)
 * 3. Android Gateway — SMS Nội địa VN, 0đ phí platform
 * 4. Zalo OA — OTT Việt Nam, tỷ lệ đọc >95%
 * 5. Twilio — Fallback Quốc tế, chuẩn mực toàn cầu
 */

import React, { useState, useEffect, useCallback } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  FloppyDisk,
  Eye,
  EyeSlash,
  ArrowsClockwise,
  CheckCircle,
  XCircle,
  Warning,
  Spinner,
  ChatCircleText,
  DeviceMobile,
  Globe,
  Cpu,
  ArrowSquareOut,
  Copy,
  EnvelopeSimple,
} from '@phosphor-icons/react'
import Link from 'next/link'
import { useEmailTestCommand } from '@/hooks/use-email-test-command'

// ─── Types ────────────────────────────────────────────────────────────────────

type ProviderStatus = 'CONNECTED' | 'ERROR' | 'NOT_CONFIGURED' | 'DISABLED'
type RoutingStrategy = 'AUTO' | 'TELNYX' | 'TWILIO' | 'ANDROID_GW'

interface MessagingConfig {
  exists: boolean
  routingStrategy: RoutingStrategy
  telnyx: { enabled: boolean; apiKey: string | null; phoneNumber: string | null; webhookPublicKey: string | null }
  twilio: { enabled: boolean; accountSid: string | null; authToken: string | null; phoneNumber: string | null; webhookSecret: string | null }
  androidGw: { enabled: boolean; url: string | null; apiKey: string | null; phoneNumber: string | null }
  zalo: { enabled: boolean; oaId: string | null; appId: string | null; appSecret: string | null; hasAccessToken: boolean; tokenExpiresAt: string | null; webhookSecret: string | null }
  updatedAt?: string
}

interface StatusData {
  telnyx: { enabled: boolean; configured: boolean; status: ProviderStatus; detail?: string; checkedAt?: string }
  twilio: { enabled: boolean; configured: boolean; status: ProviderStatus; detail?: string; checkedAt?: string }
  androidGw: { enabled: boolean; configured: boolean; status: ProviderStatus; detail?: string; battery?: number; signal?: number; carrier?: string; checkedAt?: string }
  zalo: { enabled: boolean; configured: boolean; status: ProviderStatus; detail?: string; followerCount?: number; oaName?: string; tokenExpiresAt?: string; checkedAt?: string }
}

type TabId = 'email' | 'routing' | 'telnyx' | 'android' | 'zalo' | 'twilio'

interface EmailProviderStatus {
  resend: { configured: boolean; from: string | null }
  brevo: { configured: boolean; from: string | null }
}


// ─── API hooks ───────────────────────────────────────────────────────────────

function useMessagingConfig() {
  return useQuery<MessagingConfig>({
    queryKey: ['messaging-config'],
    queryFn: async () => {
      const res = await fetch('/api/messaging-config')
      if (!res.ok) throw new Error('Failed to load config')
      return res.json() as Promise<MessagingConfig>
    },
  })
}

function useMessagingStatus() {
  return useQuery<StatusData>({
    queryKey: ['messaging-status'],
    queryFn: async () => {
      const res = await fetch('/api/messaging-config/status')
      if (!res.ok) throw new Error('Failed to load status')
      return res.json() as Promise<StatusData>
    },
    staleTime: 30_000,
  })
}

function useEmailProviderStatus() {
  return useQuery<EmailProviderStatus>({
    queryKey: ['email-provider-status'],
    queryFn: async () => {
      const res = await fetch('/api/messaging-config/email-status')
      if (!res.ok) return { resend: { configured: false, from: null }, brevo: { configured: false, from: null } }
      return res.json() as Promise<EmailProviderStatus>
    },
    staleTime: 60_000,
  })
}

// ─── Small components ─────────────────────────────────────────────────────────

function StatusBadge({ status, isVi }: { status: ProviderStatus | undefined; isVi: boolean }) {
  if (!status || status === 'NOT_CONFIGURED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
        {isVi ? 'Chưa cấu hình' : 'Not configured'}
      </span>
    )
  }
  if (status === 'DISABLED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
        {isVi ? 'Đã tắt' : 'Disabled'}
      </span>
    )
  }
  if (status === 'CONNECTED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]">
        <CheckCircle className="w-3 h-3" weight="fill" />
        {isVi ? 'Đã kết nối' : 'Connected'}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] border border-[var(--state-danger-border)]">
      <XCircle className="w-3 h-3" weight="fill" />
      {isVi ? 'Lỗi' : 'Error'}
    </span>
  )
}

function SecretInput({
  value,
  onChange,
  placeholder,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  disabled?: boolean
}) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className="w-full px-3 py-2 pr-10 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
      />
      <button
        type="button"
        onClick={() => setShow(!show)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
      >
        {show ? <EyeSlash className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  )
}

function FieldRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-4 items-start py-4 border-b border-[var(--border-subtle)] last:border-0">
      <div>
        <p className="text-sm font-medium text-[var(--text-secondary)]">{label}</p>
        {hint && <p className="text-xs text-[var(--text-muted)] mt-0.5">{hint}</p>}
      </div>
      <div className="col-span-2">{children}</div>
    </div>
  )
}

function WebhookUrlDisplay({ path }: { path: string }) {
  const [copied, setCopied] = useState(false)
  const url = typeof window !== 'undefined' ? `${window.location.origin}${path}` : path
  return (
    <div className="flex items-center gap-2">
      <code className="flex-1 text-xs bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded px-3 py-2 text-[var(--text-secondary)] truncate font-mono">
        {url}
      </code>
      <button
        onClick={() => { void navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000) }}
        className="shrink-0 p-2 text-[var(--text-muted)] hover:text-[var(--text-secondary)] rounded"
      >
        {copied ? <CheckCircle className="w-4 h-4 text-emerald-500" weight="fill" /> : <Copy className="w-4 h-4" />}
      </button>
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function MessagingSettingsPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const qc = useQueryClient()
  const { data: config, isLoading: configLoading } = useMessagingConfig()
  const { data: status, isLoading: statusLoading, refetch: refetchStatus } = useMessagingStatus()
  const { data: emailStatus } = useEmailProviderStatus()

  const [activeTab, setActiveTab] = useState<TabId>('email')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [testPhone, setTestPhone] = useState('')
  const [testingProvider, setTestingProvider] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<{ provider: string; success: boolean; message: string } | null>(null)
  const [testEmailAddress, setTestEmailAddress] = useState('')
  const { send: submitTestEmail, sending: testingEmail, ready: emailActorReady } = useEmailTestCommand()
  const [emailTestResult, setEmailTestResult] = useState<{ success: boolean; message: string; status?: string } | null>(null)

  // Local form state — merged from server config
  const [routingStrategy, setRoutingStrategy] = useState<RoutingStrategy>('AUTO')
  const [telnyx, setTelnyx] = useState({ enabled: false, apiKey: '', phoneNumber: '', webhookPublicKey: '' })
  const [twilio, setTwilio] = useState({ enabled: false, accountSid: '', authToken: '', phoneNumber: '', webhookSecret: '' })
  const [androidGw, setAndroidGw] = useState({ enabled: false, url: '', apiKey: '', phoneNumber: '' })
  const [zalo, setZalo] = useState({ enabled: false, oaId: '', appId: '', appSecret: '', accessToken: '', webhookSecret: '' })

  // Sync server config → local state
  useEffect(() => {
    if (!config) return
    setRoutingStrategy((config.routingStrategy as RoutingStrategy) ?? 'AUTO')
    setTelnyx({
      enabled: config.telnyx.enabled,
      apiKey: config.telnyx.apiKey ?? '',
      phoneNumber: config.telnyx.phoneNumber ?? '',
      webhookPublicKey: config.telnyx.webhookPublicKey ?? '',
    })
    setTwilio({
      enabled: config.twilio.enabled,
      accountSid: config.twilio.accountSid ?? '',
      authToken: config.twilio.authToken ?? '',
      phoneNumber: config.twilio.phoneNumber ?? '',
      webhookSecret: config.twilio.webhookSecret ?? '',
    })
    setAndroidGw({
      enabled: config.androidGw.enabled,
      url: config.androidGw.url ?? '',
      apiKey: config.androidGw.apiKey ?? '',
      phoneNumber: config.androidGw.phoneNumber ?? '',
    })
    setZalo({
      enabled: config.zalo.enabled,
      oaId: config.zalo.oaId ?? '',
      appId: config.zalo.appId ?? '',
      appSecret: config.zalo.appSecret ?? '',
      accessToken: '',
      webhookSecret: config.zalo.webhookSecret ?? '',
    })
  }, [config])

  const handleSave = useCallback(async (provider?: TabId) => {
    setSaving(true)
    setSaveError(null)
    try {
      const body: Record<string, unknown> = { routingStrategy }
      if (!provider || provider === 'routing') {
        body.routingStrategy = routingStrategy
      }
      if (!provider || provider === 'telnyx') {
        body.telnyx = { enabled: telnyx.enabled, apiKey: telnyx.apiKey || undefined, phoneNumber: telnyx.phoneNumber, webhookPublicKey: telnyx.webhookPublicKey || undefined }
      }
      if (!provider || provider === 'twilio') {
        body.twilio = { enabled: twilio.enabled, accountSid: twilio.accountSid, authToken: twilio.authToken || undefined, phoneNumber: twilio.phoneNumber, webhookSecret: twilio.webhookSecret || undefined }
      }
      if (!provider || provider === 'android') {
        body.androidGw = { enabled: androidGw.enabled, url: androidGw.url, apiKey: androidGw.apiKey || undefined, phoneNumber: androidGw.phoneNumber }
      }
      if (!provider || provider === 'zalo') {
        body.zalo = { enabled: zalo.enabled, oaId: zalo.oaId, appId: zalo.appId, appSecret: zalo.appSecret || undefined, accessToken: zalo.accessToken || undefined, webhookSecret: zalo.webhookSecret || undefined }
      }

      const res = await fetch('/api/messaging-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) throw new Error(isVi ? 'Lưu thất bại' : 'Failed to save')
      await qc.invalidateQueries({ queryKey: ['messaging-config'] })
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : (isVi ? 'Có lỗi xảy ra' : 'An error occurred'))
    } finally {
      setSaving(false)
    }
  }, [routingStrategy, telnyx, twilio, androidGw, zalo, qc, isVi])

  const handleTest = useCallback(async (provider: 'TELNYX' | 'TWILIO' | 'ANDROID_GW' | 'ZALO') => {
    if (!testPhone) { setTestResult({ provider, success: false, message: isVi ? 'Vui lòng nhập số điện thoại để test' : 'Please enter a phone number to test' }); return }
    setTestingProvider(provider)
    setTestResult(null)
    try {
      const res = await fetch('/api/messaging-config/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, phoneNumber: testPhone }),
      })
      const data = (await res.json()) as { success: boolean; providerMessageId?: string; errorCode?: string }
      setTestResult({
        provider,
        success: data.success,
        message: data.success
          ? (isVi ? `✓ Gửi thành công! ID: ${data.providerMessageId ?? 'N/A'}` : `✓ Sent successfully! ID: ${data.providerMessageId ?? 'N/A'}`)
          : (isVi ? `✗ Thất bại: ${data.errorCode ?? 'Lỗi không xác định'}` : `✗ Failed: ${data.errorCode ?? 'Unknown error'}`),
      })
    } catch (err) {
      setTestResult({ provider, success: false, message: String(err) })
    } finally {
      setTestingProvider(null)
    }
  }, [testPhone, isVi])

  const handleSendTestEmail = async () => {
    if (!testEmailAddress) {
      setEmailTestResult({ success: false, message: isVi ? 'Vui lòng nhập địa chỉ email để kiểm tra.' : 'Please enter an email address to test.' })
      return
    }
    setEmailTestResult(null)
    try {
      const receipt = await submitTestEmail({
        recipientEmail: testEmailAddress,
        subject: isVi ? '[STUVIN Test] Kiểm tra kết nối email' : '[STUVIN Test] Email connection check',
        bodyHtml: isVi
          ? '<p>Đây là email kiểm tra từ STUVIN. Chỉ xác nhận thư đã đến khi bạn nhận được nội dung này.</p>'
          : '<p>This is a test email from STUVIN. Only confirm delivery once you receive this content.</p>',
      })
      if (receipt) setEmailTestResult({ success: receipt.success, message: receipt.message, status: receipt.status })
    } catch (error: unknown) {
      setEmailTestResult({ success: false, message: error instanceof Error ? error.message : (isVi ? 'Không thể xử lý yêu cầu email.' : 'Unable to process email request.') })
    }
  }

  if (configLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Spinner className="w-8 h-8 text-indigo-500 animate-spin" />
      </div>
    )
  }

  const emailOk = emailStatus ? (emailStatus.resend.configured) : undefined

  const tabs: { id: TabId; label: string; icon: React.ReactNode; statusKey?: keyof StatusData; emailOk?: boolean }[] = [
    {
      id: 'email',
      label: 'Email',
      icon: <EnvelopeSimple className="w-4 h-4" />,
      ...(emailOk !== undefined ? { emailOk } : {}),
    },
    { id: 'routing', label: isVi ? 'Định tuyến SMS' : 'SMS Routing', icon: <Globe className="w-4 h-4" /> },
    { id: 'zalo', label: 'Zalo OA', icon: <ChatCircleText className="w-4 h-4" />, statusKey: 'zalo' },
    { id: 'android', label: 'Android SMS', icon: <DeviceMobile className="w-4 h-4" />, statusKey: 'androidGw' },
    { id: 'telnyx', label: 'Telnyx', icon: <Globe className="w-4 h-4" />, statusKey: 'telnyx' },
    { id: 'twilio', label: 'Twilio', icon: <Cpu className="w-4 h-4" />, statusKey: 'twilio' },
  ]

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <Link href="/settings" className="p-2 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)]">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">{isVi ? 'Tin nhắn & SMS' : 'Messaging & SMS'}</h1>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">{isVi ? 'Cấu hình kênh gửi tin nhắn 2 chiều đến học viên' : 'Configure two-way messaging channels for your students'}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => void refetchStatus()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-[var(--text-secondary)] border border-[var(--border-default)] rounded-lg hover:bg-[var(--bg-surface-hover)]"
          >
            <ArrowsClockwise className={`w-4 h-4 ${statusLoading ? 'animate-spin' : ''}`} />
            {isVi ? 'Kiểm tra kết nối' : 'Check connection'}
          </button>
        </div>
      </div>

      {/* Cost badge */}
      <div className="mb-6 p-4 bg-[var(--state-success-bg)] border border-[var(--state-success-border)] rounded-xl flex items-start gap-3">
        <CheckCircle className="w-5 h-5 text-[var(--state-success-text)] shrink-0 mt-0.5" weight="fill" />
        <div className="text-sm">
          <p className="font-medium text-[var(--state-success-text)]">{isVi ? 'Chi phí tối ưu — Kết hợp nhiều kênh' : 'Optimized cost — Multi-channel routing'}</p>
          <p className="text-[var(--state-success-text)] mt-0.5">
            {isVi
              ? 'Zalo OA (miễn phí, VN) → Android Gateway (0đ, VN) → Telnyx (~100đ/SMS quốc tế) → Twilio (~190đ, dự phòng)'
              : 'Zalo OA (free, VN) → Android Gateway (0 VND, VN) → Telnyx (~100 VND/intl SMS) → Twilio (~190 VND, fallback)'}
          </p>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 border-b border-[var(--border-default)] mb-6">
        {tabs.map((tab) => {
          const tabStatus = tab.statusKey ? status?.[tab.statusKey]?.status : undefined
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-t-lg border-b-2 transition-colors ${
                activeTab === tab.id
                  ? 'border-[var(--brand-primary)] text-[var(--brand-text)] bg-[var(--brand-surface)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              {tab.icon}
              {tab.label}
              {tabStatus && <StatusBadge status={tabStatus} isVi={isVi} />}
              {tab.emailOk !== undefined && (
                tab.emailOk
                  ? <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]"><CheckCircle className="w-3 h-3" weight="fill" />{isVi ? 'Đã kết nối' : 'Connected'}</span>
                  : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">{isVi ? 'Chưa cấu hình' : 'Not configured'}</span>
              )}
            </button>
          )
        })}
      </div>

      {/* Tab content */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-sm">

        {/* ─── EMAIL ─────────────────────────────────────────────────── */}
        {activeTab === 'email' && (
          <div className="p-6">
            <div className="flex items-start justify-between mb-6">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Email — Resend</h2>
                <p className="text-sm text-[var(--text-muted)] mt-0.5">{isVi ? 'Gửi email thông báo, xác nhận lịch, và tin nhắn từ Inbox đến học viên' : 'Send notification emails, booking confirmations, and Inbox messages to students'}</p>
              </div>
            </div>

            {/* Provider status cards */}
            <div className="grid grid-cols-1 gap-4 mb-6">
              {/* Resend */}
              <div className={`p-4 rounded-xl border ${emailStatus?.resend.configured ? 'border-[var(--state-success-border)] bg-[var(--state-success-bg)]' : 'border-[var(--border-default)] bg-[var(--bg-surface-muted)]'}`}>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <EnvelopeSimple className={`w-5 h-5 ${emailStatus?.resend.configured ? 'text-[var(--state-success-text)]' : 'text-[var(--text-muted)]'}`} />
                    <span className="text-sm font-semibold text-[var(--text-primary)]">Resend</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 bg-[var(--brand-surface)] text-[var(--brand-text)] rounded">{isVi ? 'CHÍNH' : 'PRIMARY'}</span>
                  </div>
                  {emailStatus?.resend.configured
                    ? <CheckCircle className="w-5 h-5 text-emerald-500" weight="fill" />
                    : <XCircle className="w-5 h-5 text-[var(--text-muted)]" weight="fill" />
                  }
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {emailStatus?.resend.configured
                    ? <span className="text-[var(--state-success-text)] font-medium">{isVi ? '✓ Đủ cấu hình để gửi yêu cầu' : '✓ Configured and ready to send'}</span>
                    : (isVi ? 'Cần cấu hình nhà cung cấp, địa chỉ gửi và khóa bảo vệ nội dung email' : 'Requires provider setup, sender address, and email security key')}
                </p>
                {emailStatus?.resend.from && (
                  <p className="text-xs text-[var(--text-muted)] mt-1 font-mono truncate">From: {emailStatus.resend.from}</p>
                )}
              </div>


            </div>

            {/* How it works */}
            <div className="mb-6 p-4 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-lg text-sm text-[var(--text-secondary)] space-y-1">
              <p className="font-medium text-[var(--text-secondary)]">{isVi ? 'Cơ chế hoạt động:' : 'How it works:'}</p>
              <ol className="list-decimal list-inside space-y-0.5 text-xs">
                <li>{isVi ? 'Yêu cầu được lưu trước khi gửi đến nhà cung cấp email.' : 'Requests are persisted before dispatch to the email provider.'}</li>
                <li>{isVi ? 'Nhà cung cấp chấp nhận yêu cầu chưa phải xác nhận giao thư.' : 'Provider acceptance does not guarantee final inbox delivery.'}</li>
                <li>{isVi ? 'Kết quả chưa rõ cần được đối soát trước khi gửi lại.' : 'Ambiguous outcomes should be reconciled before resending.'}</li>
              </ol>

            </div>

            {/* Test email */}
            <div className="pt-6 border-t border-[var(--border-subtle)]">
              <p className="text-sm font-medium text-[var(--text-secondary)] mb-3">{isVi ? 'Gửi email thử nghiệm' : 'Send test email'}</p>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={testEmailAddress}
                  onChange={(e) => setTestEmailAddress(e.target.value)}
                  placeholder={isVi ? 'Email nhận test (VD: yourname@gmail.com)' : 'Recipient email (e.g. yourname@gmail.com)'}
                  className="flex-1 px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] font-mono"
                />
                <button
                  onClick={() => void handleSendTestEmail()}
                  disabled={testingEmail || !emailActorReady || !(emailStatus?.resend.configured)}
                  className="flex items-center gap-2 px-4 py-2 text-sm font-medium border border-[var(--border-strong)] rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-40"
                >
                  {testingEmail ? <Spinner className="w-4 h-4 animate-spin" /> : <EnvelopeSimple className="w-4 h-4" />}
                  {isVi ? 'Gửi test' : 'Send test'}
                </button>
              </div>
              {emailTestResult && (
                <div className={`mt-2 p-3 rounded-lg text-sm font-mono ${emailTestResult.success ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]' : ['PENDING', 'PROCESSING', 'UNKNOWN'].includes(emailTestResult.status ?? '') ? 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]' : 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]'}`}>
                  {emailTestResult.message}
                </div>
              )}
            </div>

            {/* Links */}
            <div className="mt-6 flex items-center gap-4">
              <a href="https://resend.com" target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-sm text-[var(--brand-text)] hover:underline">
                <ArrowSquareOut className="w-4 h-4" /> Resend Dashboard
              </a>

            </div>
          </div>
        )}

        {/* ─── ROUTING STRATEGY ─────────────────────────────────────── */}
        {activeTab === 'routing' && (
          <div className="p-6">
            <h2 className="text-base font-semibold text-[var(--text-primary)] mb-1">{isVi ? 'Chiến lược Định tuyến SMS' : 'SMS Routing Strategy'}</h2>
            <p className="text-sm text-[var(--text-muted)] mb-6">{isVi ? 'Hệ thống sẽ tự động chọn provider phù hợp hoặc bạn có thể chỉ định cố định.' : 'The system automatically selects the best provider, or you can pin a specific one.'}</p>

            <div className="space-y-3">
              {[
                {
                  value: 'AUTO' as RoutingStrategy,
                  label: isVi ? 'Tự động (Khuyên dùng)' : 'Automatic (Recommended)',
                  desc: isVi ? 'Số VN: Zalo OA → Android Gateway → Telnyx | Số Quốc tế: Telnyx → Twilio' : 'VN numbers: Zalo OA → Android Gateway → Telnyx | International: Telnyx → Twilio',
                  badge: isVi ? 'Rẻ nhất' : 'Lowest cost',
                },
                {
                  value: 'TELNYX' as RoutingStrategy,
                  label: isVi ? 'Chỉ dùng Telnyx' : 'Telnyx only',
                  desc: isVi ? 'Toàn bộ tin nhắn qua Telnyx (~100đ/SMS). Phù hợp khi Studio có học viên quốc tế nhiều.' : 'All messages via Telnyx (~100 VND/SMS). Ideal for studios with many international students.',
                  badge: null,
                },
                {
                  value: 'ANDROID_GW' as RoutingStrategy,
                  label: isVi ? 'Chỉ dùng Android Gateway' : 'Android Gateway only',
                  desc: isVi ? '0đ phí platform — chỉ SMS nội địa Việt Nam. Yêu cầu máy Android luôn bật.' : '0 platform fee — domestic Vietnam SMS only. Requires an always-on Android device.',
                  badge: isVi ? '0đ' : 'Free',
                },
                {
                  value: 'TWILIO' as RoutingStrategy,
                  label: isVi ? 'Chỉ dùng Twilio' : 'Twilio only',
                  desc: isVi ? 'SMS qua Twilio (~190đ/SMS). Chuẩn mực toàn cầu, độ phủ 180+ quốc gia.' : 'SMS via Twilio (~190 VND/SMS). Global standard covering 180+ countries.',
                  badge: null,
                },
              ].map((option) => (
                <label
                  key={option.value}
                  className={`flex items-start gap-3 p-4 rounded-lg border cursor-pointer transition-colors ${
                    routingStrategy === option.value
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-surface)]'
                      : 'border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="routingStrategy"
                    value={option.value}
                    checked={routingStrategy === option.value}
                    onChange={() => setRoutingStrategy(option.value)}
                    className="mt-1 accent-indigo-600"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--text-primary)]">{option.label}</span>
                      {option.badge && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[var(--state-success-bg)] text-[var(--state-success-text)] rounded">
                          {option.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">{option.desc}</p>
                  </div>
                </label>
              ))}
            </div>

            <div className="mt-6 flex justify-end">
              <SaveButton saving={saving} isVi={isVi} onClick={() => void handleSave('routing')} />
            </div>
          </div>
        )}

        {/* ─── TELNYX ──────────────────────────────────────────────── */}
        {activeTab === 'telnyx' && (
          <div className="p-6">
            <div className="flex items-start justify-between mb-6">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Telnyx SMS</h2>
                <p className="text-sm text-[var(--text-muted)] mt-0.5">{isVi ? 'SMS Quốc tế — Ưu tiên 1 · ~$0.004/SMS (~100đ)' : 'International SMS — Priority 1 · ~$0.004/SMS'}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={status?.telnyx.status} isVi={isVi} />
                {status?.telnyx.detail && (
                  <span className="text-xs text-[var(--text-muted)]">{status.telnyx.detail}</span>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between py-4 border-b border-[var(--border-subtle)]">
              <div>
                <p className="text-sm font-medium text-[var(--text-secondary)]">{isVi ? 'Kích hoạt Telnyx' : 'Enable Telnyx'}</p>
                <p className="text-xs text-[var(--text-muted)]">{isVi ? 'Bật để cho phép gửi SMS qua Telnyx' : 'Turn on to allow sending SMS through Telnyx'}</p>
              </div>
              <Toggle checked={telnyx.enabled} onChange={(v) => setTelnyx((p) => ({ ...p, enabled: v }))} />
            </div>

            <FieldRow label="API Key" hint={isVi ? 'Lấy từ telnyx.com → API Keys' : 'Get from telnyx.com → API Keys'}>
              <SecretInput
                value={telnyx.apiKey}
                onChange={(v) => setTelnyx((p) => ({ ...p, apiKey: v }))}
                placeholder="KEY01234..."
                disabled={!telnyx.enabled}
              />
            </FieldRow>

            <FieldRow label={isVi ? 'Số điện thoại' : 'Phone number'} hint="E.164: +12015550123">
              <input
                type="tel"
                value={telnyx.phoneNumber}
                onChange={(e) => setTelnyx((p) => ({ ...p, phoneNumber: e.target.value }))}
                placeholder="+12015550123"
                disabled={!telnyx.enabled}
                className="w-full px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
              />
            </FieldRow>

            <FieldRow label="Webhook URL (Inbound SMS)" hint={isVi ? 'Dán URL này vào Telnyx Messaging Profile' : 'Paste this URL into your Telnyx Messaging Profile'}>
              <WebhookUrlDisplay path="/api/webhooks/inbox/sms/telnyx" />
            </FieldRow>

            <FieldRow label="Webhook Signing Public Key" hint={isVi ? 'Bắt buộc cho SMS đến. Sao chép khóa Ed25519 dạng base64 từ Telnyx Mission Control → Settings → Public Keys' : 'Required for inbound SMS. Copy the base64 Ed25519 key from Telnyx Mission Control → Settings → Public Keys'}>
              <input
                type="text"
                value={telnyx.webhookPublicKey}
                onChange={(e) => setTelnyx((p) => ({ ...p, webhookPublicKey: e.target.value.trim() }))}
                placeholder={isVi ? 'Khóa công khai Ed25519 (base64)' : 'Ed25519 public key (base64)'}
                disabled={!telnyx.enabled}
                className="w-full px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
              />
            </FieldRow>

            <TestSection
              provider="TELNYX"
              testPhone={testPhone}
              setTestPhone={setTestPhone}
              testingProvider={testingProvider}
              testResult={testResult}
              onTest={() => void handleTest('TELNYX')}
              disabled={!telnyx.enabled || !telnyx.apiKey}
              isVi={isVi}
            />

            <div className="mt-6 flex justify-between items-center">
              <a
                href="https://telnyx.com"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-sm text-[var(--brand-text)] hover:underline"
              >
                <ArrowSquareOut className="w-4 h-4" /> {isVi ? 'Đăng ký Telnyx miễn phí' : 'Sign up for Telnyx free'}
              </a>
              <SaveButton saving={saving} isVi={isVi} onClick={() => void handleSave('telnyx')} />
            </div>
          </div>
        )}

        {/* ─── ANDROID GATEWAY ───────────────────────────────────────── */}
        {activeTab === 'android' && (
          <div className="p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Android SMS Gateway</h2>
                <p className="text-sm text-[var(--text-muted)] mt-0.5">{isVi ? 'SMS Nội địa VN — 0đ phí platform · Dùng SIM của Studio' : 'Vietnam Domestic SMS — 0 platform fee · Uses Studio SIM'}</p>
              </div>
              <StatusBadge status={status?.androidGw.status} isVi={isVi} />
            </div>

            {status?.androidGw.status === 'CONNECTED' && (
              <div className="mb-4 p-3 bg-[var(--state-success-bg)] border border-[var(--state-success-border)] rounded-lg grid grid-cols-3 gap-3 text-center">
                <div>
                  <p className="text-xs text-[var(--state-success-text)] font-medium">{isVi ? 'Pin' : 'Battery'}</p>
                  <p className="text-lg font-bold text-[var(--state-success-text)]">{status.androidGw.battery ?? '—'}%</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--state-success-text)] font-medium">{isVi ? 'Sóng' : 'Signal'}</p>
                  <p className="text-lg font-bold text-[var(--state-success-text)]">{status.androidGw.signal ?? '—'}/5</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--state-success-text)] font-medium">{isVi ? 'Mạng' : 'Carrier'}</p>
                  <p className="text-sm font-bold text-[var(--state-success-text)]">{status.androidGw.carrier ?? '—'}</p>
                </div>
              </div>
            )}

            <div className="p-4 bg-[var(--state-warning-bg)] border border-[var(--state-warning-border)] rounded-lg mb-6">
              <p className="text-xs font-semibold text-[var(--state-warning-text)] mb-1">{isVi ? '📱 Yêu cầu cài đặt' : '📱 Setup requirements'}</p>
              <ol className="text-xs text-[var(--state-warning-text)] space-y-1 list-decimal list-inside">
                <li>{isVi ? <>Cài app <strong>Android SMS Gateway</strong> (open-source, miễn phí) trên điện thoại Android</> : <>Install <strong>Android SMS Gateway</strong> (open-source, free) on an Android phone</>}</li>
                <li>{isVi ? 'Gắn SIM nội địa, cắm sạc, bật WiFi cùng mạng với máy chủ' : 'Insert a domestic SIM, keep it plugged in, and connect to Wi-Fi'}</li>
                <li>{isVi ? 'Mở app → tạo API Key → nhập URL và Key vào đây' : 'Open the app → create an API Key → enter the URL and Key below'}</li>
                <li>{isVi ? 'Để expose ra internet: dùng ngrok hoặc Cloudflare Tunnel' : 'To expose to the internet: use ngrok or Cloudflare Tunnel'}</li>
              </ol>
              <a
                href="https://github.com/capcom6/android-sms-gateway"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-xs text-[var(--state-warning-text)] hover:underline font-medium"
              >
                <ArrowSquareOut className="w-3 h-3" /> {isVi ? 'Tải ứng dụng Android (GitHub)' : 'Download Android app (GitHub)'}
              </a>
            </div>

            <div className="flex items-center justify-between py-4 border-b border-[var(--border-subtle)]">
              <div>
                <p className="text-sm font-medium text-[var(--text-secondary)]">{isVi ? 'Kích hoạt Android Gateway' : 'Enable Android Gateway'}</p>
              </div>
              <Toggle checked={androidGw.enabled} onChange={(v) => setAndroidGw((p) => ({ ...p, enabled: v }))} />
            </div>

            <FieldRow label={isVi ? 'URL Gateway' : 'Gateway URL'} hint={isVi ? 'VD: http://192.168.1.10:8080 hoặc https://mygateway.ngrok.io' : 'e.g. http://192.168.1.10:8080 or https://mygateway.ngrok.io'}>
              <input
                type="url"
                value={androidGw.url}
                onChange={(e) => setAndroidGw((p) => ({ ...p, url: e.target.value }))}
                placeholder="http://192.168.1.10:8080"
                disabled={!androidGw.enabled}
                className="w-full px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
              />
            </FieldRow>

            <FieldRow label="API Key" hint={isVi ? 'Lấy từ ứng dụng Android SMS Gateway' : 'From the Android SMS Gateway app'}>
              <SecretInput
                value={androidGw.apiKey}
                onChange={(v) => setAndroidGw((p) => ({ ...p, apiKey: v }))}
                placeholder={isVi ? 'api-key-từ-app-android' : 'api-key-from-android-app'}
                disabled={!androidGw.enabled}
              />
            </FieldRow>

            <FieldRow label={isVi ? 'Số SIM' : 'SIM Number'} hint={isVi ? 'Số điện thoại SIM gắn trên máy Android (VD: 0987654321)' : 'Phone number of the SIM in the Android device (e.g. 0987654321)'}>
              <input
                type="tel"
                value={androidGw.phoneNumber}
                onChange={(e) => setAndroidGw((p) => ({ ...p, phoneNumber: e.target.value }))}
                placeholder="0987654321"
                disabled={!androidGw.enabled}
                className="w-full px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
              />
            </FieldRow>

            <FieldRow label="Webhook (Inbound SMS)" hint={isVi ? 'Cấu hình trong app Android để gọi khi nhận SMS' : 'Configure in the Android app to trigger when SMS arrives'}>
              <WebhookUrlDisplay path="/api/webhooks/inbox/sms/android" />
              <p className="text-xs text-[var(--text-muted)] mt-1">Header: <code className="bg-[var(--bg-surface-muted)] px-1 rounded text-[var(--text-secondary)]">Authorization: Bearer &lt;API_KEY&gt;</code></p>
            </FieldRow>

            <TestSection
              provider="ANDROID_GW"
              testPhone={testPhone}
              setTestPhone={setTestPhone}
              testingProvider={testingProvider}
              testResult={testResult}
              onTest={() => void handleTest('ANDROID_GW')}
              disabled={!androidGw.enabled || !androidGw.url}
              isVi={isVi}
            />

            <div className="mt-6 flex justify-end">
              <SaveButton saving={saving} isVi={isVi} onClick={() => void handleSave('android')} />
            </div>
          </div>
        )}

        {/* ─── ZALO OA ─────────────────────────────────────────────── */}
        {activeTab === 'zalo' && (
          <div className="p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{isVi ? 'Zalo Official Account 2 Chiều' : 'Two-way Zalo Official Account'}</h2>
                <p className="text-sm text-[var(--text-muted)] mt-0.5">{isVi ? 'OTT #1 Việt Nam · Miễn phí · Tỷ lệ đọc >95%' : 'Vietnam #1 OTT · Free · >95% read rate'}</p>
              </div>
              <StatusBadge status={status?.zalo.status} isVi={isVi} />
            </div>

            {status?.zalo.status === 'CONNECTED' && (
              <div className="mb-4 p-3 bg-[var(--state-info-bg)] border border-[var(--state-info-border)] rounded-lg flex items-center gap-4">
                <ChatCircleText className="w-8 h-8 text-sky-500" weight="fill" />
                <div>
                  <p className="text-sm font-semibold text-[var(--state-info-text)]">{status.zalo.oaName ?? (isVi ? 'OA Của Studio' : 'Studio OA')}</p>
                  <p className="text-xs text-[var(--state-info-text)]">{status.zalo.followerCount?.toLocaleString(isVi ? 'vi-VN' : 'en-US') ?? 0} {isVi ? 'người theo dõi' : 'followers'}</p>
                  {status.zalo.tokenExpiresAt && (
                    <p className="text-xs text-[var(--state-info-text)]">{isVi ? 'Token hết hạn:' : 'Token expires:'} {new Date(status.zalo.tokenExpiresAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}</p>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between py-4 border-b border-[var(--border-subtle)]">
              <div>
                <p className="text-sm font-medium text-[var(--text-secondary)]">{isVi ? 'Kích hoạt Zalo OA' : 'Enable Zalo OA'}</p>
              </div>
              <Toggle checked={zalo.enabled} onChange={(v) => setZalo((p) => ({ ...p, enabled: v }))} />
            </div>

            <FieldRow label="OA ID" hint={isVi ? 'ID của Zalo Official Account (lấy từ Zalo OA Manager)' : 'Your Zalo Official Account ID (from Zalo OA Manager)'}>
              <input
                type="text"
                value={zalo.oaId}
                onChange={(e) => setZalo((p) => ({ ...p, oaId: e.target.value }))}
                placeholder="1234567890123456"
                disabled={!zalo.enabled}
                className="w-full px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
              />
            </FieldRow>

            <FieldRow label="App ID" hint={isVi ? 'Từ developers.zalo.me → My Apps' : 'From developers.zalo.me → My Apps'}>
              <input
                type="text"
                value={zalo.appId}
                onChange={(e) => setZalo((p) => ({ ...p, appId: e.target.value }))}
                placeholder="123456789"
                disabled={!zalo.enabled}
                className="w-full px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
              />
            </FieldRow>

            <FieldRow label="App Secret" hint={isVi ? 'Secret key từ Zalo Developer Console' : 'Secret key from Zalo Developer Console'}>
              <SecretInput
                value={zalo.appSecret}
                onChange={(v) => setZalo((p) => ({ ...p, appSecret: v }))}
                placeholder="abc123xyz..."
                disabled={!zalo.enabled}
              />
            </FieldRow>

            <FieldRow label="Access Token" hint={isVi ? 'Nhập Access Token (lấy từ OAuth flow hoặc Zalo Dev Console)' : 'Enter Access Token (from OAuth flow or Zalo Dev Console)'}>
              <SecretInput
                value={zalo.accessToken}
                onChange={(v) => setZalo((p) => ({ ...p, accessToken: v }))}
                placeholder={config?.zalo.hasAccessToken ? (isVi ? '••••• (đã lưu — nhập mới để cập nhật)' : '••••• (saved — enter new to update)') : (isVi ? 'Dán Access Token vào đây...' : 'Paste Access Token here...')}
                disabled={!zalo.enabled}
              />
            </FieldRow>

            <FieldRow label="Webhook URL (Inbound Zalo)" hint={isVi ? 'Dán vào Zalo OA Manager → Webhook URL' : 'Paste into Zalo OA Manager → Webhook URL'}>
              <WebhookUrlDisplay path="/api/webhooks/inbox/zalo" />
            </FieldRow>

            <FieldRow label="Webhook Secret" hint={isVi ? 'Tùy chọn — để xác thực request từ Zalo' : 'Optional — to verify requests from Zalo'}>
              <SecretInput
                value={zalo.webhookSecret}
                onChange={(v) => setZalo((p) => ({ ...p, webhookSecret: v }))}
                placeholder={isVi ? 'Nhập secret...' : 'Enter secret...'}
                disabled={!zalo.enabled}
              />
            </FieldRow>

            <TestSection
              provider="ZALO"
              testPhone={testPhone}
              setTestPhone={setTestPhone}
              testingProvider={testingProvider}
              testResult={testResult}
              onTest={() => void handleTest('ZALO')}
              disabled={!zalo.enabled || !zalo.oaId}
              isVi={isVi}
            />

            <div className="mt-6 flex justify-between items-center">
              <a
                href="https://developers.zalo.me"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-sm text-[var(--brand-text)] hover:underline"
              >
                <ArrowSquareOut className="w-4 h-4" /> Zalo Developer Console
              </a>
              <SaveButton saving={saving} isVi={isVi} onClick={() => void handleSave('zalo')} />
            </div>
          </div>
        )}

        {/* ─── TWILIO ──────────────────────────────────────────────── */}
        {activeTab === 'twilio' && (
          <div className="p-6">
            <div className="flex items-start justify-between mb-6">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Twilio SMS</h2>
                <p className="text-sm text-[var(--text-muted)] mt-0.5">{isVi ? 'Fallback Quốc tế · ~$0.0079/SMS (~190đ) · Độ phủ 180+ quốc gia' : 'International Fallback · ~$0.0079/SMS · 180+ countries'}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={status?.twilio.status} isVi={isVi} />
                {status?.twilio.detail && (
                  <span className="text-xs text-[var(--text-muted)]">{status.twilio.detail}</span>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between py-4 border-b border-[var(--border-subtle)]">
              <div>
                <p className="text-sm font-medium text-[var(--text-secondary)]">{isVi ? 'Kích hoạt Twilio' : 'Enable Twilio'}</p>
                <p className="text-xs text-[var(--text-muted)]">{isVi ? 'Dùng làm Fallback khi Telnyx thất bại' : 'Used as fallback when Telnyx fails'}</p>
              </div>
              <Toggle checked={twilio.enabled} onChange={(v) => setTwilio((p) => ({ ...p, enabled: v }))} />
            </div>

            <FieldRow label="Account SID" hint={isVi ? 'Lấy từ twilio.com/console' : 'Get from twilio.com/console'}>
              <input
                type="text"
                value={twilio.accountSid}
                onChange={(e) => setTwilio((p) => ({ ...p, accountSid: e.target.value }))}
                placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                disabled={!twilio.enabled}
                className="w-full px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
              />
            </FieldRow>

            <FieldRow label="Auth Token" hint={isVi ? 'Token xác thực — giữ bí mật' : 'Authentication token — keep secret'}>
              <SecretInput
                value={twilio.authToken}
                onChange={(v) => setTwilio((p) => ({ ...p, authToken: v }))}
                placeholder="auth_token..."
                disabled={!twilio.enabled}
              />
            </FieldRow>

            <FieldRow label={isVi ? 'Số điện thoại' : 'Phone number'} hint="E.164: +12015550124">
              <input
                type="tel"
                value={twilio.phoneNumber}
                onChange={(e) => setTwilio((p) => ({ ...p, phoneNumber: e.target.value }))}
                placeholder="+12015550124"
                disabled={!twilio.enabled}
                className="w-full px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
              />
            </FieldRow>

            <FieldRow label="Webhook URL (Inbound SMS)" hint={isVi ? 'Cấu hình trong Twilio Console → Phone Numbers → Messaging' : 'Configure in Twilio Console → Phone Numbers → Messaging'}>
              <WebhookUrlDisplay path="/api/webhooks/inbox/sms/twilio" />
            </FieldRow>

            <TestSection
              provider="TWILIO"
              testPhone={testPhone}
              setTestPhone={setTestPhone}
              testingProvider={testingProvider}
              testResult={testResult}
              onTest={() => void handleTest('TWILIO')}
              disabled={!twilio.enabled || !twilio.accountSid}
              isVi={isVi}
            />

            <div className="mt-6 flex justify-between items-center">
              <a
                href="https://www.twilio.com/try-twilio"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-sm text-[var(--brand-text)] hover:underline"
              >
                <ArrowSquareOut className="w-4 h-4" /> {isVi ? 'Đăng ký Twilio (có free trial $15)' : 'Sign up for Twilio ($15 free trial)'}
              </a>
              <SaveButton saving={saving} isVi={isVi} onClick={() => void handleSave('twilio')} />
            </div>
          </div>
        )}

        {saveError && (
          <div className="mx-6 mb-4 p-3 bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] rounded-lg flex items-center gap-2 text-sm text-[var(--state-danger-text)]">
            <Warning className="w-4 h-4 shrink-0" />
            {saveError}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Small shared components ──────────────────────────────────────────────────

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 rounded-full transition-colors focus:outline-none ${checked ? 'bg-[var(--brand-primary)]' : 'bg-[var(--border-strong)]'}`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transform transition-transform mt-0.5 ${checked ? 'translate-x-5' : 'translate-x-0.5'}`}
      />
    </button>
  )
}

function SaveButton({ saving, isVi, onClick }: { saving: boolean; isVi: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={saving}
      className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {saving ? (
        <Spinner className="w-4 h-4 animate-spin" />
      ) : (
        <FloppyDisk className="w-4 h-4" />
      )}
      {isVi ? 'Lưu cài đặt' : 'Save settings'}
    </button>
  )
}

function TestSection({
  provider,
  testPhone,
  setTestPhone,
  testingProvider,
  testResult,
  onTest,
  disabled,
  isVi,
}: {
  provider: string
  testPhone: string
  setTestPhone: (v: string) => void
  testingProvider: string | null
  testResult: { provider: string; success: boolean; message: string } | null
  onTest: () => void
  disabled: boolean
  isVi: boolean
}) {
  return (
    <div className="mt-6 pt-6 border-t border-[var(--border-subtle)]">
      <p className="text-sm font-medium text-[var(--text-secondary)] mb-3">{isVi ? 'Gửi tin nhắn thử nghiệm' : 'Send test message'}</p>
      <div className="flex gap-2">
        <input
          type="tel"
          value={testPhone}
          onChange={(e) => setTestPhone(e.target.value)}
          placeholder={isVi ? 'Số điện thoại nhận test (VD: +84987654321)' : 'Recipient phone (e.g. +84987654321)'}
          disabled={disabled}
          className="flex-1 px-3 py-2 text-sm border border-[var(--border-default)] rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] font-mono"
        />
        <button
          onClick={onTest}
          disabled={disabled || testingProvider === provider}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium border border-[var(--border-strong)] rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-40"
        >
          {testingProvider === provider ? (
            <Spinner className="w-4 h-4 animate-spin" />
          ) : null}
          {isVi ? 'Gửi test' : 'Send test'}
        </button>
      </div>
      {testResult && testResult.provider === provider && (
        <div className={`mt-2 p-3 rounded-lg text-sm font-mono ${testResult.success ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]' : 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]'}`}>
          {testResult.message}
        </div>
      )}
    </div>
  )
}
