'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  ArrowsClockwise,
  Bank,
  CheckCircle,
  CreditCard,
  X,
  QrCode,
  Copy,
  Check,
  EnvelopeSimple,
  ShieldCheck,
  Globe,
  Lightning,
  FileText,
} from '@phosphor-icons/react'
import { useLocale } from 'next-intl'

interface BillingHistoryItem {
  id: string
  description: string
  currency?: string
  amountUSD: number
  amountVND?: number
  status: string
  date: string
  dueAt?: string | null
  paidAt?: string | null
  paymentCode?: string | null
  provider?: string | null
  qrImageUrl?: string | null
  transferInstructions?: string | null
  bankCode?: string | null
  bankAccount?: string | null
  bankAccountName?: string | null
}

interface PlanOption {
  id: string
  tier: string
  name: string
  priceMonthlyVND: number
  priceAnnualVND?: number
  priceAnnualMonthlyVND?: number
  priceMonthlyUSD?: number
  priceAnnualUSD?: number
  priceAnnualMonthlyUSD?: number
  description: string
  descriptionEn?: string
}

interface BillingData {
  organization: {
    id: string
    name: string
    slug: string
    planTier: string
    currency: string
  }
  subscription: {
    id: string
    planId: string
    status: string
    billingCycle?: string | null
    preferredProvider?: string | null
    autoRenewActive?: boolean
    pendingPlanTier?: string | null
    pendingPlanInvoiceId?: string | null
    currentPeriodStart: string
    currentPeriodEnd: string
  } | null
  paymentGateways?: {
    stripe: boolean
    vietqr: boolean
    paypal?: boolean
    polar?: boolean
    vnpay?: boolean
    manual?: boolean
    stripeConfigured?: boolean
    vietqrConfigured?: boolean
    paypalConfigured?: boolean
    polarConfigured?: boolean
    vnpayConfigured?: boolean
    manualConfigured?: boolean
    defaultProvider?: string | null
    vietqrAccounts?: Array<{
      id?: string
      label?: string
      bankCode: string
      bankAccount: string
      accountName: string
      isPrimary?: boolean
    }>
    paypalAutoRenewPlans?: string[]
    polarProductKeys?: string[]
    manualInvoice?: {
      companyName: string
      taxCode?: string | null
      billingEmail?: string | null
      instructions?: string | null
    } | null
  }
  billingHistory: BillingHistoryItem[]
  availablePlans: PlanOption[]
}

interface BillingClientProps {
  initialData: BillingData
}

type PaymentMethodChoice =
  | 'STRIPE_SUBSCRIPTION'
  | 'STRIPE_ONE_TIME'
  | 'PAYPAL_SUBSCRIPTION'
  | 'PAYPAL_ONE_TIME'
  | 'POLAR'
  | 'VNPAY'
  | 'VIETQR'
  | 'MANUAL'

