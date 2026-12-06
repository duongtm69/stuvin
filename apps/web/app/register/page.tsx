'use client'

import React, { useState, useEffect, useMemo, Suspense } from 'react'
import { authClient } from '@/lib/auth-client'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { switchLocale } from '@/lib/locale-client'
import {
  CheckCircle,
  ArrowRight,
  Buildings,
  User,
  Globe,
  Lock,
  Eye,
  EyeSlash,
  Sparkle,
  ArrowLeft,
  CircleNotch,
  WarningCircle,
  ShieldCheck,
} from '@phosphor-icons/react'
import { getTimezoneOptions, getCurrencyOptions } from '@/lib/i18n-options'

// Industry Options
const INDUSTRY_OPTIONS = [
  { value: 'yoga', label: 'Yoga' },
  { value: 'pilates', label: 'Pilates' },
  { value: 'dance', label: 'Dance' },
  { value: 'fitness_gym', label: 'Fitness / Gym' },
  { value: 'martial_arts', label: 'Martial Arts' },
  { value: 'boxing', label: 'Boxing / Kickboxing' },
  { value: 'swimming', label: 'Swimming' },
  { value: 'climbing', label: 'Climbing' },
  { value: 'crossfit', label: 'CrossFit' },
  { value: 'personal_training', label: 'Personal Training' },
  { value: 'wellness_spa', label: 'Wellness / Spa' },
  { value: 'other', label: 'Other' },
]

// Number of Employees Options
const EMPLOYEE_OPTIONS = [
  { value: 'not_opened', label: "I Haven't Opened Yet" },
  { value: 'only_me', label: 'Only Me' },
  { value: 'less_than_3', label: 'Less than 3' },
  { value: '3_5', label: '3-5' },
  { value: '6_10', label: '6-10' },
  { value: '11_15', label: '11-15' },
  { value: '16_25', label: '16-25' },
  { value: '26_plus', label: '26+' },
]

// How did you find out about us Options
const LEAD_SOURCE_OPTIONS = [
  { value: 'facebook_group', label: 'Facebook Group' },
  { value: 'referral', label: 'Referral' },
  { value: 'facebook_ad', label: 'Facebook Ad' },
  { value: 'instagram_ad', label: 'Instagram Ad' },
  { value: 'internet_search', label: 'Internet search' },
  { value: 'sales_team', label: 'STUVIN Sales Team' },
  { value: 'partner', label: 'STUVIN Partner' },
  { value: 'other', label: 'Other' },
]

function RegisterContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const initialType = searchParams.get('type')
  const t = useTranslations('auth.register')
  const locale = useLocale()

  // Account Type Selection View: 'CHOOSE' | 'CUSTOMER' | 'STUDIO'
  const rawPlanParam = (searchParams.get('plan') || '').trim().toLowerCase()
  const normalizedPlanParam: 'free' | 'starter' | 'pro' | 'scale' | null =
    rawPlanParam === 'starter'
      ? 'starter'
      : rawPlanParam === 'pro' || rawPlanParam === 'professional' || rawPlanParam === 'business'
        ? 'pro'
        : rawPlanParam === 'scale' || rawPlanParam === 'enterprise'
          ? 'scale'
          : rawPlanParam === 'free'
            ? 'free'
            : null
  const rawCycleParam = (searchParams.get('cycle') || '').trim().toLowerCase()
  const initialCycleParam: 'monthly' | 'yearly' =
    rawCycleParam === 'yearly' || rawCycleParam === 'annual' ? 'yearly' : 'monthly'

  const [selectedPlan, setSelectedPlan] = useState<'free' | 'starter' | 'pro' | 'scale' | null>(normalizedPlanParam)
  const [selectedCycle, setSelectedCycle] = useState<'monthly' | 'yearly'>(initialCycleParam)
  const isPaidSelectedPlan = selectedPlan === 'starter' || selectedPlan === 'pro' || selectedPlan === 'scale'
  const selectedPlanLabel =
    selectedPlan === 'starter'
      ? 'Starter'
      : selectedPlan === 'pro'
        ? 'Pro'
        : selectedPlan === 'scale'
          ? 'Scale'
          : 'Free'

  const [accountType, setAccountType] = useState<'CHOOSE' | 'CUSTOMER' | 'STUDIO'>(
    initialType === 'customer'
      ? 'CUSTOMER'
      : initialType === 'studio' || Boolean(normalizedPlanParam)
      ? 'STUDIO'
      : 'CHOOSE'
  )
  const [selectedCard, setSelectedCard] = useState<'CUSTOMER' | 'STUDIO'>('CUSTOMER')

  // Customer Form State (4 fields)
  const [custFirstName, setCustFirstName] = useState('')
  const [custLastName, setCustLastName] = useState('')
  const [custEmail, setCustEmail] = useState('')
  const [custPassword, setCustPassword] = useState('')
  const [showCustPassword, setShowCustPassword] = useState(false)

  // Studio Multi-Tab State (Tabs 1, 2, 3 and Launch Step 4)
  const [studioTab, setStudioTab] = useState<1 | 2 | 3 | 4>(1)

  // Tab 1: Business name, Subdomain, Email, Timezone, Currency
  const [businessName, setBusinessName] = useState('')
  const [slug, setSlug] = useState('')
  const [isCustomSlug, setIsCustomSlug] = useState(false)
  const [slugChecking, setSlugChecking] = useState(false)
  const [slugAvailable, setSlugAvailable] = useState<boolean | null>(null)
  const [slugReason, setSlugReason] = useState<string>('')
  const [studioEmail, setStudioEmail] = useState('')
  const [timezone, setTimezone] = useState('Asia/Ho_Chi_Minh')
  const [currency, setCurrency] = useState('VND')
  const [isCustomTimezone, setIsCustomTimezone] = useState(false)
  const [isCustomCurrency, setIsCustomCurrency] = useState(false)
  const [emailChecking, setEmailChecking] = useState(false)
  const [emailExists, setEmailExists] = useState(false)

  // Real-time debounced check of studio email uniqueness
  useEffect(() => {
    const cleanEmail = studioEmail.trim().toLowerCase()
    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length < 5) {
      setEmailExists(false)
      setEmailChecking(false)
      return
    }

    setEmailChecking(true)
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check-email?email=${encodeURIComponent(cleanEmail)}`)
        const data = await res.json()
        setEmailExists(Boolean(data.exists))
      } catch {
        // network error fallback
      } finally {
        setEmailChecking(false)
      }
    }, 400)

    return () => clearTimeout(timer)
  }, [studioEmail])

  // Auto-detect Operating Timezone and Currency Unit based on user's IP / Location
  useEffect(() => {
    // 1. Initial client-side timezone check
    try {
      const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone
      if (localTz) {
        setTimezone((prev) => (isCustomTimezone ? prev : localTz))
      }
    } catch {
      // Fallback to default timezone
    }

    // 2. IP-based Geolocation detection from server endpoint
    fetch('/api/geo/detect')
      .then((res) => res.json())
      .then((data) => {
        if (data?.timezone) {
          setTimezone((prev) => (isCustomTimezone ? prev : data.timezone))
        }
        if (data?.currency) {
          setCurrency((prev) => (isCustomCurrency ? prev : data.currency))
        }
      })
      .catch(() => {})
  }, [isCustomTimezone, isCustomCurrency])

  // Tab 2: Industry, Employees, Lead Source
  const [industry, setIndustry] = useState('yoga')
  const [employeeCount, setEmployeeCount] = useState('only_me')
  const [leadSource, setLeadSource] = useState('facebook_group')

  // Tab 3: Phone, Website, First name, Last name, Password
  const [phone, setPhone] = useState('')
  const [website, setWebsite] = useState('')
  const [ownerFirstName, setOwnerFirstName] = useState('')
  const [ownerLastName, setOwnerLastName] = useState('')
  const [studioPassword, setStudioPassword] = useState('')
  const [showStudioPassword, setShowStudioPassword] = useState(false)

  // Shared UI state
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Timezones and Currencies full options (populated post-mount so Node/browser ICU CLDR differences never cause hydration mismatches)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])
  const timezoneOptions = useMemo(
    () =>
      mounted
        ? getTimezoneOptions(locale)
        : { recommended: [{ value: 'Asia/Ho_Chi_Minh', label: 'Asia/Ho Chi Minh' }], all: [] },
    [locale, mounted]
  )
  const currencyOptions = useMemo(
    () =>
      mounted
        ? getCurrencyOptions(locale)
        : { recommended: [{ value: 'VND', label: 'VND' }], all: [] },
    [locale, mounted]
  )

  const toggleLanguage = () => {
    const nextLocale = locale === 'vi' ? 'en' : 'vi'
    switchLocale(nextLocale)
  }

  // Transliterate business name to URL-friendly slug
  function generateSlug(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
  }

  // Handle business name input and auto-update slug if not manually customized
  function handleBusinessNameChange(val: string) {
    setBusinessName(val)
    if (!isCustomSlug) {
      const generated = generateSlug(val)
      setSlug(generated)
    }
  }

  // Real-time debounced check of subdomain availability
  useEffect(() => {
    const cleanSlug = slug.trim().toLowerCase()
    if (!cleanSlug) {
      setSlugAvailable(null)
      setSlugReason('')
      setSlugChecking(false)
      return
    }

    if (cleanSlug.length < 3) {
      setSlugAvailable(false)
      setSlugReason('too_short')
      setSlugChecking(false)
      return
    }

    const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
    if (!slugRegex.test(cleanSlug)) {
      setSlugAvailable(false)
      setSlugReason('invalid_format')
      setSlugChecking(false)
      return
    }

    setSlugChecking(true)
    setSlugReason('')

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check-slug?slug=${encodeURIComponent(cleanSlug)}`)
        const data = await res.json()
        setSlugAvailable(data.available)
        setSlugReason(data.reason || '')
      } catch {
        // on transient network error, do not block
      } finally {
        setSlugChecking(false)
      }
    }, 350)

    return () => clearTimeout(timer)
  }, [slug])

  // --- Handle Customer Registration (4 Fields) ---
  async function handleCustomerSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (!custFirstName.trim() || !custLastName.trim()) {
      setError(locale === 'vi' ? 'Vui lòng nhập đầy đủ họ và tên' : 'Please enter your full name')
      return
    }

    if (!custEmail.trim() || !custEmail.includes('@')) {
      setError(locale === 'vi' ? 'Vui lòng nhập địa chỉ email hợp lệ' : 'Please enter a valid email address')
      return
    }

    if (custPassword.length < 8) {
      setError(locale === 'vi' ? 'Mật khẩu phải có ít nhất 8 ký tự' : 'Password must be at least 8 characters')
      return
    }

    setLoading(true)

    try {
      const fullName = [custLastName.trim(), custFirstName.trim()].filter(Boolean).join(' ')

      const res = await authClient.signUp.email({
        email: custEmail.trim(),
        password: custPassword,
        name: fullName || 'Customer',
      })

      if (res.error) {
        const msg = res.error.message || ''
        if (msg.toLowerCase().includes('already') || msg.toLowerCase().includes('exist')) {
          setError(
            locale === 'vi'
              ? 'Email này đã được đăng ký trong hệ thống. Vui lòng đăng nhập.'
              : 'This email is already registered. Please log in.'
          )
        } else {
          setError(res.error.message ?? (locale === 'vi' ? 'Đăng ký tài khoản thất bại' : 'Registration failed'))
        }
        setLoading(false)
        return
      }

      // Initialize Customer Workspace and profile
      await fetch('/api/auth/register-customer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: custFirstName.trim(),
          lastName: custLastName.trim(),
        }),
      }).catch(() => {})

      router.push('/customer/classes')
    } catch {
      setError(locale === 'vi' ? 'Lỗi kết nối máy chủ, vui lòng thử lại' : 'Server connection error, please try again')
      setLoading(false)
    }
  }

  // --- Navigate between Studio Tabs from Stepper ---
  function goToStudioTab(targetTab: 1 | 2 | 3) {
    if (targetTab === studioTab) return
    setError('')
    if (targetTab < studioTab) {
      setStudioTab(targetTab)
      return
    }

    // Navigating forward requires prior step validation
    if (!businessName.trim()) {
      setError(locale === 'vi' ? 'Vui lòng nhập tên doanh nghiệp' : 'Please enter your business name')
      return
    }
    const cleanSlug = slug.trim().toLowerCase()
    if (!cleanSlug || cleanSlug.length < 3 || slugAvailable === false) {
      setError(
        locale === 'vi'
          ? 'Subdomain không hợp lệ hoặc đã có người dùng'
          : 'Subdomain is invalid or already taken'
      )
      return
    }
    if (!studioEmail.trim() || !studioEmail.includes('@') || emailExists) {
      setError(
        locale === 'vi'
          ? 'Email không hợp lệ hoặc đã được đăng ký'
          : 'Email is invalid or already registered'
      )
      return
    }

    if (targetTab === 2) {
      setStudioTab(2)
      return
    }

    if (targetTab === 3) {
      if (!industry || !employeeCount || !leadSource) {
        setError(locale === 'vi' ? 'Vui lòng hoàn thành bước 2 trước' : 'Please complete step 2 first')
        return
      }
      setStudioTab(3)
    }
  }

  // --- Validate and proceed from Tab 1 to Tab 2 ---
  function handleNextTab1(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (!businessName.trim()) {
      setError(locale === 'vi' ? 'Vui lòng nhập tên doanh nghiệp' : 'Please enter your business name')
      return
    }

    const cleanSlug = slug.trim().toLowerCase()
    if (!cleanSlug || cleanSlug.length < 3) {
      setError(locale === 'vi' ? 'Tên miền phụ phải có ít nhất 3 ký tự' : 'Subdomain must be at least 3 characters')
      return
    }

    if (slugAvailable === false) {
      setError(
        locale === 'vi'
          ? 'Subdomain này không khả dụng hoặc đã có người dùng. Vui lòng chọn tên khác.'
          : 'This subdomain is unavailable or already taken. Please choose another.'
      )
      return
    }

    if (!studioEmail.trim() || !studioEmail.includes('@')) {
      setError(locale === 'vi' ? 'Vui lòng nhập địa chỉ email hợp lệ' : 'Please enter a valid email address')
      return
    }

    if (emailExists) {
      setError(
        locale === 'vi'
          ? 'Email này đã có tài khoản trong hệ thống. Vui lòng đăng nhập hoặc sử dụng email khác.'
          : 'This email is already registered. Please log in or use another email.'
      )
      return
    }

    setStudioTab(2)
  }

  // --- Validate and proceed from Tab 2 to Tab 3 ---
  function handleNextTab2(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (!industry) {
      setError(locale === 'vi' ? 'Vui lòng chọn lĩnh vực hoạt động' : 'Please select your industry')
      return
    }

    if (!employeeCount) {
      setError(locale === 'vi' ? 'Vui lòng chọn số lượng nhân sự' : 'Please select employee count')
      return
    }

    if (!leadSource) {
      setError(locale === 'vi' ? 'Vui lòng chọn kênh tiếp cận' : 'Please select how you found us')
      return
    }

    setStudioTab(3)
  }

  // --- Submit Tab 3: Create Owner Account & Launch Studio ---
  async function handleFinalStudioSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (!phone.trim()) {
      setError(locale === 'vi' ? 'Vui lòng nhập số điện thoại liên hệ' : 'Please enter your phone number')
      return
    }

    if (!ownerFirstName.trim() || !ownerLastName.trim()) {
      setError(locale === 'vi' ? 'Vui lòng nhập đầy đủ họ và tên' : 'Please enter your full name')
      return
    }

    if (studioPassword.length < 8) {
      setError(locale === 'vi' ? 'Mật khẩu phải chứa ít nhất 8 ký tự' : 'Password must be at least 8 characters')
      return
    }

    setLoading(true)

    try {
      const fullName = [ownerLastName.trim(), ownerFirstName.trim()].filter(Boolean).join(' ')

      // 1. Sign up user account
      const authRes = await authClient.signUp.email({
        email: studioEmail.trim(),
        password: studioPassword,
        name: fullName || businessName.trim(),
      })

      if (authRes.error) {
        setError(authRes.error.message ?? (locale === 'vi' ? 'Đăng ký tài khoản thất bại' : 'Account creation failed'))
        setLoading(false)
        return
      }

      // 2. Register studio organization with all collected details
      const orgRes = await fetch('/api/auth/register-organization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: businessName.trim(),
          slug: slug.trim().toLowerCase(),
          timezone,
          currency,
          industry,
          employeeCount,
          leadSource,
          phone: phone.trim(),
          website: website.trim(),
        }),
      })

      const orgData = await orgRes.json()

      if (!orgRes.ok) {
        setError(orgData.message || (locale === 'vi' ? 'Không thể tạo không gian studio' : 'Unable to create studio workspace'))
        setLoading(false)
        return
      }

      // 3. Obtain session handoff token so the new studio subdomain receives an authenticated cookie
      let handoffToken: string | null = null
      try {
        const wsRes = await fetch('/api/auth/workspaces')
        if (wsRes.ok) {
          const wsData = await wsRes.json()
          if (typeof wsData?.sessionToken === 'string' && wsData.sessionToken.length > 0) {
            handoffToken = wsData.sessionToken
          }
        }
      } catch {
        // Fallback to direct dashboard redirect if workspaces handoff lookup is unavailable
      }

      // 4. Launching Studio Screen & Redirect to Dashboard (same-origin in Community mode, subdomain in Cloud mode)
      setStudioTab(4)
      setTimeout(() => {
        const isCommunity = process.env.NEXT_PUBLIC_STUVIN_EDITION === 'community'
        const targetPath = !isCommunity && isPaidSelectedPlan && selectedPlan
          ? `/billing?plan=${encodeURIComponent(selectedPlan)}&cycle=${encodeURIComponent(selectedCycle)}&autoCheckout=1`
          : '/dashboard'

        if (isCommunity) {
          window.location.href = targetPath
          return
        }

        const protocol = window.location.protocol
        const port = window.location.port ? `:${window.location.port}` : ''
        const isLocalhost = window.location.hostname.endsWith('localhost') || window.location.hostname === 'localhost'

        const cleanSlug = slug.trim().toLowerCase()
        const targetHost = isLocalhost
          ? `${cleanSlug}.localhost${port}`
          : `${cleanSlug}.${process.env.NEXT_PUBLIC_APP_DOMAIN ?? 'stuvin.com'}`

        window.location.href = handoffToken
          ? `${protocol}//${targetHost}/api/auth/session-handoff?token=${encodeURIComponent(handoffToken)}&redirect=${encodeURIComponent(targetPath)}`
          : `${protocol}//${targetHost}${targetPath}`
      }, 1500)
    } catch {
      setError(locale === 'vi' ? 'Lỗi hệ thống khi khởi tạo workspace' : 'System error during workspace setup')
      setLoading(false)
    }
  }

  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #0F172A 0%, #1E1B4B 50%, #0F172A 100%)',
        fontFamily: 'var(--font-inter), sans-serif',
        padding: '28px 16px',
        position: 'relative',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: accountType === 'CHOOSE' ? '540px' : accountType === 'STUDIO' ? '480px' : '440px',
          transition: 'max-width 200ms ease',
        }}
      >
        {/* Top Bar with Back and Language Switcher */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          {accountType !== 'CHOOSE' ? (
            <button
              type="button"
              onClick={() => {
                setError('')
                setAccountType('CHOOSE')
                setStudioTab(1)
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: 'none',
                border: 'none',
                color: '#94A3B8',
                fontSize: '13px',
                fontWeight: 500,
                cursor: 'pointer',
                padding: '4px 0',
                transition: 'color 150ms',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = 'white')}
              onMouseLeave={(e) => (e.currentTarget.style.color = '#94A3B8')}
            >
              <ArrowLeft size={14} weight="bold" />
              <span>{t('changeType')}</span>
            </button>
          ) : (
            <div />
          )}

          <button
            onClick={toggleLanguage}
            type="button"
            title={locale === 'vi' ? 'Switch to English' : 'Chuyển sang Tiếng Việt'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: 'rgba(255, 255, 255, 0.1)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              borderRadius: '999px',
              padding: '5px 12px',
              fontSize: '12px',
              fontWeight: 600,
              color: 'white',
              cursor: 'pointer',
              backdropFilter: 'blur(8px)',
              transition: 'background-color 150ms',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.2)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.1)')}
          >
            <Globe size={14} weight="bold" />
            <span>{locale.toUpperCase()}</span>
            <span style={{ fontSize: '11px', opacity: 0.75 }}>
              {locale === 'vi' ? 'Tiếng Việt' : 'English'}
            </span>
          </button>
        </div>

        {/* Brand Logo Header */}
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', textDecoration: 'none' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                backgroundColor: '#FFFFFF',
                borderRadius: '10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '4px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                flexShrink: 0,
              }}
            >
              <img src="/logo-icon.png" alt="STUVIN" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            </div>
            <span style={{ fontSize: '26px', fontFamily: 'var(--font-manrope)', fontWeight: 800, color: 'white', letterSpacing: '-0.02em' }}>
              STUVIN
            </span>
          </Link>
        </div>

        {/* ============================================================ */}
        {/* 1. CHOOSE ACCOUNT TYPE VIEW (STUVIN STYLE)                  */}
        {/* ============================================================ */}
        {accountType === 'CHOOSE' && (
          <div>
            <div style={{ textAlign: 'center', marginBottom: '24px' }}>
              <h1 style={{ color: 'white', fontSize: '24px', fontWeight: 800, margin: '0 0 8px 0', fontFamily: 'var(--font-manrope)' }}>
                {t('chooseTypeTitle')}
              </h1>
              <p style={{ color: '#94A3B8', fontSize: '14px', margin: 0 }}>
                {t('chooseTypeSubtitle')}
              </p>
            </div>

            {/* 2 Selectable Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px', marginBottom: '20px' }}>
              {/* Card 1: Customer */}
              <div
                onClick={() => setSelectedCard('CUSTOMER')}
                style={{
                  backgroundColor: selectedCard === 'CUSTOMER' ? 'rgba(79, 70, 229, 0.12)' : 'rgba(30, 41, 59, 0.6)',
                  border: selectedCard === 'CUSTOMER' ? '2px solid #6366F1' : '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: '16px',
                  padding: '22px 18px',
                  cursor: 'pointer',
                  position: 'relative',
                  transition: 'all 150ms ease',
                  boxShadow: selectedCard === 'CUSTOMER' ? '0 10px 25px -5px rgba(99, 102, 241, 0.3)' : 'none',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      backgroundColor: selectedCard === 'CUSTOMER' ? '#6366F1' : 'rgba(255, 255, 255, 0.08)',
                      color: 'white',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <User size={20} weight="duotone" />
                  </div>

                  {selectedCard === 'CUSTOMER' && (
                    <div style={{ color: '#818CF8' }}>
                      <CheckCircle size={22} weight="fill" />
                    </div>
                  )}
                </div>

                <div style={{ fontSize: '16px', fontWeight: 700, color: 'white', marginBottom: '6px' }}>
                  {t('customerCardTitle')}
                </div>
                <div style={{ fontSize: '13px', color: '#94A3B8', lineHeight: 1.45 }}>
                  {t('customerCardDescription')}
                </div>
              </div>

              {/* Card 2: Studio / Host */}
              <div
                onClick={() => setSelectedCard('STUDIO')}
                style={{
                  backgroundColor: selectedCard === 'STUDIO' ? 'rgba(79, 70, 229, 0.12)' : 'rgba(30, 41, 59, 0.6)',
                  border: selectedCard === 'STUDIO' ? '2px solid #6366F1' : '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: '16px',
                  padding: '22px 18px',
                  cursor: 'pointer',
                  position: 'relative',
                  transition: 'all 150ms ease',
                  boxShadow: selectedCard === 'STUDIO' ? '0 10px 25px -5px rgba(99, 102, 241, 0.3)' : 'none',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      backgroundColor: selectedCard === 'STUDIO' ? '#6366F1' : 'rgba(255, 255, 255, 0.08)',
                      color: 'white',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Buildings size={20} weight="duotone" />
                  </div>

                  {selectedCard === 'STUDIO' && (
                    <div style={{ color: '#818CF8' }}>
                      <CheckCircle size={22} weight="fill" />
                    </div>
                  )}
                </div>

                <div style={{ fontSize: '16px', fontWeight: 700, color: 'white', marginBottom: '6px' }}>
                  {t('studioCardTitle')}
                </div>
                <div style={{ fontSize: '13px', color: '#94A3B8', lineHeight: 1.45 }}>
                  {t('studioCardDescription')}
                </div>
              </div>
            </div>

            {/* Primary Action Button */}
            <button
              type="button"
              onClick={() => {
                setError('')
                setAccountType(selectedCard)
              }}
              style={{
                width: '100%',
                padding: '13px',
                backgroundColor: '#4F46E5',
                border: 'none',
                borderRadius: '10px',
                color: 'white',
                fontSize: '15px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 10px 20px -5px rgba(79, 70, 229, 0.4)',
                transition: 'background-color 150ms',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#4338CA')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#4F46E5')}
            >
              <span>{selectedCard === 'CUSTOMER' ? t('signUpAsCustomer') : t('signUpAsStudio')}</span>
              <ArrowRight size={16} weight="bold" />
            </button>

            {/* Already have an account footer */}
            <p style={{ textAlign: 'center', color: '#94A3B8', fontSize: '13.5px', marginTop: '24px' }}>
              {t('alreadyHaveAccount')}{' '}
              <Link href="/login" style={{ color: '#5EEAD4', fontWeight: 600, textDecoration: 'none' }}>
                {t('loginHere')}
              </Link>
            </p>
          </div>
        )}

        {/* ============================================================ */}
        {/* 2. CUSTOMER SIGN UP VIEW (4 FIELDS: FIRST, LAST, EMAIL, PWD) */}
        {/* ============================================================ */}
        {accountType === 'CUSTOMER' && (
          <div>
            <div style={{ textAlign: 'center', marginBottom: '20px' }}>
              <h1 style={{ color: 'white', fontSize: '22px', fontWeight: 800, margin: '0 0 6px 0', fontFamily: 'var(--font-manrope)' }}>
                {t('customerTitle')}
              </h1>
              <p style={{ color: '#94A3B8', fontSize: '13.5px', margin: 0 }}>
                {t('customerSubtitle')}
              </p>
            </div>

            <div
              style={{
                backgroundColor: 'rgba(30, 41, 59, 0.7)',
                backdropFilter: 'blur(16px)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '16px',
                padding: '28px 24px',
                boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)',
              }}
            >
              {error && (
                <div
                  style={{
                    backgroundColor: 'rgba(239, 68, 68, 0.15)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    borderRadius: '8px',
                    padding: '12px 14px',
                    color: '#FCA5A5',
                    fontSize: '13px',
                    marginBottom: '18px',
                    lineHeight: 1.5,
                  }}
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleCustomerSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* First Name & Last Name */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                      {t('firstNameLabel')}
                    </label>
                    <input
                      id="cust-first-name"
                      type="text"
                      required
                      value={custFirstName}
                      onChange={(e) => setCustFirstName(e.target.value)}
                      placeholder={t('firstNamePlaceholder')}
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        backgroundColor: 'rgba(15, 23, 42, 0.8)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                      {t('lastNameLabel')}
                    </label>
                    <input
                      id="cust-last-name"
                      type="text"
                      required
                      value={custLastName}
                      onChange={(e) => setCustLastName(e.target.value)}
                      placeholder={t('lastNamePlaceholder')}
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        backgroundColor: 'rgba(15, 23, 42, 0.8)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                </div>

                {/* Email */}
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                    {t('emailLabel')}
                  </label>
                  <input
                    id="cust-email"
                    type="email"
                    required
                    value={custEmail}
                    onChange={(e) => setCustEmail(e.target.value)}
                    placeholder={t('emailPlaceholder')}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      backgroundColor: 'rgba(15, 23, 42, 0.8)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      borderRadius: '8px',
                      color: 'white',
                      fontSize: '14px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                {/* Password */}
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                    {t('passwordLabel')}
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      id="cust-password"
                      type={showCustPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={custPassword}
                      onChange={(e) => setCustPassword(e.target.value)}
                      placeholder={t('passwordPlaceholder')}
                      style={{
                        width: '100%',
                        padding: '10px 40px 10px 12px',
                        backgroundColor: 'rgba(15, 23, 42, 0.8)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowCustPassword(!showCustPassword)}
                      style={{
                        position: 'absolute',
                        right: '12px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        color: '#94A3B8',
                        cursor: 'pointer',
                        padding: '4px',
                      }}
                    >
                      {showCustPassword ? <EyeSlash size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                {/* Terms and Privacy Legal Note */}
                <p style={{ fontSize: '12px', color: '#94A3B8', lineHeight: 1.5, margin: '2px 0 6px' }}>
                  {locale === 'vi' ? (
                    <>
                      Bằng việc bấm Đăng ký, bạn đồng ý với{' '}
                      <Link href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: '#818CF8', textDecoration: 'underline' }}>
                        Điều khoản sử dụng
                      </Link>{' '}
                      và{' '}
                      <Link href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: '#818CF8', textDecoration: 'underline' }}>
                        Chính sách bảo mật
                      </Link>{' '}
                      của chúng tôi.
                    </>
                  ) : (
                    <>
                      By clicking Sign up you agree to our{' '}
                      <Link href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: '#818CF8', textDecoration: 'underline' }}>
                        Terms of Use
                      </Link>{' '}
                      and{' '}
                      <Link href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: '#818CF8', textDecoration: 'underline' }}>
                        Privacy policy
                      </Link>.
                    </>
                  )}
                </p>

                {/* Submit Button */}
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    width: '100%',
                    padding: '11px',
                    backgroundColor: loading ? '#4338CA' : '#4F46E5',
                    border: 'none',
                    borderRadius: '8px',
                    color: 'white',
                    fontSize: '14.5px',
                    fontWeight: 600,
                    cursor: loading ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    transition: 'background-color 150ms',
                  }}
                >
                  <Lock size={15} weight="bold" />
                  <span>{loading ? t('customerSubmitting') : t('customerSubmit')}</span>
                  {!loading && <ArrowRight size={16} weight="bold" />}
                </button>
              </form>
            </div>

            <p style={{ textAlign: 'center', color: '#94A3B8', fontSize: '13.5px', marginTop: '20px' }}>
              {t('alreadyHaveAccount')}{' '}
              <Link href="/login" style={{ color: '#5EEAD4', fontWeight: 600, textDecoration: 'none' }}>
                {t('loginHere')}
              </Link>
            </p>
          </div>
        )}

        {/* ============================================================ */}
        {/* 3. STUDIO SIGN UP VIEW (3 TABS RESTRUCTURED ACCORDING TO BRIEF) */}
        {/* ============================================================ */}
        {accountType === 'STUDIO' && (
          <div>
            <div style={{ textAlign: 'center', marginBottom: '16px' }}>
              <h1 style={{ color: 'white', fontSize: '22px', fontWeight: 800, margin: '0 0 6px 0', fontFamily: 'var(--font-manrope)' }}>
                {studioTab === 1
                  ? t('studioTab1Title')
                  : studioTab === 2
                  ? t('studioTab2Title')
                  : studioTab === 3
                  ? t('studioTab3Title')
                  : t('step3Title')}
              </h1>
              <p style={{ color: '#94A3B8', fontSize: '13px', margin: 0 }}>
                {studioTab === 1
                  ? t('studioTab1Subtitle')
                  : studioTab === 2
                  ? t('studioTab2Subtitle')
                  : studioTab === 3
                  ? t('studioTab3Subtitle')
                  : t('step3Subtitle')}
              </p>
            </div>

            {/* Selected Paid Plan Summary Banner (from /pricing) */}
            {studioTab !== 4 && isPaidSelectedPlan && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap',
                  marginBottom: '16px',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(79, 70, 229, 0.16)',
                  border: '1px solid rgba(129, 140, 248, 0.35)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <Sparkle size={18} weight="fill" color="#818CF8" style={{ flexShrink: 0 }} />
                  <div style={{ fontSize: '12.5px', lineHeight: 1.4 }}>
                    <div style={{ color: '#FFFFFF', fontWeight: 700 }}>
                      {locale === 'vi'
                        ? `Gói đã chọn: STUVIN ${selectedPlanLabel} (${selectedCycle === 'yearly' ? 'Hàng năm -20%' : 'Hàng tháng'})`
                        : `Selected Plan: STUVIN ${selectedPlanLabel} (${selectedCycle === 'yearly' ? 'Annual -20%' : 'Monthly'})`}
                    </div>
                    <div style={{ color: '#C7D2FE', fontSize: '11.5px', marginTop: '2px' }}>
                      {locale === 'vi'
                        ? 'Sau khi khởi tạo Studio, bạn sẽ được chuyển ngay tới bước chọn phương thức thanh toán.'
                        : 'Right after workspace setup, you will be taken directly to checkout for this plan.'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => setSelectedCycle((c) => (c === 'yearly' ? 'monthly' : 'yearly'))}
                    style={{
                      padding: '5px 9px',
                      borderRadius: '6px',
                      border: '1px solid rgba(165, 180, 252, 0.4)',
                      backgroundColor: 'rgba(15, 23, 42, 0.45)',
                      color: '#E0E7FF',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {selectedCycle === 'yearly'
                      ? locale === 'vi'
                        ? 'Đổi sang Tháng'
                        : 'Switch to Monthly'
                      : locale === 'vi'
                        ? 'Tiết kiệm 20% (Năm)'
                        : 'Save 20% (Yearly)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPlan('free')}
                    style={{
                      padding: '5px 8px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: '#94A3B8',
                      fontSize: '11.5px',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                  >
                    {locale === 'vi' ? 'Dùng Free trước' : 'Start Free instead'}
                  </button>
                </div>
              </div>
            )}

            {/* 3-Step Progress Tracker */}
            {studioTab !== 4 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '20px',
                  padding: '8px 12px',
                  backgroundColor: 'rgba(255,255,255,0.05)',
                  borderRadius: '12px',
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                {/* Tab 1 Indicator */}
                <button
                  type="button"
                  onClick={() => goToStudioTab(1)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    background: 'none',
                    border: 'none',
                    padding: '4px 6px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    opacity: studioTab === 1 ? 1 : 0.75,
                    transition: 'opacity 150ms',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
                  onMouseLeave={(e) => (e.currentTarget.style.opacity = studioTab === 1 ? '1' : '0.75')}
                >
                  <div
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '50%',
                      backgroundColor: studioTab >= 1 ? '#4F46E5' : 'rgba(255,255,255,0.2)',
                      color: 'white',
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    1
                  </div>
                  <span style={{ fontSize: '12px', color: studioTab >= 1 ? 'white' : '#64748B', fontWeight: studioTab === 1 ? 600 : 400 }}>
                    {locale === 'vi' ? 'Studio' : 'Business'}
                  </span>
                </button>

                <div style={{ width: '16px', height: '1px', backgroundColor: 'rgba(255,255,255,0.2)' }} />

                {/* Tab 2 Indicator */}
                <button
                  type="button"
                  onClick={() => goToStudioTab(2)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    background: 'none',
                    border: 'none',
                    padding: '4px 6px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    opacity: studioTab === 2 ? 1 : 0.75,
                    transition: 'opacity 150ms',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
                  onMouseLeave={(e) => (e.currentTarget.style.opacity = studioTab === 2 ? '1' : '0.75')}
                >
                  <div
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '50%',
                      backgroundColor: studioTab >= 2 ? '#4F46E5' : 'rgba(255,255,255,0.2)',
                      color: 'white',
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    2
                  </div>
                  <span style={{ fontSize: '12px', color: studioTab >= 2 ? 'white' : '#64748B', fontWeight: studioTab === 2 ? 600 : 400 }}>
                    {locale === 'vi' ? 'Lĩnh vực' : 'Industry'}
                  </span>
                </button>

                <div style={{ width: '16px', height: '1px', backgroundColor: 'rgba(255,255,255,0.2)' }} />

                {/* Tab 3 Indicator */}
                <button
                  type="button"
                  onClick={() => goToStudioTab(3)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    background: 'none',
                    border: 'none',
                    padding: '4px 6px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    opacity: studioTab === 3 ? 1 : 0.75,
                    transition: 'opacity 150ms',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
                  onMouseLeave={(e) => (e.currentTarget.style.opacity = studioTab === 3 ? '1' : '0.75')}
                >
                  <div
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '50%',
                      backgroundColor: studioTab >= 3 ? '#4F46E5' : 'rgba(255,255,255,0.2)',
                      color: 'white',
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    3
                  </div>
                  <span style={{ fontSize: '12px', color: studioTab >= 3 ? 'white' : '#64748B', fontWeight: studioTab === 3 ? 600 : 400 }}>
                    {locale === 'vi' ? 'Tài khoản' : 'Account'}
                  </span>
                </button>
              </div>
            )}

            {/* Studio Form Container */}
            <div
              style={{
                backgroundColor: 'rgba(30, 41, 59, 0.7)',
                backdropFilter: 'blur(16px)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '16px',
                padding: '26px 22px',
                boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)',
              }}
            >
              {error && (
                <div
                  style={{
                    backgroundColor: 'rgba(239, 68, 68, 0.15)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    borderRadius: '8px',
                    padding: '12px 14px',
                    color: '#FCA5A5',
                    fontSize: '13px',
                    marginBottom: '18px',
                    lineHeight: 1.5,
                  }}
                >
                  {error}
                </div>
              )}

              {/* ------------------------------------------------------------ */}
              {/* TAB 1: Business name, Subdomain (auto + check), Email, Tz, Cur */}
              {/* ------------------------------------------------------------ */}
              {studioTab === 1 && (
                <form onSubmit={handleNextTab1} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                  {/* Business name */}
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                      {t('businessNameLabel')}
                    </label>
                    <input
                      type="text"
                      required
                      value={businessName}
                      onChange={(e) => handleBusinessNameChange(e.target.value)}
                      placeholder={t('businessNamePlaceholder')}
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        backgroundColor: 'rgba(15, 23, 42, 0.8)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  {/* Subdomain address with auto-fill & real-time availability check */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <label style={{ fontSize: '13px', fontWeight: 500, color: '#CBD5E1' }}>
                        {t('subdomainLabel')}
                      </label>
                      {/* Realtime status indicator */}
                      <div style={{ fontSize: '11.5px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        {slugChecking && (
                          <span style={{ color: '#94A3B8', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <CircleNotch size={13} className="animate-spin" />
                            <span>{t('subdomainChecking')}</span>
                          </span>
                        )}
                        {!slugChecking && slugAvailable === true && (
                          <span style={{ color: '#34D399', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '3px' }}>
                            <CheckCircle size={13} weight="fill" />
                            <span>{t('subdomainAvailable')}</span>
                          </span>
                        )}
                        {!slugChecking && slugAvailable === false && (
                          <span style={{ color: '#F87171', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '3px' }}>
                            <WarningCircle size={13} weight="fill" />
                            <span>
                              {slugReason === 'too_short'
                                ? t('subdomainTooShort')
                                : slugReason === 'invalid_format'
                                ? t('subdomainInvalid')
                                : t('subdomainTaken')}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center' }}>
                      <input
                        type="text"
                        required
                        value={slug}
                        onChange={(e) => {
                          setIsCustomSlug(true)
                          setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                        }}
                        placeholder={t('subdomainPlaceholder')}
                        style={{
                          flex: 1,
                          padding: '10px 12px',
                          backgroundColor: 'rgba(15, 23, 42, 0.8)',
                          borderTop: `1px solid ${
                            slugAvailable === false
                              ? '#EF4444'
                              : slugAvailable === true
                              ? '#10B981'
                              : 'rgba(255, 255, 255, 0.15)'
                          }`,
                          borderBottom: `1px solid ${
                            slugAvailable === false
                              ? '#EF4444'
                              : slugAvailable === true
                              ? '#10B981'
                              : 'rgba(255, 255, 255, 0.15)'
                          }`,
                          borderLeft: `1px solid ${
                            slugAvailable === false
                              ? '#EF4444'
                              : slugAvailable === true
                              ? '#10B981'
                              : 'rgba(255, 255, 255, 0.15)'
                          }`,
                          borderRight: 'none',
                          borderTopLeftRadius: '8px',
                          borderBottomLeftRadius: '8px',
                          color: 'white',
                          fontSize: '14px',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                      <span
                        style={{
                          padding: '10px 12px',
                          backgroundColor: 'rgba(255, 255, 255, 0.08)',
                          border: `1px solid ${
                            slugAvailable === false
                              ? '#EF4444'
                              : slugAvailable === true
                              ? '#10B981'
                              : 'rgba(255, 255, 255, 0.15)'
                          }`,
                          borderTopRightRadius: '8px',
                          borderBottomRightRadius: '8px',
                          color: '#94A3B8',
                          fontSize: '13px',
                          fontFamily: 'monospace',
                        }}
                      >
                        .stuvin.com
                      </span>
                    </div>
                  </div>

                  {/* Email */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <label style={{ fontSize: '13px', fontWeight: 500, color: '#CBD5E1' }}>
                        {t('emailStudioLabel')}
                      </label>
                      {/* Realtime status indicator */}
                      <div style={{ fontSize: '11.5px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        {emailChecking && (
                          <span style={{ color: '#94A3B8', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <CircleNotch size={13} className="animate-spin" />
                            <span>{t('emailChecking')}</span>
                          </span>
                        )}
                        {!emailChecking && studioEmail.includes('@') && emailExists === false && (
                          <span style={{ color: '#34D399', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '3px' }}>
                            <CheckCircle size={13} weight="fill" />
                            <span>{t('emailAvailable')}</span>
                          </span>
                        )}
                        {!emailChecking && emailExists === true && (
                          <span style={{ color: '#F87171', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '3px' }}>
                            <WarningCircle size={13} weight="fill" />
                            <span>{t('emailTaken')}</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <input
                      id="studio-email"
                      type="email"
                      required
                      value={studioEmail}
                      onChange={(e) => setStudioEmail(e.target.value)}
                      placeholder="owner@yourstudio.com"
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        backgroundColor: 'rgba(15, 23, 42, 0.8)',
                        border: `1px solid ${
                          emailExists
                            ? '#EF4444'
                            : studioEmail.includes('@') && emailExists === false
                            ? '#10B981'
                            : 'rgba(255, 255, 255, 0.15)'
                        }`,
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                    {emailExists && (
                      <p style={{ margin: '6px 0 0 0', fontSize: '12px', color: '#F87171', lineHeight: 1.4 }}>
                        {locale === 'vi' ? (
                          <>
                            Email này đã có tài khoản trong hệ thống.{' '}
                            <Link href="/login" style={{ color: '#5EEAD4', textDecoration: 'underline', fontWeight: 600 }}>
                              Đăng nhập tại đây
                            </Link>{' '}
                            hoặc nhập email khác.
                          </>
                        ) : (
                          <>
                            This email is already registered.{' '}
                            <Link href="/login" style={{ color: '#5EEAD4', textDecoration: 'underline', fontWeight: 600 }}>
                              Log in here
                            </Link>{' '}
                            or use another email.
                          </>
                        )}
                      </p>
                    )}
                  </div>

                  {/* Operating Timezone & Currency (Full world list) */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    {/* Timezone */}
                    <div>
                      <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                        {t('timezoneLabel')}
                      </label>
                      <select
                        value={timezone}
                        onChange={(e) => {
                          setIsCustomTimezone(true)
                          setTimezone(e.target.value)
                        }}
                        style={{
                          width: '100%',
                          padding: '10px 8px',
                          backgroundColor: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          borderRadius: '8px',
                          color: 'white',
                          fontSize: '13px',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      >
                        <optgroup label={`— ${t('timezoneRecommended')} —`}>
                          {timezoneOptions.recommended.map((tz) => (
                            <option key={`rec-${tz.value}`} value={tz.value}>
                              {tz.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label={`— ${t('timezoneAll')} —`}>
                          {timezoneOptions.all.map((tz) => (
                            <option key={`all-${tz.value}`} value={tz.value}>
                              {tz.label}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>

                    {/* Currency */}
                    <div>
                      <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                        {t('currencyLabel')}
                      </label>
                      <select
                        value={currency}
                        onChange={(e) => {
                          setIsCustomCurrency(true)
                          setCurrency(e.target.value)
                        }}
                        style={{
                          width: '100%',
                          padding: '10px 8px',
                          backgroundColor: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          borderRadius: '8px',
                          color: 'white',
                          fontSize: '13px',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      >
                        <optgroup label={`— ${t('currencyRecommended')} —`}>
                          {currencyOptions.recommended.map((c) => (
                            <option key={`rec-${c.value}`} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label={`— ${t('currencyAll')} —`}>
                          {currencyOptions.all.map((c) => (
                            <option key={`all-${c.value}`} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>
                  </div>

                  {/* Continue Button */}
                  <button
                    type="submit"
                    style={{
                      width: '100%',
                      marginTop: '8px',
                      padding: '11px',
                      backgroundColor: '#4F46E5',
                      border: 'none',
                      borderRadius: '8px',
                      color: 'white',
                      fontSize: '14.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      boxShadow: '0 8px 16px -4px rgba(79, 70, 229, 0.4)',
                      transition: 'background-color 150ms',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#4338CA')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#4F46E5')}
                  >
                    <span>{t('nextStep')}</span>
                    <ArrowRight size={16} weight="bold" />
                  </button>
                </form>
              )}

              {/* ------------------------------------------------------------ */}
              {/* TAB 2: Industry, Employees Count, How did you find out us    */}
              {/* ------------------------------------------------------------ */}
              {studioTab === 2 && (
                <form onSubmit={handleNextTab2} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {/* Select your industry */}
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                      {t('industryLabel')}
                    </label>
                    <select
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        backgroundColor: 'rgba(15, 23, 42, 0.8)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    >
                      {INDUSTRY_OPTIONS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Number of employees, including instructors */}
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                      {t('employeesLabel')}
                    </label>
                    <select
                      value={employeeCount}
                      onChange={(e) => setEmployeeCount(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        backgroundColor: 'rgba(15, 23, 42, 0.8)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    >
                      {EMPLOYEE_OPTIONS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* How did you find out about us? */}
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                      {t('leadSourceLabel')}
                    </label>
                    <select
                      value={leadSource}
                      onChange={(e) => setLeadSource(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        backgroundColor: 'rgba(15, 23, 42, 0.8)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    >
                      {LEAD_SOURCE_OPTIONS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Actions: Back & Next */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '12px', marginTop: '6px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setError('')
                        setStudioTab(1)
                      }}
                      style={{
                        padding: '11px',
                        backgroundColor: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        color: '#CBD5E1',
                        fontSize: '14px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        transition: 'all 150ms',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.15)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)')}
                    >
                      <ArrowLeft size={15} />
                      <span>{t('backStep')}</span>
                    </button>

                    <button
                      type="submit"
                      style={{
                        padding: '11px',
                        backgroundColor: '#4F46E5',
                        border: 'none',
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        boxShadow: '0 8px 16px -4px rgba(79, 70, 229, 0.4)',
                        transition: 'background-color 150ms',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#4338CA')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#4F46E5')}
                    >
                      <span>{t('nextStep')}</span>
                      <ArrowRight size={16} weight="bold" />
                    </button>
                  </div>
                </form>
              )}

              {/* ------------------------------------------------------------ */}
              {/* TAB 3: Phone, Website, First name, Last name, Password       */}
              {/* ------------------------------------------------------------ */}
              {studioTab === 3 && (
                <form onSubmit={handleFinalStudioSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                  {/* Phone & Website */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                        {t('phoneLabel')}
                      </label>
                      <input
                        id="studio-phone"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder={t('phonePlaceholder')}
                        style={{
                          width: '100%',
                          padding: '10px 12px',
                          backgroundColor: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          borderRadius: '8px',
                          color: 'white',
                          fontSize: '14px',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                        {t('websiteLabel')}
                      </label>
                      <input
                        id="studio-website"
                        type="url"
                        value={website}
                        onChange={(e) => setWebsite(e.target.value)}
                        placeholder={t('websitePlaceholder')}
                        style={{
                          width: '100%',
                          padding: '10px 12px',
                          backgroundColor: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          borderRadius: '8px',
                          color: 'white',
                          fontSize: '14px',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                  </div>

                  {/* First name & Last name */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                        {t('firstNameLabel')}
                      </label>
                      <input
                        id="studio-first-name"
                        type="text"
                        required
                        value={ownerFirstName}
                        onChange={(e) => setOwnerFirstName(e.target.value)}
                        placeholder={t('firstNamePlaceholder')}
                        style={{
                          width: '100%',
                          padding: '10px 12px',
                          backgroundColor: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          borderRadius: '8px',
                          color: 'white',
                          fontSize: '14px',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                        {t('lastNameLabel')}
                      </label>
                      <input
                        id="studio-last-name"
                        type="text"
                        required
                        value={ownerLastName}
                        onChange={(e) => setOwnerLastName(e.target.value)}
                        placeholder={t('lastNamePlaceholder')}
                        style={{
                          width: '100%',
                          padding: '10px 12px',
                          backgroundColor: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          borderRadius: '8px',
                          color: 'white',
                          fontSize: '14px',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                  </div>

                  {/* Password */}
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#CBD5E1', marginBottom: '6px' }}>
                      {t('passwordLabel')}
                    </label>
                    <div style={{ position: 'relative' }}>
                      <input
                        id="studio-password"
                        type={showStudioPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={studioPassword}
                        onChange={(e) => setStudioPassword(e.target.value)}
                        placeholder={t('passwordPlaceholder')}
                        style={{
                          width: '100%',
                          padding: '10px 40px 10px 12px',
                          backgroundColor: 'rgba(15, 23, 42, 0.8)',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          borderRadius: '8px',
                          color: 'white',
                          fontSize: '14px',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowStudioPassword(!showStudioPassword)}
                        style={{
                          position: 'absolute',
                          right: '12px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          color: '#94A3B8',
                          cursor: 'pointer',
                          padding: '4px',
                        }}
                      >
                        {showStudioPassword ? <EyeSlash size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  {/* Extra notes: No credit card required & Terms */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', margin: '4px 0 2px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#5EEAD4', fontSize: '12.5px', fontWeight: 600 }}>
                      <ShieldCheck size={16} weight="fill" />
                      <span>{t('noCreditCard')}</span>
                    </div>
                    <p style={{ fontSize: '12px', color: '#94A3B8', lineHeight: 1.5, margin: 0 }}>
                      {locale === 'vi' ? (
                        <>
                          Bằng việc bấm Đăng ký Studio, bạn đồng ý với{' '}
                          <Link href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: '#818CF8', textDecoration: 'underline' }}>
                            Điều khoản sử dụng
                          </Link>{' '}
                          và{' '}
                          <Link href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: '#818CF8', textDecoration: 'underline' }}>
                            Chính sách bảo mật
                          </Link>{' '}
                          của chúng tôi.
                        </>
                      ) : (
                        <>
                          By clicking Launch Studio Now you agree to our{' '}
                          <Link href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: '#818CF8', textDecoration: 'underline' }}>
                            Terms of Use
                          </Link>{' '}
                          and{' '}
                          <Link href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: '#818CF8', textDecoration: 'underline' }}>
                            Privacy policy
                          </Link>.
                        </>
                      )}
                    </p>
                  </div>

                  {/* Actions: Back & Submit */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '12px', marginTop: '6px' }}>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setError('')
                        setStudioTab(2)
                      }}
                      style={{
                        padding: '11px',
                        backgroundColor: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        color: '#CBD5E1',
                        fontSize: '14px',
                        fontWeight: 500,
                        cursor: loading ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        transition: 'all 150ms',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.15)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)')}
                    >
                      <ArrowLeft size={15} />
                      <span>{t('backStep')}</span>
                    </button>

                    <button
                      type="submit"
                      disabled={loading}
                      style={{
                        padding: '11px',
                        backgroundColor: loading ? '#4338CA' : '#4F46E5',
                        border: 'none',
                        borderRadius: '8px',
                        color: 'white',
                        fontSize: '14.5px',
                        fontWeight: 600,
                        cursor: loading ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        boxShadow: '0 8px 16px -4px rgba(79, 70, 229, 0.4)',
                        transition: 'background-color 150ms',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#4338CA')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#4F46E5')}
                    >
                      {loading ? (
                        <>
                          <CircleNotch size={16} className="animate-spin" />
                          <span>{t('submittingStudio')}</span>
                        </>
                      ) : (
                        <>
                          <Sparkle size={16} weight="fill" />
                          <span>{t('submitStudio')}</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* ------------------------------------------------------------ */}
              {/* STEP 4: Launching Studio Screen                              */}
              {/* ------------------------------------------------------------ */}
              {studioTab === 4 && (
                <div style={{ textAlign: 'center', padding: '16px 0' }}>
                  <div
                    style={{
                      width: '56px',
                      height: '56px',
                      borderRadius: '50%',
                      backgroundColor: 'rgba(16, 185, 129, 0.15)',
                      color: '#34D399',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      margin: '0 auto 16px',
                    }}
                  >
                    <CheckCircle size={32} weight="fill" />
                  </div>
                  <h3 style={{ fontSize: '18px', fontWeight: 700, color: 'white', marginBottom: '8px' }}>
                    {t('step3Title')}
                  </h3>
                  <p style={{ color: '#94A3B8', fontSize: '13.5px', lineHeight: 1.5 }}>
                    {isPaidSelectedPlan
                      ? locale === 'vi'
                        ? `Đang chuyển sang bước chọn phương thức thanh toán cho gói STUVIN ${selectedPlanLabel} (${selectedCycle === 'yearly' ? 'Hàng năm -20%' : 'Hàng tháng'})...`
                        : `Redirecting to checkout for STUVIN ${selectedPlanLabel} (${selectedCycle === 'yearly' ? 'Annual -20%' : 'Monthly'})...`
                      : t('step3Subtitle')}
                  </p>
                </div>
              )}
            </div>

            <p style={{ textAlign: 'center', color: '#94A3B8', fontSize: '13.5px', marginTop: '20px' }}>
              {t('alreadyHaveAccount')}{' '}
              <Link href="/login" style={{ color: '#5EEAD4', fontWeight: 600, textDecoration: 'none' }}>
                {t('loginHere')}
              </Link>
            </p>
          </div>
        )}
      </div>
    </main>
  )
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div style={{ color: 'white', textAlign: 'center', padding: '40px' }}>Loading...</div>}>
      <RegisterContent />
    </Suspense>
  )
}
