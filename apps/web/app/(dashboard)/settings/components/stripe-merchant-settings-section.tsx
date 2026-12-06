'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CreditCard,
  CheckCircle,
  WarningCircle,
  ArrowsClockwise,
  Copy,
  Check,
  ShieldCheck,
  Trash,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

interface StripeMerchantData {
  connected: boolean
  stripeConnectedAccountId: string | null
  stripeAccountStatus: 'active' | 'pending' | 'restricted' | null
  chargesEnabled: boolean
  payoutsEnabled: boolean
  displayName: string | null
  defaultCurrency: string | null
  verifiedAt: string | null
  platformStripeReady: boolean
  webhookEndpointPath: string
}

interface StripeMerchantSettingsSectionProps {
  isEn: boolean
  highlighted?: boolean
}

export function StripeMerchantSettingsSection({
  isEn,
  highlighted = false,
}: StripeMerchantSettingsSectionProps) {
  const queryClient = useQueryClient()
  const [accountIdInput, setAccountIdInput] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [copiedWebhook, setCopiedWebhook] = useState(false)

  const { data: merchant, isLoading } = useQuery<StripeMerchantData>({
    queryKey: ['finance', 'stripe-merchant'],
    queryFn: async () => {
      const res = await fetch('/api/finance/stripe-merchant', { cache: 'no-store' })
      if (!res.ok) {
        throw new Error(isEn ? 'Failed to load Stripe configuration.' : 'Không thể tải cấu hình Stripe.')
      }
      const json = (await res.json()) as { data: StripeMerchantData }
      return json.data
    },
  })

  useEffect(() => {
    if (merchant?.stripeConnectedAccountId) {
      setAccountIdInput(merchant.stripeConnectedAccountId)
    }
  }, [merchant?.stripeConnectedAccountId])

  const connectMutation = useMutation({
    mutationFn: async (stripeConnectedAccountId: string) => {
      const res = await fetch('/api/finance/stripe-merchant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stripeConnectedAccountId: stripeConnectedAccountId.trim() }),
      })
      const json = (await res.json()) as { data?: StripeMerchantData; error?: string }
      if (!res.ok) {
        throw new Error(
          json.error ||
            (isEn
              ? 'Could not verify and connect this Stripe account.'
              : 'Không thể xác minh và kết nối tài khoản Stripe này.'),
        )
      }
      return json.data!
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['finance', 'stripe-merchant'], updated)
      queryClient.invalidateQueries({ queryKey: ['apps-integrations'] })
      setFeedback({
        type: 'success',
        text: isEn
          ? `Stripe account ${updated.stripeConnectedAccountId} verified and saved.`
          : `Đã xác minh và lưu tài khoản Stripe ${updated.stripeConnectedAccountId}.`,
      })
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', text: err.message })
    },
  })

  const disconnectMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/finance/stripe-merchant', { method: 'DELETE' })
      const json = (await res.json()) as { data?: StripeMerchantData; error?: string }
      if (!res.ok) {
        throw new Error(
          json.error ||
            (isEn ? 'Could not disconnect Stripe account.' : 'Không thể ngắt kết nối tài khoản Stripe.'),
        )
      }
      return json.data!
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['finance', 'stripe-merchant'], updated)
      queryClient.invalidateQueries({ queryKey: ['apps-integrations'] })
      setAccountIdInput('')
      setFeedback({
        type: 'success',
        text: isEn
          ? 'Stripe merchant account disconnected from this studio.'
          : 'Đã ngắt kết nối tài khoản Stripe khỏi studio này.',
      })
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', text: err.message })
    },
  })

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${merchant?.webhookEndpointPath || '/api/webhooks/stripe/member'}`
      : merchant?.webhookEndpointPath || '/api/webhooks/stripe/member'

  const handleCopyWebhook = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(webhookUrl)
      setCopiedWebhook(true)
      setTimeout(() => setCopiedWebhook(false), 2000)
    }
  }

  const isActiveReady = Boolean(
    merchant?.connected && merchant.stripeAccountStatus === 'active' && merchant.chargesEnabled,
  )

  return (
    <div
      id="stripe-merchant-config"
      style={{
        backgroundColor: 'var(--color-surface)',
        border: highlighted ? '2px solid var(--brand-primary, #4F46E5)' : '1px solid var(--color-border)',
        borderRadius: 'var(--radius-card)',
        padding: '24px',
        marginBottom: '20px',
      }}
    >
      {/* Header + Status Badge */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
          marginBottom: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              backgroundColor: 'var(--brand-surface, #EEF2FF)',
              color: 'var(--brand-text, #4F46E5)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CreditCard size={20} weight="duotone" />
          </div>
          <div>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: '17px',
                fontWeight: 700,
                margin: 0,
                color: 'var(--color-text-primary)',
              }}
            >
              {isEn ? 'Stripe (Cards, Apple Pay & Subscriptions)' : 'Stripe (Thẻ quốc tế, Apple Pay & Gia hạn hội viên)'}
            </h2>
            <p style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', margin: '2px 0 0' }}>
              {isEn
                ? 'Connect your studio Stripe merchant account to accept international cards and automated member renewals.'
                : 'Kết nối tài khoản Stripe Connect riêng của studio để thu tiền thẻ Visa/Mastercard, Apple Pay, Google Pay và gia hạn gói hội viên tự động.'}
            </p>
          </div>
        </div>

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 10px',
            borderRadius: '999px',
            fontSize: '11.5px',
            fontWeight: 700,
            backgroundColor: isActiveReady
              ? 'var(--state-success-bg, #DCFCE7)'
              : merchant?.connected
              ? '#FEF3C7'
              : 'var(--color-surface-raised)',
            color: isActiveReady
              ? 'var(--state-success-text, #16A34A)'
              : merchant?.connected
              ? '#B45309'
              : 'var(--color-text-secondary)',
            border: '1px solid var(--color-border)',
          }}
        >
          {isLoading
            ? isEn
              ? 'Loading...'
              : 'Đang tải...'
            : isActiveReady
            ? isEn
              ? 'Connected · Active'
              : 'Đã kết nối · Đang hoạt động'
            : merchant?.connected
            ? isEn
              ? 'Connected · Verification pending'
              : 'Đã kết nối · Chờ kích hoạt thu tiền'
            : isEn
            ? 'Not connected'
            : 'Chưa kết nối'}
        </span>
      </div>

      {/* Third-party security note */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '8px',
          padding: '10px 12px',
          borderRadius: '8px',
          backgroundColor: 'var(--color-surface-raised)',
          border: '1px solid var(--color-border)',
          fontSize: '12.5px',
          color: 'var(--color-text-secondary)',
          marginBottom: '18px',
          lineHeight: 1.5,
        }}
      >
        <ShieldCheck size={16} weight="fill" style={{ color: '#4F46E5', flexShrink: 0, marginTop: '2px' }} />
        <span>
          {isEn
            ? 'STUVIN never stores customer payment card numbers. Funds are processed directly through your third-party Stripe Connected Account.'
            : 'STUVIN không lưu trữ thông tin thẻ thanh toán trên hệ thống. Giao dịch học viên được xử lý trực tiếp qua tài khoản Stripe bên thứ ba của riêng studio.'}
        </span>
      </div>

      {/* Feedback alert */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '8px',
            marginBottom: '16px',
            fontSize: '13px',
            backgroundColor: feedback.type === 'success' ? '#ECFDF5' : '#FEF2F2',
            border: `1px solid ${feedback.type === 'success' ? '#A7F3D0' : '#FECACA'}`,
            color: feedback.type === 'success' ? '#065F46' : '#991B1B',
          }}
        >
          {feedback.type === 'success' ? (
            <CheckCircle size={16} weight="fill" style={{ flexShrink: 0, marginTop: '2px' }} />
          ) : (
            <WarningCircle size={16} weight="fill" style={{ flexShrink: 0, marginTop: '2px' }} />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Connected Account Summary */}
      {merchant?.connected && merchant.stripeConnectedAccountId && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: '10px',
            padding: '14px',
            borderRadius: '10px',
            backgroundColor: 'var(--color-surface-raised)',
            border: '1px solid var(--color-border)',
            marginBottom: '18px',
            fontSize: '12.5px',
          }}
        >
          <div>
            <div style={{ color: 'var(--color-text-muted)', marginBottom: '2px' }}>Stripe Account ID</div>
            <div style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              {merchant.stripeConnectedAccountId}
            </div>
          </div>
          {merchant.displayName && (
            <div>
              <div style={{ color: 'var(--color-text-muted)', marginBottom: '2px' }}>
                {isEn ? 'Merchant Name' : 'Tên tài khoản'}
              </div>
              <div style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{merchant.displayName}</div>
            </div>
          )}
          <div>
            <div style={{ color: 'var(--color-text-muted)', marginBottom: '2px' }}>
              {isEn ? 'Card Charges' : 'Thu tiền thẻ (Charges)'}
            </div>
            <div style={{ fontWeight: 700, color: merchant.chargesEnabled ? '#16A34A' : '#D97706' }}>
              {merchant.chargesEnabled ? (isEn ? 'Enabled' : 'Đã bật') : isEn ? 'Pending' : 'Chưa bật'}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--color-text-muted)', marginBottom: '2px' }}>
              {isEn ? 'Payouts' : 'Rút tiền (Payouts)'}
            </div>
            <div style={{ fontWeight: 700, color: merchant.payoutsEnabled ? '#16A34A' : '#D97706' }}>
              {merchant.payoutsEnabled ? (isEn ? 'Enabled' : 'Đã bật') : isEn ? 'Pending' : 'Chưa bật'}
            </div>
          </div>
        </div>
      )}

      {/* Connect / Verify Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setFeedback(null)
          connectMutation.mutate(accountIdInput)
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '540px' }}
      >
        <div>
          <label
            htmlFor="stripe-connected-account-id"
            style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}
          >
            {isEn ? 'Stripe Connected Account ID' : 'Mã tài khoản Stripe Connect (Account ID)'}
          </label>
          <input
            id="stripe-connected-account-id"
            type="text"
            value={accountIdInput}
            onChange={(e) => setAccountIdInput(e.target.value)}
            placeholder="acct_1AbCdEfGhIjKlMnO"
            required
            style={{
              width: '100%',
              padding: '8px 12px',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              fontSize: '14px',
              fontFamily: 'monospace',
            }}
          />
          <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '5px', lineHeight: 1.45 }}>
            {isEn
              ? 'Enter your studio’s own Stripe Connected Account ID (starts with acct_). STUVIN verifies account status directly via Stripe API.'
              : 'Nhập Stripe Connected Account ID riêng của studio (bắt đầu bằng acct_). STUVIN sẽ xác minh trạng thái trực tiếp qua Stripe API.'}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <Button type="submit" variant="primary" disabled={connectMutation.isPending || !accountIdInput.trim()}>
            <ArrowsClockwise size={14} className={connectMutation.isPending ? 'animate-spin' : ''} />
            <span>
              {connectMutation.isPending
                ? isEn
                  ? 'Verifying with Stripe...'
                  : 'Đang xác minh với Stripe...'
                : merchant?.connected
                ? isEn
                  ? 'Verify & Sync Stripe Status'
                  : 'Xác minh & Đồng bộ Stripe'
                : isEn
                ? 'Verify & Connect Stripe'
                : 'Xác minh & Kết nối Stripe'}
            </span>
          </Button>

          {merchant?.connected && (
            <button
              type="button"
              onClick={() => {
                setFeedback(null)
                disconnectMutation.mutate()
              }}
              disabled={disconnectMutation.isPending}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid #FECACA',
                backgroundColor: '#FEF2F2',
                color: '#B91C1C',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Trash size={14} />
              <span>
                {disconnectMutation.isPending
                  ? isEn
                    ? 'Disconnecting...'
                    : 'Đang ngắt kết nối...'
                  : isEn
                  ? 'Disconnect'
                  : 'Ngắt kết nối'}
              </span>
            </button>
          )}
        </div>
      </form>

      {/* Stripe Connect Webhook Endpoint Reference */}
      <div
        style={{
          marginTop: '20px',
          paddingTop: '16px',
          borderTop: '1px solid var(--color-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
          {isEn ? 'Stripe Connect Webhook Endpoint' : 'Địa chỉ Webhook Stripe Connect'}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <code
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              backgroundColor: 'var(--color-surface-raised)',
              border: '1px solid var(--color-border)',
              fontSize: '12px',
              color: 'var(--color-text-primary)',
            }}
          >
            {webhookUrl}
          </code>
          <button
            type="button"
            onClick={handleCopyWebhook}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-text-primary)',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {copiedWebhook ? <Check size={13} weight="bold" color="#16A34A" /> : <Copy size={13} />}
            <span>{copiedWebhook ? (isEn ? 'Copied' : 'Đã sao chép') : isEn ? 'Copy' : 'Sao chép'}</span>
          </button>
        </div>

        <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '4px' }}>
          {isEn ? 'Looking to upgrade your STUVIN software subscription? ' : 'Cần thanh toán nâng cấp gói phần mềm STUVIN? '}
          <Link href="/billing" style={{ color: '#4F46E5', fontWeight: 600, textDecoration: 'underline' }}>
            {isEn ? 'Go to Billing & Subscription' : 'Vào trang Gói cước & Thanh toán'}
          </Link>
        </div>
      </div>
    </div>
  )
}
