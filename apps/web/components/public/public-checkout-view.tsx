'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { CalendarBlank } from '@phosphor-icons/react/dist/csr/CalendarBlank'
import { Clock } from '@phosphor-icons/react/dist/csr/Clock'
import { MapPin } from '@phosphor-icons/react/dist/csr/MapPin'
import { Users } from '@phosphor-icons/react/dist/csr/Users'
import { CheckCircle } from '@phosphor-icons/react/dist/csr/CheckCircle'
import { CaretDown } from '@phosphor-icons/react/dist/csr/CaretDown'
import { Check } from '@phosphor-icons/react/dist/csr/Check'
import { WarningCircle } from '@phosphor-icons/react/dist/csr/WarningCircle'
import { Copy } from '@phosphor-icons/react/dist/csr/Copy'
import { Tag } from '@phosphor-icons/react/dist/csr/Tag'
import { formatCurrencyAmount } from '@stuvin/organization/org-preferences'
import { useRouter } from 'next/navigation'
import { checkoutStatusCopy, parsePublicCheckoutReceipt, parsePublicCheckoutStatus, type PublicCheckoutReceipt } from '@/lib/public-checkout-receipt'
import styles from './public-checkout-view.module.css'

export interface CheckoutData {
  session: {
    id: string
    classScheduleId: string
    name: string
    description: string | null
    startsAt: string
    endsAt: string
    durationMinutes: number
    priceAmount: number | null
    currency: string
    maxCapacity: number | null
    enrolledCount: number
    spotsLeft: number | null
    status: string
  }
  teacher: {
    id: string
    fullName: string
    avatarUrl?: string | null
    bio?: string | null
  } | null
  location: {
    id: string | null
    name: string | null
    address?: string | null
    providedAfterBooking?: boolean
  }
  organization: {
    id: string
    name: string
    slug: string
    logo?: string | null
    timezone: string
    currency: string
  }
}

type BookingSuccessResult = PublicCheckoutReceipt & { organizationId: string; classSessionId: string }

interface AppliedDiscount {
  code: string
  type: string
  value: number
  discountAmount: number
  finalTotal: number
}

interface PublicCheckoutViewProps {
  data: CheckoutData
  locale?: string
}