export function BillingClient({ initialData }: BillingClientProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const router = useRouter()
  const searchParams = useSearchParams()

  const [data] = useState<BillingData>(initialData)
  const [currentTier, setCurrentTier] = useState<string>(initialData.organization.planTier || 'FREE')
  const [currentCycle, setCurrentCycle] = useState<'MONTHLY' | 'YEARLY'>(
    initialData.subscription?.billingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY',
  )
  const [pendingTier, setPendingTier] = useState<string | null>(initialData.subscription?.pendingPlanTier ?? null)
  const [billingHistory, setBillingHistory] = useState<BillingHistoryItem[]>(initialData.billingHistory || [])
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY')

  const pickInitialMethod = (g: BillingData['paymentGateways']): PaymentMethodChoice => {
    if (g?.defaultProvider === 'STRIPE' && g.stripe) return 'STRIPE_SUBSCRIPTION'
    if ((g?.defaultProvider === 'VIETQR' || g?.defaultProvider === 'SEPAY') && g.vietqr) return 'VIETQR'
    if (g?.defaultProvider === 'PAYPAL' && g.paypal) return 'PAYPAL_ONE_TIME'
    if (g?.defaultProvider === 'POLAR' && g.polar) return 'POLAR'
    if (g?.defaultProvider === 'VNPAY' && g.vnpay) return 'VNPAY'
    if (g?.defaultProvider === 'MANUAL' && g.manual) return 'MANUAL'
    if (g?.stripe) return 'STRIPE_SUBSCRIPTION'
    if (g?.vietqr) return 'VIETQR'
    if (g?.paypal) return 'PAYPAL_ONE_TIME'
    if (g?.polar) return 'POLAR'
    if (g?.vnpay) return 'VNPAY'
    if (g?.manual) return 'MANUAL'
    return 'STRIPE_SUBSCRIPTION'
  }

  // Checkout Modal State (Step 2: Choose Payment Method & Cycle after selecting plan)
  const [checkoutPlan, setCheckoutPlan] = useState<PlanOption | null>(null)
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodChoice>(() =>
    pickInitialMethod(initialData.paymentGateways),
  )
  const [selectedVietqrAccountId, setSelectedVietqrAccountId] = useState<string>(
    () =>
      initialData.paymentGateways?.vietqrAccounts?.find((a) => a.isPrimary)?.id ??
      initialData.paymentGateways?.vietqrAccounts?.[0]?.id ??
      '',
  )

  // Modals & States
  const [upgradingPlan, setUpgradingPlan] = useState<string | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const [qrModalInvoice, setQrModalInvoice] = useState<BillingHistoryItem | null>(null)
  const [manualModalInvoice, setManualModalInvoice] = useState<BillingHistoryItem | null>(null)
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [contactModalOpen, setContactModalOpen] = useState(false)
  const autoCheckoutHandledRef = useRef(false)

  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 5500)
  }

  // Auto-open Step-2 Payment Method Checkout Modal when arriving from /pricing -> /register
  useEffect(() => {
    if (autoCheckoutHandledRef.current) return
    const rawPlan = (searchParams.get('plan') || '').trim().toUpperCase()
    const rawCycle = (searchParams.get('cycle') || '').trim().toUpperCase()
    const autoCheckout = searchParams.get('autoCheckout')

    if (!rawPlan) return
    const normalizedTargetTier =
      rawPlan === 'PROFESSIONAL' || rawPlan === 'BUSINESS'
        ? 'PRO'
        : rawPlan === 'ENTERPRISE'
          ? 'SCALE'
          : rawPlan

    if (normalizedTargetTier !== 'STARTER' && normalizedTargetTier !== 'PRO' && normalizedTargetTier !== 'SCALE') {
      return
    }

    const targetCycle: 'MONTHLY' | 'YEARLY' =
      rawCycle === 'YEARLY' || rawCycle === 'ANNUAL' ? 'YEARLY' : 'MONTHLY'
    const matchedPlan = data.availablePlans.find((p) => p.tier.toUpperCase() === normalizedTargetTier)
    if (!matchedPlan) return

    autoCheckoutHandledRef.current = true
    setBillingCycle(targetCycle)

    const isAlreadyOnExactPlanAndCycle =
      currentTier.toUpperCase() === normalizedTargetTier &&
      currentCycle === targetCycle &&
      data.subscription?.status === 'ACTIVE'

    if ((autoCheckout === '1' || autoCheckout === 'true') && !isAlreadyOnExactPlanAndCycle) {
      setSelectedMethod(pickInitialMethod(data.paymentGateways))
      setCheckoutPlan(matchedPlan)
      showToast(
        isVi
          ? `Studio đã sẵn sàng! Chọn phương thức thanh toán để kích hoạt gói STUVIN ${matchedPlan.name} (${targetCycle === 'YEARLY' ? 'Hàng năm -20%' : 'Hàng tháng'}).`
          : `Your Studio is ready! Choose a payment method to activate STUVIN ${matchedPlan.name} (${targetCycle === 'YEARLY' ? 'Annual -20%' : 'Monthly'}).`,
      )
    }
    router.replace('/billing')
  }, [searchParams, data.availablePlans, data.paymentGateways, data.subscription?.status, currentTier, currentCycle, isVi, router])

  useEffect(() => {
    const checkoutStatus = searchParams.get('checkout')
    const mode = searchParams.get('mode')
    const providerParam = searchParams.get('provider')
    const invoiceParam = searchParams.get('invoice')
    const paypalOrderToken = searchParams.get('token')

    if (checkoutStatus === 'paypal' && paypalOrderToken && invoiceParam) {
      void fetch('/api/billing/paypal/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: paypalOrderToken, invoiceId: invoiceParam }),
      })
        .then((r) => r.json())
        .then((res) => {
          if (res.success) {
            if (res.planTier) setCurrentTier(res.planTier)
            setPendingTier(null)
            showToast(
              isVi
                ? 'Đã xác nhận thanh toán PayPal thành công và kích hoạt gói STUVIN!'
                : 'PayPal payment confirmed and STUVIN plan activated!',
            )
            router.refresh()
          } else {
            showToast(
              res.error ||
                (isVi
                  ? 'Đang chờ PayPal xác nhận giao dịch. Gói sẽ tự kích hoạt ngay sau đó.'
                  : 'Awaiting PayPal settlement confirmation.'),
            )
          }
        })
        .catch(() => {
          showToast(
            isVi
              ? 'Đang chờ webhook PayPal xác nhận thanh toán.'
              : 'Awaiting PayPal webhook confirmation.',
          )
        })
        .finally(() => {
          router.replace('/billing')
        })
      return
    }

    if (checkoutStatus === 'paypal_sub') {
      showToast(
        isVi
          ? 'Đã đăng ký gia hạn tự động qua PayPal. Gói STUVIN sẽ kích hoạt ngay khi PayPal xác nhận.'
          : 'PayPal recurring subscription submitted. Your STUVIN plan activates automatically once confirmed.',
      )
      router.replace('/billing')
    } else if (checkoutStatus === 'vnpay') {
      const rsp = searchParams.get('vnp_ResponseCode')
      showToast(
        rsp === '00'
          ? isVi
            ? 'Giao dịch VNPay đã hoàn tất. Hệ thống sẽ kích hoạt gói ngay khi nhận IPN xác thực.'
            : 'VNPay transaction completed. Plan activates automatically upon IPN confirmation.'
          : isVi
            ? 'Giao dịch VNPay chưa hoàn tất hoặc đã bị hủy.'
            : 'VNPay transaction was not completed or cancelled.',
      )
      router.replace('/billing')
    } else if (checkoutStatus === 'success') {
      showToast(
        providerParam === 'polar'
          ? isVi
            ? 'Đã hoàn tất thanh toán qua Polar. Gói STUVIN sẽ kích hoạt ngay khi Polar xác nhận.'
            : 'Polar checkout completed. Your STUVIN plan activates automatically upon confirmation.'
          : mode === 'subscription'
            ? isVi
              ? 'Đã đăng ký thanh toán định kỳ qua Stripe thành công. Gói dịch vụ của bạn sẽ tự động kích hoạt ngay khi Stripe xác nhận.'
              : 'Stripe recurring subscription submitted. Your plan activates automatically once Stripe confirms settlement.'
            : isVi
              ? 'Đã hoàn tất thanh toán qua Stripe. Gói dịch vụ của bạn sẽ được kích hoạt ngay khi đối tác xác nhận.'
              : 'Stripe payment submitted. Your plan will activate automatically once Stripe confirms settlement.',
      )
      router.replace('/billing')
    } else if (checkoutStatus === 'cancelled') {
      showToast(
        isVi
          ? 'Bạn đã hủy phiên thanh toán. Bạn có thể chọn phương thức khác bất kỳ lúc nào.'
          : 'Checkout was cancelled. You can choose another payment method anytime.',
      )
      router.replace('/billing')
    }
  }, [searchParams, isVi, router])

  const copyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text)
    setCopiedField(fieldName)
    setTimeout(() => setCopiedField(null), 2000)
  }

  const executePlanUpgrade = async (
    plan: PlanOption,
    options?: {
      provider?: 'STRIPE' | 'VIETQR' | 'PAYPAL' | 'POLAR' | 'VNPAY' | 'MANUAL'
      autoRenew?: boolean
      cycle?: 'MONTHLY' | 'YEARLY'
      vietqrAccountId?: string
    },
  ) => {
    setUpgradingPlan(plan.id)
    const cycleToUse = options?.cycle ?? billingCycle

    try {
      const res = await fetch('/api/billing/upgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: plan.id,
          tier: plan.tier,
          billingCycle: cycleToUse,
          ...(options?.provider ? { provider: options.provider } : {}),
          ...(options?.autoRenew !== undefined ? { autoRenew: options.autoRenew } : {}),
          ...(options?.vietqrAccountId ? { vietqrAccountId: options.vietqrAccountId } : {}),
        }),
      })

      const json = await res.json()
      if (res.ok) {
        setCheckoutPlan(null)
        if (json.pendingPlanTier) {
          setPendingTier(json.pendingPlanTier)
        }
        if (json.invoice) {
          setBillingHistory((prev) => [json.invoice, ...prev.filter((i) => i.id !== json.invoice.id)])
        }

        if (json.checkoutUrl) {
          showToast(
            isVi
              ? `Đang chuyển hướng sang cổng thanh toán ${json.provider || ''} cho gói ${plan.name}...`
              : `Redirecting to ${json.provider || 'payment'} checkout for ${plan.name} plan...`,
          )
          window.location.href = json.checkoutUrl
          return
        }

        if (json.invoice) {
          if (json.invoice.status === 'PENDING' && json.invoice.qrImageUrl) {
            setQrModalInvoice(json.invoice)
            showToast(
              isVi
                ? `Đã tạo hóa đơn gói ${plan.name}. Vui lòng quét mã VietQR để hoàn tất!`
                : `Invoice generated for ${plan.name} plan. Please scan VietQR to complete payment!`,
            )
          } else if (json.invoice.status === 'PENDING' && json.invoice.provider === 'MANUAL') {
            setManualModalInvoice(json.invoice)
            showToast(
              isVi
                ? `Đã tạo phiếu chuyển khoản doanh nghiệp / VAT cho gói ${plan.name}.`
                : `Enterprise bank / VAT invoice generated for ${plan.name} plan.`,
            )
          } else if (json.invoice.status === 'PENDING') {
            showToast(
              isVi
                ? `Đã tạo hóa đơn chờ thanh toán cho gói ${plan.name}.`
                : `Pending invoice generated for ${plan.name} plan.`,
            )
          } else {
            setCurrentTier(json.planTier)
            setCurrentCycle(cycleToUse)
            setPendingTier(null)
            showToast(
              isVi
                ? `Đã nâng cấp lên gói ${plan.name} thành công!`
                : `Successfully upgraded to ${plan.name} plan!`,
            )
          }
        } else {
          setCurrentTier(json.planTier)
          setCurrentCycle(cycleToUse)
          setPendingTier(null)
          showToast(
            isVi
              ? `Đã chuyển sang gói ${plan.name} thành công!`
              : `Successfully switched to ${plan.name} plan!`,
          )
        }
        router.refresh()
      } else {
        showToast(
          json.error ||
            json.message ||
            (isVi ? 'Không thể nâng cấp gói. Vui lòng thử lại.' : 'Failed to upgrade plan. Please try again.'),
        )
      }
    } catch (err) {
      console.error(err)
      showToast(isVi ? 'Lỗi kết nối khi gửi yêu cầu nâng cấp.' : 'Network error while requesting upgrade.')
    } finally {
      setUpgradingPlan(null)
    }
  }

  const stripeEnabled = Boolean(data.paymentGateways?.stripe)
  const vietqrEnabled = Boolean(data.paymentGateways?.vietqr)
  const paypalEnabled = Boolean(data.paymentGateways?.paypal)
  const polarEnabled = Boolean(data.paymentGateways?.polar)
  const vnpayEnabled = Boolean(data.paymentGateways?.vnpay)
  const manualEnabled = Boolean(data.paymentGateways?.manual)
  const hasAnyGateway =
    stripeEnabled || vietqrEnabled || paypalEnabled || polarEnabled || vnpayEnabled || manualEnabled
  const vietqrAccounts = data.paymentGateways?.vietqrAccounts ?? []

  const getPlanCycleKey = (plan: PlanOption | null, cycle: 'MONTHLY' | 'YEARLY') => {
    if (!plan) return ''
    return `${plan.tier.toUpperCase()}_${cycle}`
  }

  const paypalAutoRenewAvailableForCurrent = Boolean(
    paypalEnabled &&
      checkoutPlan &&
      (data.paymentGateways?.paypalAutoRenewPlans ?? []).includes(getPlanCycleKey(checkoutPlan, billingCycle)),
  )
  const polarAvailableForCurrent = Boolean(
    polarEnabled &&
      checkoutPlan &&
      (data.paymentGateways?.polarProductKeys ?? []).includes(getPlanCycleKey(checkoutPlan, billingCycle)),
  )

  const handlePlanButtonClick = (plan: PlanOption) => {
    if (plan.tier === 'FREE') {
      void executePlanUpgrade(plan, { cycle: 'MONTHLY' })
      return
    }
    setSelectedMethod(pickInitialMethod(data.paymentGateways))
    setCheckoutPlan(plan)
  }

  const handleConfirmCheckoutModal = () => {
    if (!checkoutPlan) return
    if (selectedMethod === 'VIETQR') {
      void executePlanUpgrade(checkoutPlan, {
        provider: 'VIETQR',
        autoRenew: false,
        cycle: billingCycle,
        ...(selectedVietqrAccountId ? { vietqrAccountId: selectedVietqrAccountId } : {}),
      })
    } else if (selectedMethod === 'STRIPE_ONE_TIME') {
      void executePlanUpgrade(checkoutPlan, {
        provider: 'STRIPE',
        autoRenew: false,
        cycle: billingCycle,
      })
    } else if (selectedMethod === 'STRIPE_SUBSCRIPTION') {
      void executePlanUpgrade(checkoutPlan, {
        provider: 'STRIPE',
        autoRenew: true,
        cycle: billingCycle,
      })
    } else if (selectedMethod === 'PAYPAL_SUBSCRIPTION') {
      void executePlanUpgrade(checkoutPlan, {
        provider: 'PAYPAL',
        autoRenew: true,
        cycle: billingCycle,
      })
    } else if (selectedMethod === 'PAYPAL_ONE_TIME') {
      void executePlanUpgrade(checkoutPlan, {
        provider: 'PAYPAL',
        autoRenew: false,
        cycle: billingCycle,
      })
    } else if (selectedMethod === 'POLAR') {
      void executePlanUpgrade(checkoutPlan, {
        provider: 'POLAR',
        autoRenew: true,
        cycle: billingCycle,
      })
    } else if (selectedMethod === 'VNPAY') {
      void executePlanUpgrade(checkoutPlan, {
        provider: 'VNPAY',
        autoRenew: false,
        cycle: billingCycle,
      })
    } else if (selectedMethod === 'MANUAL') {
      void executePlanUpgrade(checkoutPlan, {
        provider: 'MANUAL',
        autoRenew: false,
        cycle: billingCycle,
      })
    }
  }

  const handlePayPendingWithStripe = (item: BillingHistoryItem) => {
    const matchedPlan =
      data.availablePlans.find((p) => item.description.toLowerCase().includes(p.name.toLowerCase())) ||
      data.availablePlans.find((p) => p.tier === pendingTier)
    if (matchedPlan) {
      setSelectedMethod(pickInitialMethod(data.paymentGateways))
      setCheckoutPlan(matchedPlan)
    }
  }

  const formatPlanPrice = (plan: PlanOption, cycle: 'MONTHLY' | 'YEARLY') => {
    if (plan.priceMonthlyVND === 0) {
      return isVi ? '0đ' : '$0'
    }
    if (cycle === 'YEARLY') {
      const annualTotalVnd = plan.priceAnnualVND ?? plan.priceMonthlyVND * 10
      const annualPerMonthVnd = plan.priceAnnualMonthlyVND ?? Math.round(annualTotalVnd / 12)
      const annualTotalUsd = plan.priceAnnualUSD ?? (plan.priceMonthlyUSD ?? 0) * 10
      const annualPerMonthUsd = plan.priceAnnualMonthlyUSD ?? Math.round(annualTotalUsd / 12)
      return isVi ? `${annualPerMonthVnd.toLocaleString('vi-VN')}đ` : `$${annualPerMonthUsd}`
    }
    return isVi
      ? `${plan.priceMonthlyVND.toLocaleString('vi-VN')}đ`
      : `$${(plan.priceMonthlyUSD ?? 0).toLocaleString('en-US')}`
  }

  const formatCheckoutTotal = (plan: PlanOption, cycle: 'MONTHLY' | 'YEARLY') => {
    if (cycle === 'YEARLY') {
      const totalVnd = plan.priceAnnualVND ?? plan.priceMonthlyVND * 10
      const totalUsd = plan.priceAnnualUSD ?? (plan.priceMonthlyUSD ?? 0) * 10
      return isVi
        ? `${totalVnd.toLocaleString('vi-VN')}đ / năm`
        : `$${totalUsd.toLocaleString('en-US')} / year`
    }
    return isVi
      ? `${plan.priceMonthlyVND.toLocaleString('vi-VN')}đ / tháng`
      : `$${(plan.priceMonthlyUSD ?? 0).toLocaleString('en-US')} / month`
  }

  return (
    <div style={{ maxWidth: '980px', margin: '0 auto', padding: '24px 20px 80px', fontFamily: 'var(--font-inter)' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '20px',
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
            padding: '12px 20px',
            borderRadius: '10px',
            boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
            zIndex: 1100,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13.5px',
            fontWeight: 500,
            maxWidth: '440px',
          }}
        >
          <CheckCircle size={18} weight="fill" color="#10B981" style={{ flexShrink: 0 }} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header with Back Button */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Link
            href="/dashboard"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-text-primary)',
              textDecoration: 'none',
            }}
          >
            <ArrowLeft size={16} weight="bold" />
          </Link>
          <h1 style={{ fontFamily: 'var(--font-manrope)', fontSize: '24px', fontWeight: 800, margin: 0, color: 'var(--color-text-primary)' }}>
            {isVi ? 'Gói cước & Thanh toán' : 'Billing & Subscription'}
          </h1>
        </div>

        {data.subscription?.autoRenewActive && currentTier !== 'FREE' && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 12px',
              borderRadius: '999px',
              backgroundColor: '#ECFDF5',
              border: '1px solid #A7F3D0',
              color: '#065F46',
              fontSize: '12px',
              fontWeight: 600,
            }}
          >
            <ArrowsClockwise size={14} weight="bold" />
            <span>
              {isVi
                ? `Đang bật tự động gia hạn (${currentCycle === 'YEARLY' ? 'Hàng năm' : 'Hàng tháng'})`
                : `Auto-renew active (${currentCycle === 'YEARLY' ? 'Yearly' : 'Monthly'})`}
            </span>
          </span>
        )}
      </div>

      {/* ── Section 1: Third-Party Multi-Gateway Security Notice (Zero Card Storage) ── */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '14px',
          padding: '20px 24px',
          marginBottom: '24px',
          boxShadow: 'var(--shadow-card, 0 1px 3px rgba(0,0,0,0.03))',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '16px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', flex: 1, minWidth: '260px' }}>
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
            <ShieldCheck size={20} weight="duotone" />
          </div>
          <div>
            <h2 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 4px 0', color: 'var(--color-text-primary)' }}>
              {isVi ? 'Thanh toán linh hoạt qua cổng bên thứ ba' : 'Flexible Third-Party Payment Gateways'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.5 }}>
              {isVi
                ? 'STUVIN không lưu trữ thông tin thẻ thanh toán trên hệ thống. Khi chọn gói, bạn có thể tự chọn phương thức thanh toán (Stripe tự động gia hạn hàng tháng/năm, trả từng kỳ hoặc chuyển khoản VietQR).'
                : 'STUVIN never stores payment card details. After picking a plan, choose your preferred third-party payment method (Stripe auto-renew monthly/yearly, one-time cycle payment, or VietQR bank transfer).'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {stripeEnabled && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '12px',
                fontWeight: 600,
                padding: '5px 10px',
                borderRadius: '999px',
                backgroundColor: 'var(--color-surface-raised)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text-primary)',
              }}
            >
              <CreditCard size={13} color="#4F46E5" weight="bold" />
              Stripe Checkout
            </span>
          )}
          {vietqrEnabled && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '12px',
                fontWeight: 600,
                padding: '5px 10px',
                borderRadius: '999px',
                backgroundColor: 'var(--color-surface-raised)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text-primary)',
              }}
            >
              <Bank size={13} color="#0D9488" weight="bold" />
              VietQR / SePay
            </span>
          )}
        </div>
      </div>

      {/* Pending Upgrade Banner */}
      {pendingTier && pendingTier !== currentTier && (
        <div
          style={{
            backgroundColor: '#FFFBEB',
            border: '1px solid #FDE68A',
            color: '#92400E',
            borderRadius: '12px',
            padding: '14px 18px',
            marginBottom: '20px',
            fontSize: '13px',
            fontWeight: 500,
          }}
        >
          {isVi
            ? `Bạn đang có yêu cầu nâng cấp lên gói ${pendingTier} chờ hoàn tất thanh toán. Gói hiện tại (${currentTier}) vẫn được giữ nguyên cho đến khi cổng thanh toán xác nhận giao dịch.`
            : `You have a pending upgrade to the ${pendingTier} plan awaiting payment confirmation. Your current plan (${currentTier}) remains active until settlement.`}
        </div>
      )}

      {/* ── Section 2: Select a plan below ── */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '14px',
          padding: '28px 26px',
          marginBottom: '28px',
          boxShadow: 'var(--shadow-card, 0 1px 3px rgba(0,0,0,0.03))',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '22px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 14px 0', color: 'var(--color-text-primary)', fontFamily: 'var(--font-manrope)' }}>
            {isVi ? 'Chọn gói cước & chu kỳ thanh toán' : 'Select a plan & billing cycle'}
          </h2>

          {/* Monthly vs Annual (-20%) Toggle */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px',
              borderRadius: '999px',
              backgroundColor: 'var(--color-surface-raised)',
              border: '1px solid var(--color-border)',
            }}
          >
            <button
              type="button"
              onClick={() => setBillingCycle('MONTHLY')}
              style={{
                padding: '7px 16px',
                borderRadius: '999px',
                border: 'none',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: billingCycle === 'MONTHLY' ? '#4F46E5' : 'transparent',
                color: billingCycle === 'MONTHLY' ? '#FFFFFF' : 'var(--color-text-secondary)',
              }}
            >
              {isVi ? 'Thanh toán hàng tháng' : 'Monthly'}
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('YEARLY')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 16px',
                borderRadius: '999px',
                border: 'none',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: billingCycle === 'YEARLY' ? '#4F46E5' : 'transparent',
                color: billingCycle === 'YEARLY' ? '#FFFFFF' : 'var(--color-text-secondary)',
              }}
            >
              <span>{isVi ? 'Thanh toán hàng năm' : 'Yearly'}</span>
              <span
                style={{
                  fontSize: '10.5px',
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: '999px',
                  backgroundColor: billingCycle === 'YEARLY' ? 'rgba(255,255,255,0.22)' : '#DCFCE7',
                  color: billingCycle === 'YEARLY' ? '#FFFFFF' : '#166534',
                }}
              >
                -20%
              </span>
            </button>
          </div>
        </div>

        {/* Plan Cards Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '16px', marginBottom: '24px' }}>
          {data.availablePlans.map((plan) => {
            const isExactCurrent =
              currentTier === plan.tier &&
              (plan.tier === 'FREE' || currentCycle === billingCycle)
            const isSameTierDifferentCycle =
              currentTier === plan.tier && plan.tier !== 'FREE' && currentCycle !== billingCycle
            const isUpgrading = upgradingPlan === plan.id

            return (
              <div
                key={plan.id}
                style={{
                  border: currentTier === plan.tier ? '2px solid #4F46E5' : '1px solid var(--color-border)',
                  borderRadius: '12px',
                  padding: '22px 18px',
                  textAlign: 'center',
                  backgroundColor: currentTier === plan.tier ? 'var(--color-surface-raised)' : 'var(--color-surface)',
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  minHeight: '220px',
                }}
              >
                {currentTier === plan.tier && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '-10px',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      backgroundColor: '#4F46E5',
                      color: '#FFFFFF',
                      fontSize: '11px',
                      fontWeight: 700,
                      padding: '2px 10px',
                      borderRadius: '12px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {isVi ? 'GÓI HIỆN TẠI' : 'CURRENT PLAN'}
                  </span>
                )}
                <div>
                  <h3 style={{ fontSize: '17px', fontWeight: 700, margin: '0 0 8px 0', color: 'var(--color-text-primary)', fontFamily: 'var(--font-manrope)' }}>
                    {plan.name}
                  </h3>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--color-text-primary)', marginBottom: '4px' }}>
                    {formatPlanPrice(plan, billingCycle)}{' '}
                    <span style={{ fontSize: '12px', fontWeight: 400, color: 'var(--color-text-muted)' }}>
                      {isVi ? '/ tháng' : '/ mo'}
                    </span>
                  </div>
                  {billingCycle === 'YEARLY' && plan.priceMonthlyVND > 0 && (
                    <div style={{ fontSize: '11.5px', color: '#0D9488', fontWeight: 600, marginBottom: '8px' }}>
                      {isVi
                        ? `Thanh toán ${(plan.priceAnnualVND ?? plan.priceMonthlyVND * 10).toLocaleString('vi-VN')}đ / năm`
                        : `Billed $${(plan.priceAnnualUSD ?? (plan.priceMonthlyUSD ?? 0) * 10).toLocaleString('en-US')} / year`}
                    </div>
                  )}
                  <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '6px 0 0', lineHeight: '1.45' }}>
                    {isVi ? plan.description : (plan.descriptionEn ?? plan.description)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handlePlanButtonClick(plan)}
                  disabled={isExactCurrent || isUpgrading}
                  style={{
                    marginTop: '16px',
                    padding: '9px 14px',
                    borderRadius: '8px',
                    border: isExactCurrent ? '1px solid #CBD5E1' : 'none',
                    backgroundColor: isExactCurrent ? '#E2E8F0' : '#4F46E5',
                    color: isExactCurrent ? '#64748B' : '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: isExactCurrent ? 'default' : 'pointer',
                  }}
                >
                  {isExactCurrent
                    ? isVi
                      ? 'Gói hiện tại'
                      : 'Current plan'
                    : isUpgrading
                    ? isVi
                      ? 'Đang xử lý...'
                      : 'Processing...'
                    : isSameTierDifferentCycle
                    ? billingCycle === 'YEARLY'
                      ? isVi
                        ? 'Chuyển sang gói năm (-20%)'
                        : 'Switch to Yearly (-20%)'
                      : isVi
                      ? 'Chuyển sang gói tháng'
                      : 'Switch to Monthly'
                    : isVi
                    ? `Chọn gói ${plan.name}`
                    : `Select ${plan.name}`}
                </button>
              </div>
            )
          })}
        </div>

        {/* OR Divider */}
        <div style={{ display: 'flex', alignItems: 'center', margin: '24px 0', gap: '16px' }}>
          <div style={{ flex: 1, height: '1px', backgroundColor: 'var(--color-border)' }} />
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' }}>{isVi ? 'HOẶC' : 'OR'}</span>
          <div style={{ flex: 1, height: '1px', backgroundColor: 'var(--color-border)' }} />
        </div>

        {/* Contact Support Button */}
        <button
          type="button"
          onClick={() => setContactModalOpen(true)}
          style={{
            width: '100%',
            padding: '12px 20px',
            borderRadius: '10px',
            backgroundColor: 'var(--color-surface-raised)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text-primary)',
            fontSize: '13.5px',
            fontWeight: 600,
            cursor: 'pointer',
            fontFamily: 'var(--font-inter)',
          }}
        >
          {isVi ? 'Có câu hỏi? Liên hệ hỗ trợ STUVIN.' : 'Got a question? Contact STUVIN support.'}
        </button>
      </div>

      {/* ── Section 3: Billing history ── */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '14px',
          padding: '24px',
          boxShadow: 'var(--shadow-card, 0 1px 3px rgba(0,0,0,0.03))',
        }}
      >
        <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 14px 0', color: 'var(--color-text-primary)' }}>
          {isVi ? 'Lịch sử thanh toán gói' : 'Billing history'}
        </h2>

        {!billingHistory || billingHistory.length === 0 ? (
          <div style={{ fontSize: '13.5px', color: 'var(--color-text-muted)' }}>
            {isVi ? 'Chưa có hóa đơn phát sinh nào.' : "You haven't been billed."}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {billingHistory.map((item) => {
              const amountVND = item.amountVND ?? 0
              const isPaid = item.status === 'PAID'
              const isVoid = item.status === 'VOID'

              return (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '14px 16px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--color-surface-raised)',
                    border: '1px solid var(--color-border)',
                    flexWrap: 'wrap',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                      {item.description}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span>{new Date(item.date).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}</span>
                      {item.provider && (
                        <span style={{ fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                          · {item.provider}
                        </span>
                      )}
                      {item.paymentCode && (
                        <span style={{ fontFamily: 'monospace', color: '#4F46E5', fontWeight: 600 }}>
                          #{item.paymentCode}
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                      {item.currency === 'USD' || (!item.currency && !item.amountVND)
                        ? `$${item.amountUSD.toLocaleString(isVi ? 'vi-VN' : 'en-US')}`
                        : `${amountVND.toLocaleString('vi-VN')}đ`}
                    </div>

                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '3px 8px',
                        borderRadius: '12px',
                        backgroundColor: isPaid ? '#DCFCE7' : isVoid ? '#F1F5F9' : '#FEF3C7',
                        color: isPaid ? '#16A34A' : isVoid ? '#64748B' : '#D97706',
                      }}
                    >
                      {isPaid
                        ? isVi
                          ? 'ĐÃ THANH TOÁN'
                          : 'PAID'
                        : isVoid
                        ? isVi
                          ? 'ĐÃ HỦY'
                          : 'VOID'
                        : isVi
                        ? 'CHỜ THANH TOÁN'
                        : 'PENDING'}
                    </span>

                    {!isPaid && !isVoid && amountVND > 0 && item.qrImageUrl && item.bankCode && item.bankAccount && item.paymentCode && (
                      <button
                        type="button"
                        onClick={() => setQrModalInvoice(item)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 12px',
                          borderRadius: '6px',
                          border: '1px solid var(--brand-primary)',
                          backgroundColor: 'var(--brand-surface)',
                          color: 'var(--brand-text)',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <QrCode size={15} weight="bold" />
                        <span>{isVi ? 'Quét mã VietQR' : 'Pay with VietQR'}</span>
                      </button>
                    )}

                    {!isPaid && !isVoid && item.provider === 'MANUAL' && item.transferInstructions && (
                      <button
                        type="button"
                        onClick={() => setManualModalInvoice(item)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 12px',
                          borderRadius: '6px',
                          border: '1px solid #D97706',
                          backgroundColor: '#FFFBEB',
                          color: '#B45309',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <FileText size={15} weight="bold" />
                        <span>{isVi ? 'Xem phiếu chuyển khoản / VAT' : 'View B2B Invoice'}</span>
                      </button>
                    )}

                    {!isPaid && !isVoid && (amountVND > 0 || item.amountUSD > 0) && !item.qrImageUrl && item.provider !== 'MANUAL' && hasAnyGateway && (
                      <button
                        type="button"
                        onClick={() => handlePayPendingWithStripe(item)}
                        disabled={Boolean(upgradingPlan)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 12px',
                          borderRadius: '6px',
                          border: '1px solid #4F46E5',
                          backgroundColor: '#4F46E5',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <span>{isVi ? 'Thanh toán ngay' : 'Pay now'}</span>
                        <ArrowSquareOut size={14} weight="bold" />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ── Step 2 Modal: Choose Payment Method & Billing Cycle ── */}
      {checkoutPlan && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1050,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              borderRadius: '16px',
              border: '1px solid var(--color-border)',
              width: '100%',
              maxWidth: '520px',
              padding: '26px',
              boxShadow: '0 24px 48px rgba(0,0,0,0.22)',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div>
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 800, margin: 0, color: 'var(--color-text-primary)' }}>
                  {isVi ? `Thanh toán gói ${checkoutPlan.name}` : `Checkout — ${checkoutPlan.name} Plan`}
                </h3>
                <p style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', margin: '3px 0 0' }}>
                  {isVi ? 'Chọn chu kỳ và phương thức thanh toán phù hợp với studio của bạn' : 'Choose your billing cycle and preferred payment method'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutPlan(null)}
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '4px' }}
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            {/* Cycle selector inside modal */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '10px',
                marginBottom: '18px',
              }}
            >
              {(['MONTHLY', 'YEARLY'] as const).map((cycleOption) => {
                const active = billingCycle === cycleOption
                return (
                  <button
                    key={cycleOption}
                    type="button"
                    onClick={() => setBillingCycle(cycleOption)}
                    style={{
                      textAlign: 'left',
                      padding: '12px 14px',
                      borderRadius: '10px',
                      border: active ? '2px solid #4F46E5' : '1px solid var(--color-border)',
                      backgroundColor: active ? 'var(--brand-surface, #EEF2FF)' : 'var(--color-surface-raised)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                        {cycleOption === 'MONTHLY'
                          ? isVi
                            ? 'Hàng tháng'
                            : 'Monthly'
                          : isVi
                          ? 'Hàng năm'
                          : 'Yearly'}
                      </span>
                      {cycleOption === 'YEARLY' && (
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '2px 6px',
                            borderRadius: '999px',
                            backgroundColor: '#DCFCE7',
                            color: '#166534',
                          }}
                        >
                          -20%
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#4F46E5' }}>
                      {formatCheckoutTotal(checkoutPlan, cycleOption)}
                    </div>
                  </button>
                )
              })}
            </div>

            {/* Payment Method Options */}
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--color-text-primary)', marginBottom: '10px' }}>
              {isVi ? 'Chọn phương thức thanh toán' : 'Select payment method'}
            </div>

            {!hasAnyGateway ? (
              <div
                style={{
                  padding: '14px',
                  borderRadius: '10px',
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '13px',
                  marginBottom: '18px',
                }}
              >
                {isVi
                  ? 'Hệ thống chưa bật cổng thanh toán nào. Vui lòng liên hệ quản trị STUVIN để bật Stripe hoặc VietQR.'
                  : 'No third-party payment gateway is currently enabled. Please contact STUVIN Admin.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '18px' }}>
                {stripeEnabled && (
                  <>
                    {/* Option 1: Stripe Auto-Renew Subscription */}
                    <button
                      type="button"
                      onClick={() => setSelectedMethod('STRIPE_SUBSCRIPTION')}
                      style={{
                        textAlign: 'left',
                        padding: '14px 16px',
                        borderRadius: '10px',
                        border: selectedMethod === 'STRIPE_SUBSCRIPTION' ? '2px solid #4F46E5' : '1px solid var(--color-border)',
                        backgroundColor: selectedMethod === 'STRIPE_SUBSCRIPTION' ? 'var(--brand-surface, #EEF2FF)' : 'var(--color-surface-raised)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '12px',
                      }}
                    >
                      <ArrowsClockwise size={20} color="#4F46E5" weight="bold" style={{ flexShrink: 0, marginTop: '2px' }} />
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                            {isVi ? 'Stripe — Tự động gia hạn định kỳ' : 'Stripe — Automatic Recurring Billing'}
                          </span>
                          <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', backgroundColor: '#DCFCE7', color: '#166534' }}>
                            {isVi ? 'Khuyên dùng' : 'Recommended'}
                          </span>
                        </div>
                        <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '4px 0 0', lineHeight: 1.45 }}>
                          {isVi
                            ? `Thẻ Visa/Mastercard, Apple Pay, Google Pay. Tự động thu tiền ${billingCycle === 'YEARLY' ? 'mỗi năm' : 'mỗi tháng'} qua Stripe — hủy bất kỳ lúc nào.`
                            : `Visa/Mastercard, Apple Pay, Google Pay. Auto-renews ${billingCycle === 'YEARLY' ? 'annually' : 'monthly'} via Stripe — cancel anytime.`}
                        </p>
                      </div>
                    </button>

                    {/* Option 2: Stripe Single-Cycle Payment */}
                    <button
                      type="button"
                      onClick={() => setSelectedMethod('STRIPE_ONE_TIME')}
                      style={{
                        textAlign: 'left',
                        padding: '14px 16px',
                        borderRadius: '10px',
                        border: selectedMethod === 'STRIPE_ONE_TIME' ? '2px solid #4F46E5' : '1px solid var(--color-border)',
                        backgroundColor: selectedMethod === 'STRIPE_ONE_TIME' ? 'var(--brand-surface, #EEF2FF)' : 'var(--color-surface-raised)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '12px',
                      }}
                    >
                      <CreditCard size={20} color="#4F46E5" weight="duotone" style={{ flexShrink: 0, marginTop: '2px' }} />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                          {isVi ? 'Stripe — Thanh toán 1 lần cho chu kỳ này' : 'Stripe — One-Time Cycle Payment'}
                        </div>
                        <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '4px 0 0', lineHeight: 1.45 }}>
                          {isVi
                            ? `Chỉ trả 1 lần cho ${billingCycle === 'YEARLY' ? '1 năm' : '1 tháng'} hiện tại qua Stripe Checkout, không tự trừ tiền kỳ kế tiếp.`
                            : `Pay once for the current ${billingCycle === 'YEARLY' ? 'year' : 'month'} via Stripe Checkout without automatic renewal.`}
                        </p>
                      </div>
                    </button>
                  </>
                )}

                {vietqrEnabled && (
                  <div
                    style={{
                      borderRadius: '10px',
                      border: selectedMethod === 'VIETQR' ? '2px solid #0D9488' : '1px solid var(--color-border)',
                      backgroundColor: selectedMethod === 'VIETQR' ? '#F0FDFA' : 'var(--color-surface-raised)',
                      overflow: 'hidden',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedMethod('VIETQR')}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '14px 16px',
                        border: 'none',
                        backgroundColor: 'transparent',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '12px',
                      }}
                    >
                      <QrCode size={20} color="#0D9488" weight="duotone" style={{ flexShrink: 0, marginTop: '2px' }} />
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                            {isVi ? 'VietQR / SePay — Chuyển khoản ngân hàng 24/7' : 'VietQR / SePay — Vietnamese Bank Transfer'}
                          </span>
                          <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', backgroundColor: '#CCFBF1', color: '#0F766E' }}>
                            0% fee
                          </span>
                        </div>
                        <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '4px 0 0', lineHeight: 1.45 }}>
                          {isVi
                            ? 'Quét mã QR bằng ứng dụng ngân hàng bất kỳ tại Việt Nam, đối soát tự động 24/7.'
                            : 'Scan with any Vietnamese banking app for instant automated reconciliation.'}
                        </p>
                      </div>
                    </button>

                    {selectedMethod === 'VIETQR' && vietqrAccounts.length > 1 && (
                      <div style={{ padding: '0 16px 14px 48px' }}>
                        <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#0F766E', marginBottom: '6px' }}>
                          {isVi ? 'Chọn ngân hàng nhận của STUVIN:' : 'Choose STUVIN receiving bank:'}
                        </label>
                        <select
                          value={selectedVietqrAccountId}
                          onChange={(e) => setSelectedVietqrAccountId(e.target.value)}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '7px',
                            border: '1px solid #99F6E4',
                            backgroundColor: '#FFFFFF',
                            fontSize: '12.5px',
                            color: '#0F172A',
                          }}
                        >
                          {vietqrAccounts.map((acc) => (
                            <option key={acc.id ?? acc.bankAccount} value={acc.id ?? acc.bankAccount}>
                              {acc.bankCode} — {acc.bankAccount} ({acc.accountName}
                              {acc.label ? ` • ${acc.label}` : ''})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {paypalEnabled && (
                  <>
                    {paypalAutoRenewAvailableForCurrent && (
                      <button
                        type="button"
                        onClick={() => setSelectedMethod('PAYPAL_SUBSCRIPTION')}
                        style={{
                          textAlign: 'left',
                          padding: '14px 16px',
                          borderRadius: '10px',
                          border: selectedMethod === 'PAYPAL_SUBSCRIPTION' ? '2px solid #0284C7' : '1px solid var(--color-border)',
                          backgroundColor: selectedMethod === 'PAYPAL_SUBSCRIPTION' ? '#F0F9FF' : 'var(--color-surface-raised)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '12px',
                        }}
                      >
                        <Globe size={20} color="#0284C7" weight="duotone" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div style={{ flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                              {isVi ? 'PayPal — Tự động gia hạn định kỳ (USD)' : 'PayPal — Recurring Subscription (USD)'}
                            </span>
                            <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', backgroundColor: '#E0F2FE', color: '#0369A1' }}>
                              Auto-Renew
                            </span>
                          </div>
                          <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '4px 0 0', lineHeight: 1.45 }}>
                            {isVi
                              ? `Tự động gia hạn ${billingCycle === 'YEARLY' ? 'mỗi năm' : 'mỗi tháng'} qua ví PayPal, không lưu thẻ trên STUVIN.`
                              : `Auto-renews ${billingCycle === 'YEARLY' ? 'annually' : 'monthly'} via PayPal Subscriptions.`}
                          </p>
                        </div>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedMethod('PAYPAL_ONE_TIME')}
                      style={{
                        textAlign: 'left',
                        padding: '14px 16px',
                        borderRadius: '10px',
                        border: selectedMethod === 'PAYPAL_ONE_TIME' ? '2px solid #0284C7' : '1px solid var(--color-border)',
                        backgroundColor: selectedMethod === 'PAYPAL_ONE_TIME' ? '#F0F9FF' : 'var(--color-surface-raised)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '12px',
                      }}
                    >
                      <Globe size={20} color="#0284C7" weight="duotone" style={{ flexShrink: 0, marginTop: '2px' }} />
                      <div style={{ flex: 1 }}>
                        <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                          {isVi ? 'PayPal — Thanh toán ví PayPal / Thẻ quốc tế (USD)' : 'PayPal — One-Time Checkout (USD)'}
                        </span>
                        <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '4px 0 0', lineHeight: 1.45 }}>
                          {isVi
                            ? `Thanh toán bằng USD ($${billingCycle === 'YEARLY' ? checkoutPlan.priceAnnualUSD ?? 0 : checkoutPlan.priceMonthlyUSD ?? 0}) qua cổng PayPal chính thức.`
                            : `Pay in USD ($${billingCycle === 'YEARLY' ? checkoutPlan.priceAnnualUSD ?? 0 : checkoutPlan.priceMonthlyUSD ?? 0}) via official PayPal Checkout.`}
                        </p>
                      </div>
                    </button>
                  </>
                )}

                {polarAvailableForCurrent && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('POLAR')}
                    style={{
                      textAlign: 'left',
                      padding: '14px 16px',
                      borderRadius: '10px',
                      border: selectedMethod === 'POLAR' ? '2px solid #7C3AED' : '1px solid var(--color-border)',
                      backgroundColor: selectedMethod === 'POLAR' ? '#F5F3FF' : 'var(--color-surface-raised)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '12px',
                    }}
                  >
                    <ShieldCheck size={20} color="#7C3AED" weight="duotone" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                          {isVi ? 'Polar.sh — Tự động gia hạn & Hóa đơn thuế quốc tế' : 'Polar.sh — Global MoR & Auto-Renew'}
                        </span>
                        <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', backgroundColor: '#EDE9FE', color: '#6D28D9' }}>
                          Merchant of Record
                        </span>
                      </div>
                      <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '4px 0 0', lineHeight: 1.45 }}>
                        {isVi
                          ? 'Thanh toán toàn cầu bằng USD qua Polar, tự động xuất hóa đơn thuế VAT/Sales Tax và gia hạn định kỳ.'
                          : 'Global USD checkout with automatic VAT/Sales Tax invoicing and recurring billing via Polar.'}
                      </p>
                    </div>
                  </button>
                )}

                {vnpayEnabled && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('VNPAY')}
                    style={{
                      textAlign: 'left',
                      padding: '14px 16px',
                      borderRadius: '10px',
                      border: selectedMethod === 'VNPAY' ? '2px solid #DC2626' : '1px solid var(--color-border)',
                      backgroundColor: selectedMethod === 'VNPAY' ? '#FEF2F2' : 'var(--color-surface-raised)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '12px',
                    }}
                  >
                    <Lightning size={20} color="#DC2626" weight="duotone" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ flex: 1 }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                        {isVi ? 'VNPay — Thẻ ATM nội địa / VNPAY-QR / Mobile Banking' : 'VNPay — Domestic ATM / VNPAY-QR'}
                      </span>
                      <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '4px 0 0', lineHeight: 1.45 }}>
                        {isVi
                          ? 'Thanh toán trực tuyến bằng VND qua cổng VNPay 2.1.0, tự động kích hoạt sau khi xác nhận IPN.'
                          : 'Online VND payment via VNPay 2.1.0 with automated IPN activation.'}
                      </p>
                    </div>
                  </button>
                )}

                {manualEnabled && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('MANUAL')}
                    style={{
                      textAlign: 'left',
                      padding: '14px 16px',
                      borderRadius: '10px',
                      border: selectedMethod === 'MANUAL' ? '2px solid #D97706' : '1px solid var(--color-border)',
                      backgroundColor: selectedMethod === 'MANUAL' ? '#FFFBEB' : 'var(--color-surface-raised)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '12px',
                    }}
                  >
                    <FileText size={20} color="#D97706" weight="duotone" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ flex: 1 }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                        {isVi ? 'Chuyển khoản doanh nghiệp & Xuất hóa đơn VAT' : 'Enterprise Bank Transfer & VAT Invoice'}
                      </span>
                      <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '4px 0 0', lineHeight: 1.45 }}>
                        {isVi
                          ? 'Nhận thông tin tài khoản công ty STUVIN + mã tham chiếu để kế toán chuyển khoản và yêu cầu xuất hóa đơn VAT.'
                          : 'Receive STUVIN corporate bank details & invoice reference for B2B wire transfer and VAT invoicing.'}
                      </p>
                    </div>
                  </button>
                )}
              </div>
            )}

            {/* Modal Footer */}
            <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
              <button
                type="button"
                onClick={() => setCheckoutPlan(null)}
                disabled={Boolean(upgradingPlan)}
                style={{
                  padding: '11px 16px',
                  borderRadius: '8px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'transparent',
                  color: 'var(--color-text-primary)',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isVi ? 'Hủy' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmCheckoutModal}
                disabled={!hasAnyGateway || Boolean(upgradingPlan)}
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '11px 18px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor:
                    selectedMethod === 'VIETQR'
                      ? '#0D9488'
                      : selectedMethod === 'PAYPAL_SUBSCRIPTION' || selectedMethod === 'PAYPAL_ONE_TIME'
                        ? '#0284C7'
                        : selectedMethod === 'POLAR'
                          ? '#7C3AED'
                          : selectedMethod === 'VNPAY'
                            ? '#DC2626'
                            : selectedMethod === 'MANUAL'
                              ? '#D97706'
                              : '#4F46E5',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: !hasAnyGateway || Boolean(upgradingPlan) ? 'not-allowed' : 'pointer',
                  opacity: !hasAnyGateway || Boolean(upgradingPlan) ? 0.6 : 1,
                }}
              >
                <span>
                  {upgradingPlan
                    ? isVi
                      ? 'Đang khởi tạo phiên thanh toán...'
                      : 'Starting checkout...'
                    : selectedMethod === 'VIETQR'
                      ? isVi
                        ? 'Tạo mã VietQR thanh toán'
                        : 'Generate VietQR Code'
                      : selectedMethod === 'PAYPAL_SUBSCRIPTION' || selectedMethod === 'PAYPAL_ONE_TIME'
                        ? isVi
                          ? 'Tiếp tục sang PayPal'
                          : 'Continue to PayPal'
                        : selectedMethod === 'POLAR'
                          ? isVi
                            ? 'Tiếp tục sang Polar Checkout'
                            : 'Continue to Polar Checkout'
                          : selectedMethod === 'VNPAY'
                            ? isVi
                              ? 'Tiếp tục sang cổng VNPay'
                              : 'Continue to VNPay'
                            : selectedMethod === 'MANUAL'
                              ? isVi
                                ? 'Tạo phiếu chuyển khoản / VAT'
                                : 'Create B2B Invoice Request'
                              : isVi
                                ? 'Tiếp tục sang Stripe Checkout'
                                : 'Continue to Stripe Checkout'}
                </span>
                {!upgradingPlan && <ArrowRight size={15} weight="bold" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Manual / Enterprise VAT Invoice Modal ── */}
      {manualModalInvoice && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              borderRadius: '16px',
              border: '1px solid var(--color-border)',
              width: '100%',
              maxWidth: '500px',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.15)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileText size={22} color="#D97706" weight="bold" />
                <h3 style={{ fontSize: '16.5px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                  {isVi ? 'Phiếu chuyển khoản doanh nghiệp & VAT' : 'Enterprise Bank Transfer & VAT Invoice'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setManualModalInvoice(null)}
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '4px' }}
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <div
              style={{
                padding: '14px',
                borderRadius: '10px',
                backgroundColor: '#FFFBEB',
                border: '1px solid #FDE68A',
                fontSize: '13px',
                lineHeight: 1.65,
                whiteSpace: 'pre-line',
                color: '#78350F',
                marginBottom: '14px',
              }}
            >
              {manualModalInvoice.transferInstructions}
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              {manualModalInvoice.paymentCode && (
                <button
                  type="button"
                  onClick={() => copyToClipboard(manualModalInvoice.paymentCode!, 'manual_code')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '9px 14px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-surface-raised)',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {copiedField === 'manual_code' ? <Check size={15} color="#059669" /> : <Copy size={15} />}
                  <span>
                    {copiedField === 'manual_code'
                      ? isVi
                        ? 'Đã sao chép mã tham chiếu'
                        : 'Reference copied'
                      : isVi
                        ? `Sao chép mã ${manualModalInvoice.paymentCode}`
                        : `Copy ref ${manualModalInvoice.paymentCode}`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setManualModalInvoice(null)}
                style={{
                  padding: '9px 16px',
                  borderRadius: '8px',
                  border: 0,
                  backgroundColor: '#0F172A',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isVi ? 'Đã hiểu' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── VietQR Payment Modal ── */}
      {qrModalInvoice?.qrImageUrl && qrModalInvoice.bankCode && qrModalInvoice.bankAccount && qrModalInvoice.paymentCode && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              borderRadius: '16px',
              border: '1px solid var(--color-border)',
              width: '100%',
              maxWidth: '460px',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.15)',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <QrCode size={22} color="#4F46E5" weight="bold" />
                <h3 style={{ fontSize: '16.5px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                  {isVi ? 'Thanh toán chuyển khoản VietQR' : 'VietQR Transfer Payment'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQrModalInvoice(null)}
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '4px' }}
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            {(() => {
              const amountVND = qrModalInvoice.amountVND ?? 0
              const transferContent = qrModalInvoice.paymentCode!
              const qrUrl = qrModalInvoice.qrImageUrl!

              return (
                <div>
                  <div style={{ textAlign: 'center', marginBottom: '16px' }}>
                    <div
                      style={{
                        display: 'inline-block',
                        padding: '10px',
                        backgroundColor: '#FFFFFF',
                        borderRadius: '12px',
                        border: '1px solid #E2E8F0',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
                      }}
                    >
                      <img
                        src={qrUrl}
                        alt="VietQR Payment"
                        style={{ width: '230px', height: '230px', display: 'block', objectFit: 'contain' }}
                      />
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '6px' }}>
                      {isVi ? 'Quét mã bằng app ngân hàng bất kỳ để thanh toán tự động' : 'Scan with any banking app'}
                    </div>
                  </div>

                  {/* Transfer Details with Quick Copy */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '20px' }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        backgroundColor: 'var(--color-surface-raised)',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                      }}
                    >
                      <span style={{ color: 'var(--color-text-secondary)' }}>{isVi ? 'Ngân hàng:' : 'Bank:'}</span>
                      <strong style={{ color: 'var(--color-text-primary)' }}>{qrModalInvoice.bankCode}</strong>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        backgroundColor: 'var(--color-surface-raised)',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                      }}
                    >
                      <span style={{ color: 'var(--color-text-secondary)' }}>{isVi ? 'Số tài khoản:' : 'Account number:'}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <strong style={{ color: 'var(--color-text-primary)', fontFamily: 'monospace', fontSize: '13px' }}>{qrModalInvoice.bankAccount}</strong>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(qrModalInvoice.bankAccount!, 'account')}
                          style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#4F46E5', padding: '2px' }}
                        >
                          {copiedField === 'account' ? <Check size={14} weight="bold" color="#10B981" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        backgroundColor: 'var(--color-surface-raised)',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                      }}
                    >
                      <span style={{ color: 'var(--color-text-secondary)' }}>{isVi ? 'Số tiền:' : 'Amount:'}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <strong style={{ color: '#16A34A', fontSize: '14px' }}>{amountVND.toLocaleString('vi-VN')}đ</strong>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(String(amountVND), 'amount')}
                          style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#4F46E5', padding: '2px' }}
                        >
                          {copiedField === 'amount' ? <Check size={14} weight="bold" color="#10B981" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        backgroundColor: 'var(--color-surface-raised)',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                      }}
                    >
                      <span style={{ color: 'var(--color-text-secondary)' }}>{isVi ? 'Nội dung chuyển:' : 'Transfer note:'}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <strong style={{ color: '#4F46E5', fontFamily: 'monospace', fontSize: '12.5px' }}>{transferContent}</strong>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(transferContent, 'content')}
                          style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#4F46E5', padding: '2px' }}
                        >
                          {copiedField === 'content' ? <Check size={14} weight="bold" color="#10B981" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginBottom: '12px' }}>
                    {isVi
                      ? 'Hóa đơn chỉ được ghi nhận đã thanh toán sau khi ngân hàng xác nhận giao dịch.'
                      : 'The invoice is marked paid only after the bank confirms the transfer.'}
                  </p>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <button
                      type="button"
                      onClick={() => setQrModalInvoice(null)}
                      style={{
                        flex: 1,
                        padding: '10px 16px',
                        borderRadius: '8px',
                        border: '1px solid var(--color-border)',
                        backgroundColor: 'transparent',
                        color: 'var(--color-text-primary)',
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {isVi ? 'Đóng' : 'Close'}
                    </button>
                  </div>
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {/* ── Contact Support Modal ── */}
      {contactModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              borderRadius: '16px',
              border: '1px solid var(--color-border)',
              width: '100%',
              maxWidth: '420px',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.15)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <EnvelopeSimple size={20} color="#4F46E5" weight="bold" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                  {isVi ? 'Hỗ trợ khách hàng STUVIN' : 'STUVIN Customer Support'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setContactModalOpen(false)}
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '4px' }}
              >
                <X size={18} weight="bold" />
              </button>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.55, marginBottom: '18px' }}>
              {isVi
                ? 'Bạn cần tư vấn gói cước, xuất hóa đơn VAT cho công ty hoặc nâng cấp nhiều chi nhánh? Liên hệ trực tiếp với đội ngũ STUVIN:'
                : 'Need help choosing a plan, company VAT invoices, or multi-location discounts? Reach out to the STUVIN team:'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '18px', fontSize: '13px' }}>
              <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--color-surface-raised)' }}>
                Email: <strong>support@stuvin.com</strong>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setContactModalOpen(false)}
              style={{
                width: '100%',
                padding: '10px 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#4F46E5',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isVi ? 'Đóng' : 'Close'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