export function PublicCheckoutView({ data, locale = 'vi' }: PublicCheckoutViewProps) {
  const router = useRouter()
  const isVi = locale === 'vi'

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [confirmEmail, setConfirmEmail] = useState('')
  const [phone, setPhone] = useState('')
  const spotsCount = 1

  const [promoCode, setPromoCode] = useState('')
  const [showPromoInput, setShowPromoInput] = useState(false)
  const [promoLoading, setPromoLoading] = useState(false)
  const [appliedDiscount, setAppliedDiscount] = useState<AppliedDiscount | null>(null)

  const [loading, setLoading] = useState(false)
  const submitting = useRef(false)
  const checkoutAttempt = useRef<{ signature: string; key: string } | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [receiptState, setBookingSuccess] = useState<BookingSuccessResult | null>(null)
  const bookingSuccess = receiptState?.organizationId === data.organization.id && receiptState.classSessionId === data.session.id ? receiptState : null
  const [verifiedToken, setVerifiedToken] = useState<string | null>(null)
  const [receiptReadyFor, setReceiptReadyFor] = useState<string | null>(null)
  const [checkingStatus, setCheckingStatus] = useState(false)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [statusRefresh, setStatusRefresh] = useState(0)
  const [langOpen, setLangOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const setLocaleCookie = (newLocale: 'vi' | 'en') => {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : ''
    const isStuvinDomain = hostname === 'stuvin.com' || hostname.endsWith('.stuvin.com')
    const domainPart = isStuvinDomain ? '; domain=.stuvin.com' : ''
    document.cookie = `stuvin_locale=${newLocale}; path=/; max-age=31536000; SameSite=Lax${domainPart}`
    try { localStorage.setItem('stuvin_locale', newLocale) } catch {}
    setLangOpen(false)
    window.location.reload()
  }

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 2500)
  }

  const { session, teacher, location, organization } = data
  const receiptKey = `STUVIN:checkout-receipt:v1:${organization.id}:${session.id}`
  const receiptVerified = bookingSuccess !== null && bookingSuccess.statusToken === verifiedToken
  const statusCopy = checkoutStatusCopy(receiptVerified ? bookingSuccess.fulfillment.status : null, isVi)
  const canShowPayment = receiptVerified && bookingSuccess.fulfillment.canPay && bookingSuccess.status === 'PENDING'
    && bookingSuccess.fulfillment.holdExpiresAt !== null && Date.parse(bookingSuccess.fulfillment.holdExpiresAt) > Date.now()
  const statusToken = bookingSuccess?.statusToken, receiptInvoiceId = bookingSuccess?.invoiceId
  const receiptAmount = bookingSuccess?.amount, receiptCurrency = bookingSuccess?.currency

  useEffect(() => {
    setBookingSuccess(null); setVerifiedToken(null); setStatusError(null)
    try {
      const stored = sessionStorage.getItem(receiptKey)
      const raw: unknown = stored ? JSON.parse(stored) : null
      const parsed = parsePublicCheckoutReceipt(raw)
      if (parsed) setBookingSuccess({ ...parsed, organizationId: organization.id, classSessionId: session.id })
      else if (stored) sessionStorage.removeItem(receiptKey)
    } catch { /* A blocked storage area must not prevent server-authoritative checkout. */ }
    setReceiptReadyFor(receiptKey)
  }, [receiptKey, organization.id, session.id])

  useEffect(() => {
    if (!bookingSuccess) return
    try { sessionStorage.setItem(receiptKey, JSON.stringify(bookingSuccess)) } catch { /* Checkout still works without browser storage. */ }
  }, [bookingSuccess, receiptKey])

  useEffect(() => {
    if (!statusToken || !receiptInvoiceId || receiptAmount === undefined || !receiptCurrency) return
    const controller = new AbortController()
    let active = true, running = false, terminal = false, timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      if (!active || running) return
      if (timer) clearTimeout(timer)
      if (document.visibilityState === 'hidden') { timer = setTimeout(() => { void poll() }, 4000); return }
      running = true; setCheckingStatus(true)
      const requestController = new AbortController(), abortRequest = () => requestController.abort()
      controller.signal.addEventListener('abort', abortRequest, { once: true })
      const requestDeadline = setTimeout(abortRequest, 10000)
      try {
        const response = await fetch('/api/public/checkout/status', { method: 'POST', cache: 'no-store', signal: requestController.signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: statusToken, invoiceId: receiptInvoiceId, organizationId: organization.id, classSessionId: session.id }) })
        const raw: unknown = await response.json()
        if (!response.ok) { terminal = response.status === 403 || response.status === 404; throw new Error('STATUS_UNAVAILABLE') }
        const projection = parsePublicCheckoutStatus(raw, { invoiceId: receiptInvoiceId, amount: receiptAmount, currency: receiptCurrency })
        if (!projection) throw new Error('STATUS_UNVERIFIED')
        if (!active) return
        setBookingSuccess(current => current?.statusToken === statusToken ? { ...current, ...projection } : current)
        setVerifiedToken(statusToken); setStatusError(null)
        terminal = ['CONFIRMED', 'REVIEW_REQUIRED', 'CANCELLED', 'EXPIRED'].includes(projection.fulfillment.status)
      } catch {
        if (active && !controller.signal.aborted) {
          setVerifiedToken(null)
          setStatusError(isVi ? 'Chưa thể xác minh trạng thái. Vui lòng kiểm tra lại hoặc liên hệ studio với mã tham chiếu.' : 'Status could not be verified. Check again or contact the studio with your reference code.')
        }
      } finally {
        clearTimeout(requestDeadline); controller.signal.removeEventListener('abort', abortRequest)
        running = false
        if (active) { setCheckingStatus(false); if (!terminal) timer = setTimeout(() => { void poll() }, 4000) }
      }
    }
    const onVisibility = () => { if (!terminal && document.visibilityState === 'visible') void poll() }
    document.addEventListener('visibilitychange', onVisibility)
    void poll()
    return () => { active = false; controller.abort(); if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility) }
  }, [statusToken, receiptInvoiceId, receiptAmount, receiptCurrency, organization.id, session.id, isVi, statusRefresh])
  const capacityFull = session.spotsLeft !== null && session.spotsLeft <= 0
  const priceUnavailable = session.priceAmount === null
  const bookingDisabled = loading || capacityFull || priceUnavailable || receiptReadyFor !== receiptKey

  const dateObj = new Date(session.startsAt)
  const dateFormatted = dateObj.toLocaleDateString(isVi ? 'vi-VN' : 'en-US', {
    weekday: 'short',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: organization.timezone,
  })

  const formatTime = (dateString: string) =>
    new Date(dateString).toLocaleTimeString(isVi ? 'vi-VN' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: !isVi,
      timeZone: organization.timezone,
    })

  const timeFormatted = `${formatTime(session.startsAt)} - ${formatTime(session.endsAt)}`

  const unitPrice = session.priceAmount ?? 0
  const subtotal = unitPrice * spotsCount
  const discountAmount = appliedDiscount ? appliedDiscount.discountAmount : 0
  const totalPrice = Math.max(0, subtotal - discountAmount)

  const formattedUnitPrice = priceUnavailable ? (isVi ? 'Chưa cấu hình học phí' : 'Price not configured') : formatCurrencyAmount(unitPrice, {
    currency: session.currency,
    locale: isVi ? 'vi-VN' : 'en-US',
  })

  const formattedTotalPrice = priceUnavailable ? (isVi ? 'Chưa cấu hình học phí' : 'Price not configured') : formatCurrencyAmount(totalPrice, {
    currency: session.currency,
    locale: isVi ? 'vi-VN' : 'en-US',
  })

  const handleApplyPromo = async () => {
    if (priceUnavailable) return
    if (!promoCode.trim()) {
      setErrorMessage(isVi ? 'Vui lòng nhập mã giảm giá' : 'Please enter a promo code')
      return
    }

    setPromoLoading(true)
    setErrorMessage(null)

    try {
      const res = await fetch('/api/public/discounts/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgId: organization.id,
          code: promoCode.trim().toUpperCase(),
          subtotal,
        }),
      })

      const resData = await res.json()
      if (!res.ok || !resData.valid) {
        throw new Error(resData.error || (isVi ? 'Mã giảm giá không hợp lệ' : 'Invalid promo code'))
      }

      setAppliedDiscount(resData)
      setShowPromoInput(false)
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : (isVi ? 'Mã giảm giá không hợp lệ' : 'Invalid promo code'))
    } finally {
      setPromoLoading(false)
    }
  }

  const handleRemovePromo = () => {
    setAppliedDiscount(null)
    setPromoCode('')
    setErrorMessage(null)
  }

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault()
    if (bookingDisabled || submitting.current) return
    setErrorMessage(null)

    if (!firstName.trim() || !lastName.trim() || !email.trim()) {
      setErrorMessage(isVi ? 'Vui lòng điền đầy đủ họ tên và email.' : 'Please fill in your name and email.')
      return
    }

    if (email.trim().toLowerCase() !== confirmEmail.trim().toLowerCase()) {
      setErrorMessage(isVi ? 'Xác nhận email không khớp.' : 'Email confirmation does not match.')
      return
    }

    submitting.current = true
    setLoading(true)

    try {
      const payload = {
        sessionId: session.id, orgId: organization.id, firstName: firstName.trim(), lastName: lastName.trim(),
        email: email.trim().toLowerCase(), phone: phone.trim() || undefined, spotsCount,
        promoCode: appliedDiscount ? appliedDiscount.code : undefined,
      }
      const signature = JSON.stringify(payload)
      const attempt = checkoutAttempt.current?.signature === signature ? checkoutAttempt.current : { signature, key: crypto.randomUUID() }
      checkoutAttempt.current = attempt
      const res = await fetch('/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, idempotencyKey: attempt.key }),
      })

      const resData = await res.json()
      if (!res.ok) {
        throw new Error(resData.error || (isVi ? 'Đặt chỗ không thành công' : 'Booking reservation failed'))
      }
      const receipt = parsePublicCheckoutReceipt(resData)
      if (!receipt) {
        throw new Error(isVi ? 'Chưa xác minh được trạng thái đặt chỗ. Vui lòng kiểm tra lại với studio.' : 'The booking status could not be verified. Please check with the studio.')
      }

      setBookingSuccess({ ...receipt, organizationId: organization.id, classSessionId: session.id })
      setVerifiedToken(receipt.statusToken); setStatusError(null)
      router.refresh()
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : (isVi ? 'Có lỗi xảy ra khi tạo đặt chỗ.' : 'An error occurred.'))
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  const studioHomeUrl = organization.slug ? `/u/${organization.slug}` : '/'

  return (
    <div style={{ minHeight: '100dvh', backgroundColor: '#F8FAFC', color: '#0F172A', fontFamily: 'var(--font-inter, sans-serif)' }}>
      {/* Top Header */}
      <header
        className={styles.header}
        style={{
          width: '100%',
          backgroundColor: '#FFFFFF',
          borderBottom: '1px solid #E2E8F0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Link className={styles.brand} href={studioHomeUrl} style={{ display: 'flex', alignItems: 'center', gap: '8px', textDecoration: 'none' }}>
          {organization.logo ? (
            <Image width={32} height={32} unoptimized
              src={organization.logo}
              alt={organization.name}
              style={{ width: '32px', height: '32px', borderRadius: '6px', objectFit: 'contain' }}
            />
          ) : (
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '6px',
                backgroundColor: '#4F46E5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#FFFFFF',
                fontWeight: 800,
                fontSize: '15px',
              }}
            >
              {organization.name ? organization.name.charAt(0).toUpperCase() : 'S'}
            </div>
          )}
          <span style={{ fontFamily: 'var(--font-manrope, sans-serif)', fontWeight: 800, fontSize: '18px', color: '#0F172A', letterSpacing: '-0.02em' }}>
            {organization.name || 'Studio'}
          </span>
        </Link>

        {/* Right Header items */}
        <div className={styles.headerActions} style={{ display: 'flex', alignItems: 'center' }}>
          {/* Language Selector */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setLangOpen(!langOpen)}
              aria-expanded={langOpen}
              aria-label={isVi ? 'Chọn ngôn ngữ' : 'Choose language'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid #E2E8F0',
                backgroundColor: '#FFFFFF',
                color: '#475569',
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              <span>{isVi ? '🇻🇳 Tiếng Việt' : '🇺🇸 English'}</span>
              <CaretDown size={12} weight="bold" />
            </button>

            {langOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  right: 0,
                  width: '150px',
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '8px',
                  boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)',
                  padding: '4px',
                  zIndex: 100,
                }}
              >
                <button
                  type="button"
                  onClick={() => setLocaleCookie('vi')}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: isVi ? '#EEF2FF' : 'transparent',
                    color: isVi ? '#4F46E5' : '#0F172A',
                    fontSize: '13px',
                    fontWeight: isVi ? 600 : 400,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span>🇻🇳 Tiếng Việt</span>
                  {isVi && <Check size={14} weight="bold" />}
                </button>
                <button
                  type="button"
                  onClick={() => setLocaleCookie('en')}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: !isVi ? '#EEF2FF' : 'transparent',
                    color: !isVi ? '#4F46E5' : '#0F172A',
                    fontSize: '13px',
                    fontWeight: !isVi ? 600 : 400,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span>🇺🇸 English</span>
                  {!isVi && <Check size={14} weight="bold" />}
                </button>
              </div>
            )}
          </div>

          <div className={styles.guest} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', color: '#334155', fontWeight: 500 }}>
            <span>{firstName ? `${firstName} ${lastName}` : (isVi ? 'Khách đặt lịch' : 'Guest Booking')}</span>
            <div style={{ width: '28px', height: '28px', borderRadius: '50%', backgroundColor: '#E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              👤
            </div>
          </div>
        </div>
      </header>

      {/* Sub-header with Studio / Host Identity */}
      <div className={styles.container}>
        <div className={styles.hostIdentity} style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '24px' }}>
          {organization.logo ? (
            <Image width={44} height={44} unoptimized
              src={organization.logo}
              alt={organization.name}
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                objectFit: 'cover',
                border: '1px solid #E2E8F0',
                backgroundColor: '#FFFFFF',
                flexShrink: 0,
              }}
            />
          ) : teacher?.avatarUrl ? (
            <Image width={44} height={44} unoptimized
              src={teacher.avatarUrl}
              alt={teacher.fullName}
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                objectFit: 'cover',
                border: '1px solid #E2E8F0',
                backgroundColor: '#FFFFFF',
                flexShrink: 0,
              }}
            />
          ) : (
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: '#4F46E5',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '18px',
                flexShrink: 0,
              }}
            >
              {organization.name ? organization.name.charAt(0).toUpperCase() : 'S'}
            </div>
          )}
          <div>
            <div style={{ fontSize: '12px', color: '#64748B' }}>
              {teacher?.fullName
                ? (isVi ? `Huấn luyện viên: ${teacher.fullName}` : `Hosted by ${teacher.fullName}`)
                : (isVi ? 'Chưa chỉ định huấn luyện viên' : 'Instructor not assigned')}
            </div>
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#0F172A' }}>
              {organization.name}
            </div>
          </div>
        </div>

        {/* 2-Column Responsive Layout */}
        <div className={styles.layout}>
          {/* ── LEFT COLUMN: Class Details ── */}
          <div
            className={styles.panel}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E2E8F0',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            }}
          >
            <h1
              style={{
                fontFamily: 'var(--font-manrope, sans-serif)',
                fontSize: '24px',
                fontWeight: 800,
                color: '#0F172A',
                margin: '0 0 16px 0',
                lineHeight: 1.3,
              }}
            >
              {session.name}
            </h1>

            {/* Time & Duration Row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '13px', color: '#475569', marginBottom: '20px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CalendarBlank size={16} weight="bold" color="#4F46E5" />
                <span>{dateFormatted}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Clock size={16} weight="bold" color="#4F46E5" />
                <span>{timeFormatted} ({organization.timezone})</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>⏱️ {session.durationMinutes} {isVi ? 'phút' : 'minutes'}</span>
              </div>
            </div>

            {/* Location & Remaining Spots Purple Banner */}
            <div
              style={{
                backgroundColor: '#F8FAFC',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                padding: '16px',
                marginBottom: '24px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: '#EDE9FE',
                    color: '#6D28D9',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <MapPin size={18} weight="fill" />
                </div>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#1E1B4B' }}>
                    {location.name ?? (location.providedAfterBooking
                      ? (isVi ? 'Studio sẽ cung cấp địa điểm' : 'Location will be provided by the studio')
                      : (isVi ? 'Chưa có thông tin địa điểm' : 'Location not provided'))}
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                    {location.address ? `${location.address} • ` : ''}
                    {isVi
                      ? `Giờ hiển thị theo múi giờ studio (${organization.timezone}).`
                      : `Time displayed is in host timezone (${organization.timezone}).`}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: '#EDE9FE',
                    color: '#6D28D9',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Users size={18} weight="fill" />
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#1E1B4B' }}>
                  {session.maxCapacity === null
                    ? (isVi ? 'Không giới hạn số chỗ' : 'No capacity limit')
                    : (isVi ? `Còn ${session.spotsLeft} / ${session.maxCapacity} chỗ trống` : `${session.spotsLeft} of ${session.maxCapacity} spots left`)}
                </div>
              </div>
            </div>

            {/* Description Section */}
            <div>
              <h3 style={{ fontSize: '15px', fontWeight: 700, color: '#0F172A', margin: '0 0 8px 0' }}>
                {isVi ? 'Mô tả buổi học' : 'Description'}
              </h3>
              <p style={{ fontSize: '14px', lineHeight: '1.6', color: '#475569', margin: 0 }}>
                {session.description || (isVi ? 'Studio chưa cung cấp mô tả.' : 'The studio has not provided a description.')}
              </p>
            </div>
          </div>

          {/* ── RIGHT COLUMN: Secure your spot Form ── */}
          <div
            className={styles.panel}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E2E8F0',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            }}
          >
            {bookingSuccess ? (
              /* Success Confirmation Screen */
              <div style={{ textAlign: 'center', padding: '12px 0' }}>
                <div
                  style={{
                    width: '56px',
                    height: '56px',
                    borderRadius: '50%',
                    backgroundColor: receiptVerified && bookingSuccess.fulfillment.status === 'CONFIRMED' ? '#DCFCE7' : '#FEF3C7',
                    color: receiptVerified && bookingSuccess.fulfillment.status === 'CONFIRMED' ? '#16A34A' : '#92400E',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    margin: '0 auto 16px',
                  }}
                >
                  {receiptVerified && bookingSuccess.fulfillment.status === 'CONFIRMED' ? <CheckCircle size={32} weight="fill" /> : <WarningCircle size={32} weight="fill" />}
                </div>

                <h2 aria-live="polite" style={{ fontFamily: 'var(--font-manrope, sans-serif)', fontSize: '20px', fontWeight: 800, color: '#0F172A', margin: '0 0 6px 0' }}>
                  {statusCopy.title}
                </h2>

                <p style={{ fontSize: '13.5px', color: '#64748B', margin: '0 0 20px 0', lineHeight: 1.5 }}>
                  {statusCopy.description}
                </p>
                {statusError ? <p role="alert" style={{ color: '#92400E', fontSize: '13px' }}>{statusError}</p> : null}
                {canShowPayment && !bookingSuccess.qrUrl ? <p style={{ color: '#64748B', fontSize: '13px' }}>{isVi ? 'Studio chưa cung cấp hướng dẫn thanh toán trực tuyến. Vui lòng liên hệ studio.' : 'Online payment instructions are unavailable. Please contact the studio.'}</p> : null}

                {/* VietQR Box or Payment Summary */}
                {canShowPayment && bookingSuccess.qrUrl ? (
                  <div
                    style={{
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                      borderRadius: '14px',
                      padding: '20px',
                      marginBottom: '20px',
                    }}
                  >
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#4F46E5', marginBottom: '12px', letterSpacing: '0.04em' }}>
                      QUÉT MÃ VIETQR QUA APP NGÂN HÀNG (NAPAS 247)
                    </div>
                    <Image width={240} height={240} unoptimized
                      src={bookingSuccess.qrUrl}
                      alt="VietQR Payment"
                      style={{
                        width: '240px',
                        height: 'auto',
                        borderRadius: '10px',
                        margin: '0 auto 16px',
                        display: 'block',
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#FFFFFF',
                        padding: '8px',
                      }}
                    />

                    {/* Bank Details Table */}
                    <div style={{ textAlign: 'left', backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                      {bookingSuccess.bankInfo && (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                            <span>{isVi ? 'Ngân hàng:' : 'Bank:'}</span>
                            <strong style={{ color: '#0F172A' }}>{bookingSuccess.bankInfo.bankCode}</strong>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#475569' }}>
                            <span>{isVi ? 'Số tài khoản:' : 'Account No:'}</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <strong style={{ color: '#0F172A', fontFamily: 'monospace' }}>{bookingSuccess.bankInfo.bankAccount}</strong>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(bookingSuccess.bankInfo!.bankAccount, 'acc')}
                                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', color: '#4F46E5' }}
                                title={isVi ? 'Sao chép' : 'Copy'}
                              >
                                {copiedKey === 'acc' ? <Check size={14} color="#16A34A" weight="bold" /> : <Copy size={14} />}
                              </button>
                            </div>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                            <span>{isVi ? 'Chủ tài khoản:' : 'Holder:'}</span>
                            <strong style={{ color: '#0F172A' }}>{bookingSuccess.bankInfo.accountName}</strong>
                          </div>
                        </>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#475569', borderTop: '1px dashed #E2E8F0', paddingTop: '8px' }}>
                        <span>{isVi ? 'Nội dung CK:' : 'Transfer Memo:'}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <strong style={{ color: '#4F46E5', fontFamily: 'monospace', fontWeight: 700 }}>
                            {bookingSuccess.paymentCode}
                          </strong>
                          {bookingSuccess.paymentCode && (
                            <button
                              type="button"
                              onClick={() => copyToClipboard(bookingSuccess.paymentCode!, 'memo')}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', color: '#4F46E5' }}
                              title={isVi ? 'Sao chép' : 'Copy'}
                            >
                              {copiedKey === 'memo' ? <Check size={14} color="#16A34A" weight="bold" /> : <Copy size={14} />}
                            </button>
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0F172A', borderTop: '1px solid #E2E8F0', paddingTop: '8px', fontSize: '14px', fontWeight: 700 }}>
                        <span>{isVi ? 'Số tiền:' : 'Amount:'}</span>
                        <span style={{ color: '#4F46E5' }}>
                          {formatCurrencyAmount(bookingSuccess.amount, { currency: bookingSuccess.currency, locale: isVi ? 'vi-VN' : 'en-US' })}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* Persisted booking receipt */
                  <div
                    style={{
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                      borderRadius: '14px',
                      padding: '20px',
                      marginBottom: '20px',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ fontSize: '13px', color: '#334155', display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span>{isVi ? 'Mã tham chiếu:' : 'Reference Code:'}</span>
                      <strong style={{ color: '#4F46E5', fontFamily: 'monospace' }}>{bookingSuccess.paymentCode}</strong>
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A', display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span>{isVi ? 'Số tiền hóa đơn:' : 'Invoice Amount:'}</span>
                      <span>{formatCurrencyAmount(bookingSuccess.amount, { currency: bookingSuccess.currency, locale: isVi ? 'vi-VN' : 'en-US' })}</span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748B', borderTop: '1px dashed #CBD5E1', paddingTop: '8px' }}>
                      {isVi
                        ? 'Vui lòng cung cấp mã tham chiếu trên khi liên hệ studio.'
                        : 'Please provide this reference code when contacting the studio.'}
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
                  <button type="button" disabled={checkingStatus} onClick={() => setStatusRefresh(value => value + 1)} style={{ padding: '11px 16px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: '13px', cursor: checkingStatus ? 'wait' : 'pointer' }}>
                    {checkingStatus ? (isVi ? 'Đang kiểm tra…' : 'Checking…') : (isVi ? 'Kiểm tra trạng thái' : 'Check status')}
                  </button>
                  <Link
                    href={studioHomeUrl}
                    style={{
                      padding: '11px 24px',
                      borderRadius: '8px',
                      backgroundColor: '#0F172A',
                      color: '#FFFFFF',
                      fontSize: '13.5px',
                      fontWeight: 600,
                      textDecoration: 'none',
                    }}
                  >
                    {isVi ? 'Quay về lịch học' : 'Back to Schedule'}
                  </Link>
                </div>
              </div>
            ) : (
              /* Booking Form */
              <form onSubmit={handleSubmitBooking}>
                <h2
                  style={{
                    fontFamily: 'var(--font-manrope, sans-serif)',
                    fontSize: '20px',
                    fontWeight: 800,
                    color: '#0F172A',
                    margin: '0 0 16px 0',
                  }}
                >
                  {isVi ? 'Thông tin đặt chỗ' : 'Secure your spot'}
                </h2>

                {errorMessage && (
                  <div
                    style={{
                      backgroundColor: '#FEE2E2',
                      border: '1px solid #FCA5A5',
                      color: '#DC2626',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      fontSize: '13px',
                      marginBottom: '16px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <WarningCircle size={16} weight="bold" />
                    <span role="alert">{errorMessage}</span>
                  </div>
                )}

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    {isVi ? 'Thông tin người tham gia' : 'Contact Details'}
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
                    <input
                      type="text"
                      required
                      aria-label={isVi ? 'Họ và tên đệm' : 'First name'}
                      placeholder={isVi ? 'Họ và tên đệm' : 'First Name'}
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        fontSize: '13.5px',
                        outline: 'none',
                      }}
                    />
                    <input
                      type="text"
                      required
                      aria-label={isVi ? 'Tên' : 'Last name'}
                      placeholder={isVi ? 'Tên' : 'Last Name'}
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        fontSize: '13.5px',
                        outline: 'none',
                      }}
                    />
                  </div>

                  <input
                    type="email"
                    required
                    aria-label={isVi ? 'Địa chỉ email' : 'Email address'}
                    placeholder={isVi ? 'Địa chỉ email' : 'Email address'}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      fontSize: '13.5px',
                      outline: 'none',
                      marginBottom: '10px',
                    }}
                  />

                  <input
                    type="email"
                    required
                    aria-label={isVi ? 'Xác nhận email' : 'Confirm email'}
                    placeholder={isVi ? 'Xác nhận lại email' : 'Confirm Email'}
                    value={confirmEmail}
                    onChange={(e) => setConfirmEmail(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      fontSize: '13.5px',
                      outline: 'none',
                      marginBottom: '10px',
                    }}
                  />

                  <input
                    type="tel"
                    aria-label={isVi ? 'Số điện thoại liên hệ' : 'Phone number'}
                    placeholder={isVi ? 'Số điện thoại liên hệ' : 'Phone number'}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      fontSize: '13.5px',
                      outline: 'none',
                    }}
                  />
                </div>

                {/* Price & Reserve Spot count */}
                <div style={{ padding: '12px 0', borderTop: '1px solid #E2E8F0', borderBottom: '1px solid #E2E8F0', marginBottom: '16px' }}>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#0F172A', marginBottom: '10px' }}>
                    {isVi ? `Học phí: ${formattedUnitPrice}` : `Price: ${formattedUnitPrice}`}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '13.5px', color: '#475569' }}>
                      {isVi ? 'Số lượng vé:' : 'Number of spots:'}
                    </span>
                    <span
                      style={{
                        padding: '4px 10px',
                        borderRadius: '6px',
                        backgroundColor: '#F1F5F9',
                        color: '#0F172A',
                        fontSize: '13px',
                        fontWeight: 700,
                        border: '1px solid #E2E8F0',
                      }}
                    >
                      1 {isVi ? 'chỗ / vé' : 'spot'}
                    </span>
                  </div>
                </div>

                {/* Payment Breakdown */}
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#64748B', marginBottom: '6px' }}>
                    {isVi ? 'Chi tiết thanh toán' : 'Payment'}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13.5px', color: '#475569', marginBottom: '6px' }}>
                    <span>{isVi ? `Vé tham gia x ${spotsCount}` : `Ticket x ${spotsCount}`}</span>
                    <span>{formattedUnitPrice}</span>
                  </div>

                  {appliedDiscount && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13.5px', color: '#16A34A', marginBottom: '6px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Tag size={14} weight="bold" />
                        {appliedDiscount.code} ({appliedDiscount.type === 'PERCENTAGE' ? `-${appliedDiscount.value}%` : `-${appliedDiscount.value}`})
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span>-{formatCurrencyAmount(discountAmount, { currency: session.currency, locale: isVi ? 'vi-VN' : 'en-US' })}</span>
                        <button
                          type="button"
                          onClick={handleRemovePromo}
                          style={{ border: 'none', background: 'none', color: '#DC2626', fontSize: '12px', cursor: 'pointer', padding: 0 }}
                        >
                          {isVi ? 'Gỡ' : 'Remove'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '16px', fontWeight: 800, color: '#0F172A', paddingTop: '8px', borderTop: '1px dashed #E2E8F0' }}>
                    <span>{isVi ? 'Tổng cộng' : 'Total'}</span>
                    <span>{formattedTotalPrice}</span>
                  </div>
                </div>

                {/* Promo Code section */}
                <div style={{ marginBottom: '20px' }}>
                  {!appliedDiscount && (
                    !showPromoInput ? (
                      <button
                        type="button"
                        onClick={() => setShowPromoInput(true)}
                        style={{
                          border: 'none',
                          background: 'none',
                          color: '#4F46E5',
                          fontSize: '13px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          padding: 0,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <Tag size={14} />
                        <span>{isVi ? 'Nhập mã giảm giá >' : 'Apply promo code >'}</span>
                      </button>
                    ) : (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input
                          type="text"
                          placeholder={isVi ? 'Mã ưu đãi (VD: WELCOME10)' : 'Promo code (e.g. WELCOME10)'}
                          value={promoCode}
                          onChange={(e) => setPromoCode(e.target.value)}
                          style={{
                            flex: 1,
                            padding: '8px 12px',
                            borderRadius: '6px',
                            border: '1px solid #CBD5E1',
                            fontSize: '13px',
                            outline: 'none',
                          }}
                        />
                        <button
                          type="button"
                          disabled={promoLoading || priceUnavailable}
                          onClick={handleApplyPromo}
                          style={{
                            padding: '8px 14px',
                            borderRadius: '6px',
                            backgroundColor: '#4F46E5',
                            color: '#FFFFFF',
                            border: 'none',
                            fontSize: '13px',
                            fontWeight: 600,
                            cursor: promoLoading ? 'not-allowed' : 'pointer',
                          }}
                        >
                          {promoLoading ? (isVi ? 'Kiểm tra...' : 'Checking...') : (isVi ? 'Áp dụng' : 'Apply')}
                        </button>
                      </div>
                    )
                  )}
                </div>

                {/* Submit Booking Button */}
                <button
                  type="submit"
                  disabled={bookingDisabled}
                  aria-busy={loading}
                  style={{
                    width: '100%',
                    padding: '12px 20px',
                    borderRadius: '10px',
                    backgroundColor: '#4F46E5',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '15px',
                    fontWeight: 700,
                    cursor: bookingDisabled ? 'not-allowed' : 'pointer',
                    opacity: bookingDisabled ? 0.7 : 1,
                    boxShadow: '0 2px 10px rgba(79, 70, 229, 0.3)',
                    transition: 'all 150ms ease',
                  }}
                >
                  {loading
                    ? (isVi ? 'Đang xử lý...' : 'Processing...')
                    : priceUnavailable
                    ? (isVi ? 'Studio chưa mở bán buổi học' : 'Booking price unavailable')
                    : capacityFull
                    ? (isVi ? 'Lớp học đã hết chỗ' : 'Class is Full')
                    : (isVi ? 'Xác nhận & Đặt chỗ' : 'Complete Booking')}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Footer: Exact match with http://pusw.localhost:4000/ */}
        <footer
          style={{
            paddingTop: '48px',
            paddingBottom: '32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            fontSize: '12px',
            color: '#94A3B8',
            fontFamily: 'var(--font-inter, inherit)',
          }}
        >
          <span>{isVi ? 'Vận hành bởi' : 'Powered by'}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div style={{ width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Image src="/logo-icon.png" width={20} height={20} alt="STUVIN Logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            </div>
            <span style={{ fontFamily: 'var(--font-manrope, sans-serif)', fontWeight: 800, color: '#111827', letterSpacing: '0.02em', fontSize: '12px' }}>
              STUVIN
            </span>
          </div>
        </footer>
      </div>
    </div>
  )
}
