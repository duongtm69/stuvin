'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import './navbar.css'
import { usePathname } from 'next/navigation'
import { useLocale } from 'next-intl'
import { switchLocale } from '@/lib/locale-client'
import {
  CalendarCheck,
  CreditCard,
  UsersThree,
  EnvelopeSimple,
  DeviceMobile,
  ChartLineUp,
  ShoppingBag,
  Plugs,
  CaretDown,
  ArrowRight,
  Globe,
  List,
  X,
  QrCode,
  Package,
  UserList,
  Lightning,
  TerminalWindow,
} from '@phosphor-icons/react'

export function PublicNavbar() {
  const [activeDropdown, setActiveDropdown] = useState<'MADE_FOR' | 'FEATURES' | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [mobileSection, setMobileSection] = useState<'MADE_FOR' | 'FEATURES' | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const [lastScrollY, setLastScrollY] = useState(0)

  const dropdownTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null)
  const locale = useLocale()
  const pathname = usePathname()

  // Scroll collapsing behavior
  useEffect(() => {
    function handleScroll() {
      const currentScrollY = window.scrollY
      if (currentScrollY > 60) {
        if (currentScrollY > lastScrollY + 5) {
          setCollapsed(true)
          setActiveDropdown(null)
        } else if (currentScrollY < lastScrollY - 10) {
          setCollapsed(false)
        }
      } else {
        setCollapsed(false)
      }
      setLastScrollY(currentScrollY)
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [lastScrollY])

  // Close dropdown on route change
  useEffect(() => {
    setActiveDropdown(null)
    setMobileMenuOpen(false)
  }, [pathname])

  useEffect(() => {
    const breakpoint = window.matchMedia('(max-width: 1100px)')
    const closeMenus = () => {
      setActiveDropdown(null)
      setMobileMenuOpen(false)
      setMobileSection(null)
    }
    breakpoint.addEventListener('change', closeMenus)
    return () => breakpoint.removeEventListener('change', closeMenus)
  }, [])

  const handleMouseEnter = (type: 'MADE_FOR' | 'FEATURES') => {
    if (dropdownTimeoutRef.current) {
      clearTimeout(dropdownTimeoutRef.current)
      dropdownTimeoutRef.current = null
    }
    setActiveDropdown(type)
  }

  const handleMouseLeave = () => {
    if (dropdownTimeoutRef.current) {
      clearTimeout(dropdownTimeoutRef.current)
    }
    dropdownTimeoutRef.current = setTimeout(() => {
      setActiveDropdown(null)
    }, 180)
  }

  const toggleLanguage = () => {
    const nextLocale = locale === 'vi' ? 'en' : 'vi'
    switchLocale(nextLocale)
  }

  return (
    <div
      className={collapsed ? 'public-navbar-compact' : undefined}
      style={{
        position: 'fixed',
        top: '24px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 100,
        width: 'calc(100% - 32px)',
        maxWidth: collapsed ? '490px' : '1040px',
        transition: 'max-width 350ms cubic-bezier(0.4, 0, 0.2, 1)',
      }}
      onMouseLeave={handleMouseLeave}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        setActiveDropdown(null)
        setMobileMenuOpen(false)
        mobileMenuButtonRef.current?.focus()
      }}
    >
      {/* Floating Pill Bar */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: collapsed ? '8px 14px 8px 20px' : '8px 12px 8px 22px',
          backgroundColor: 'rgba(30, 27, 75, 0.92)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          borderRadius: 'var(--radius-pill)',
          boxShadow: '0 12px 35px -8px rgba(15, 23, 42, 0.6), 0 4px 12px rgba(0, 0, 0, 0.3)',
          transition: 'all 350ms cubic-bezier(0.4, 0, 0.2, 1)',
          position: 'relative',
        }}
      >
        {/* Brand Logo */}
        <Link
          href="/"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            textDecoration: 'none',
            flexShrink: 0,
            marginRight: collapsed ? '24px' : '12px',
            transition: 'margin-right 350ms cubic-bezier(0.4, 0, 0.2, 1)',
          }}
        >
          <div
            style={{
              width: '32px',
              height: '32px',
              backgroundColor: '#FFFFFF',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '3px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
              flexShrink: 0,
            }}
          >
            <Image
              src="/logo-icon.png"
              alt="STUVIN"
              width={26}
              height={26}
              loading="eager"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
          <span
            style={{
              fontSize: '18px',
              fontFamily: 'var(--font-manrope)',
              fontWeight: 800,
              color: 'white',
              letterSpacing: '-0.02em',
            }}
          >
            STUVIN
          </span>
        </Link>

        {/* Middle Navigation Links (Desktop) */}
        <nav
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '20px',
            opacity: collapsed ? 0 : 1,
            maxHeight: collapsed ? '0px' : '40px',
            maxWidth: collapsed ? '0px' : '650px',
            overflow: 'visible',
            pointerEvents: collapsed ? 'none' : 'auto',
            transition: 'all 300ms cubic-bezier(0.4, 0, 0.2, 1)',
            whiteSpace: 'nowrap',
          }}
          className="public-navbar-desktop-only"
        >
          {/* 1. Made for (Hover & Click Mega Menu) */}
          <div
            style={{ position: 'relative' }}
            onMouseEnter={() => handleMouseEnter('MADE_FOR')}
          >
            <button
              type="button"
              aria-expanded={activeDropdown === 'MADE_FOR'}
              onClick={() => setActiveDropdown((prev) => (prev === 'MADE_FOR' ? null : 'MADE_FOR'))}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                fontSize: '13.5px',
                color: activeDropdown === 'MADE_FOR' ? '#FFFFFF' : 'rgba(255, 255, 255, 0.88)',
                fontWeight: 500,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                padding: '6px 4px',
                fontFamily: 'var(--font-inter)',
                transition: 'color 150ms',
              }}
            >
                <span>{locale === 'vi' ? 'Giải pháp' : 'Made for'}</span>
            </button>
          </div>

          {/* 2. Features (Hover & Click Mega Menu) */}
          <div
            style={{ position: 'relative' }}
            onMouseEnter={() => handleMouseEnter('FEATURES')}
          >
            <button
              type="button"
              aria-expanded={activeDropdown === 'FEATURES'}
              onClick={() => setActiveDropdown((prev) => (prev === 'FEATURES' ? null : 'FEATURES'))}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                fontSize: '13.5px',
                color: activeDropdown === 'FEATURES' ? '#FFFFFF' : 'rgba(255, 255, 255, 0.88)',
                fontWeight: 500,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                padding: '6px 4px',
                fontFamily: 'var(--font-inter)',
                transition: 'color 150ms',
              }}
            >
              <span>{locale === 'vi' ? 'Tính năng' : 'Features'}</span>
            </button>
          </div>

          {/* 3. Customer Stories */}
          <Link
            href="/customer-stories"
            style={{
              fontSize: '13.5px',
              color: 'rgba(255, 255, 255, 0.88)',
              fontWeight: 500,
              textDecoration: 'none',
              fontFamily: 'var(--font-inter)',
              padding: '6px 4px',
              transition: 'color 150ms',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = '#FFFFFF')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.88)')}
          >
            {locale === 'vi' ? 'Khách hàng' : 'Customer Stories'}
          </Link>

          {/* 4. Pricing */}
          <Link
            href="/pricing"
            style={{
              fontSize: '13.5px',
              color: 'rgba(255, 255, 255, 0.88)',
              fontWeight: 500,
              textDecoration: 'none',
              fontFamily: 'var(--font-inter)',
              padding: '6px 4px',
              transition: 'color 150ms',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = '#FFFFFF')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.88)')}
          >
            {locale === 'vi' ? 'Bảng giá' : 'Pricing'}
          </Link>

          {/* 5. Open a Studio */}
          <Link
            href="/opening-studio"
            style={{
              fontSize: '13.5px',
              color: 'rgba(255, 255, 255, 0.88)',
              fontWeight: 500,
              textDecoration: 'none',
              fontFamily: 'var(--font-inter)',
              padding: '6px 4px',
              transition: 'color 150ms',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = '#FFFFFF')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.88)')}
          >
            {locale === 'vi' ? 'Khởi tạo' : 'Open a Studio'}
          </Link>
        </nav>

        {/* Right Section: Language Toggle, Login & Mint Pill CTA */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
          {/* Language Switcher */}
          <button
            onClick={toggleLanguage}
            title="Switch Language"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              background: 'rgba(255, 255, 255, 0.1)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              borderRadius: '999px',
              padding: '4px 10px',
              fontSize: '12px',
              fontWeight: 600,
              color: 'white',
              fontFamily: 'var(--font-inter)',
              cursor: 'pointer',
              transition: 'background-color 150ms',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.2)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.1)')}
          >
            <Globe size={13} weight="bold" />
            <span>{locale.toUpperCase()}</span>
          </button>

          {/* Login Link */}
          <Link
            href="/login"
            className="public-navbar-desktop-only"
            style={{
              fontSize: '13.5px',
              fontWeight: 500,
              color: 'white',
              textDecoration: 'none',
              fontFamily: 'var(--font-inter)',
              padding: '6px 8px',
              transition: 'opacity 150ms',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.opacity = '0.8')}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = '1')}
          >
            {locale === 'vi' ? 'Đăng nhập' : 'Login'}
          </Link>

          {/* Primary Mint Pill CTA Button */}
          <Link
            href="/register"
            className="public-navbar-desktop-only"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'var(--brand-mint-500)',
              color: 'var(--brand-neutral-900)',
              fontSize: '13.5px',
              fontWeight: 700,
              padding: '8px 18px',
              borderRadius: 'var(--radius-pill)',
              textDecoration: 'none',
              fontFamily: 'var(--font-inter)',
              boxShadow: '0 4px 14px rgba(45, 212, 191, 0.35)',
              transition: 'transform 150ms, backgroundColor 150ms',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--brand-mint-300)'
              e.currentTarget.style.transform = 'scale(1.03)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--brand-mint-500)'
              e.currentTarget.style.transform = 'scale(1)'
            }}
          >
            <span>{locale === 'vi' ? 'Bắt đầu miễn phí' : 'Get Started Free'}</span>
            <ArrowRight size={14} weight="bold" />
          </Link>

          {/* Mobile Hamburger Button */}
          <button
            ref={mobileMenuButtonRef}
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="mobile-hamburger-btn"
            style={{
              display: 'none',
              alignItems: 'center',
              justifyContent: 'center',
              width: '36px',
              height: '36px',
              background: 'rgba(255, 255, 255, 0.1)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              borderRadius: '8px',
              color: 'white',
              cursor: 'pointer',
            }}
            aria-label={locale === 'vi' ? 'Mở hoặc đóng menu' : 'Toggle mobile menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="public-mobile-navigation"
          >
            {mobileMenuOpen ? <X size={20} weight="bold" /> : <List size={20} weight="bold" />}
          </button>
        </div>
      </header>

      {/* ========================================================================= */}
      {/* MEGA-DROPDOWN: "Made for" (Matching media_1788677200431.png) */}
      {/* ========================================================================= */}
      {activeDropdown === 'MADE_FOR' && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 10px)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: '100%',
            maxWidth: '1040px',
            backgroundColor: '#FFFFFF',
            borderRadius: '20px',
            border: '1px solid rgba(0, 0, 0, 0.08)',
            boxShadow: '0 25px 50px -12px rgba(15, 23, 42, 0.25), 0 4px 16px rgba(0, 0, 0, 0.08)',
            padding: '32px 36px',
            display: 'grid',
            gridTemplateColumns: '310px 1px 1fr',
            gap: '32px',
            animation: 'dropdownFadeIn 220ms cubic-bezier(0.16, 1, 0.3, 1)',
            zIndex: 101,
          }}
          onMouseEnter={() => handleMouseEnter('MADE_FOR')}
        >
          {/* Left Column: Heading & Subtitle */}
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', paddingRight: '8px' }}>
            <h3
              style={{
                fontSize: '22px',
                fontFamily: 'var(--font-manrope)',
                fontWeight: 700,
                color: '#0F172A',
                lineHeight: 1.3,
                margin: '0 0 10px 0',
                letterSpacing: '-0.02em',
              }}
            >
              {locale === 'vi' ? 'Đa dạng mô hình studio, một nền tảng quản lý' : 'Different studios, one platform'}
            </h3>
            <p
              style={{
                fontSize: '14px',
                color: '#64748B',
                fontFamily: 'var(--font-inter)',
                lineHeight: 1.5,
                margin: 0,
              }}
            >
              {locale === 'vi' ? 'Được thiết kế chuẩn mực theo cách studio của bạn vận hành' : 'Built for the way you run your studio'}
            </p>
          </div>

          {/* Vertical Divider */}
          <div style={{ width: '1px', backgroundColor: '#E2E8F0', height: '100%' }} />

          {/* Right Area: Made for (2 Columns) */}
          <div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: '#94A3B8',
                marginBottom: '16px',
                fontFamily: 'var(--font-inter)',
              }}
            >
              {locale === 'vi' ? 'Dành cho' : 'Made for'}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '24px', rowGap: '10px' }}>
              {/* Column 1: Mind, Body & Rhythm */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <Link
                  href="/studios/yoga-studio-software"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Yoga & Thiền định' : 'Yoga & Wellness'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
                <Link
                  href="/studios/pilates-studio-software"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Pilates & Reformer' : 'Pilates & Reformer'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
                <Link
                  href="/studios/dance-studio-software"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Dance & Múa cột' : 'Dance & Aerial Studios'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
                <Link
                  href="/studios/spin-studio-software"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Đạp xe trong nhà' : 'Indoor Cycling'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
                <Link
                  href="/studios/barre-studio-software"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Barre & Vận động' : 'Barre & Movement'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
              </div>

              {/* Column 2: Energy, Strength & Scale */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <Link
                  href="/studios/boxing-studio-software"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Boxing & Võ thuật' : 'Boxing & Martial Arts'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
                <Link
                  href="/studios/bootcamp-studio-software"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Bootcamp & Thể lực HIIT' : 'Bootcamp & HIIT'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
                <Link
                  href="/studios/fitness-studio-software"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Phòng tập Fitness & Gym' : 'Fitness Studios'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
                <Link
                  href="/studios/pt-studio-software"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Studio PT & Kèm nhóm nhỏ' : 'PT & Semi-Private Studios'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
                <Link
                  href="/studios/multilocations-franchises"
                  className="mega-menu-link"
                  style={madeForLinkStyle}
                >
                  <span>{locale === 'vi' ? 'Chuỗi Studio & Nhượng quyền' : 'Multi-location & Franchise'}</span>
                  <ArrowRight size={14} className="hover-arrow" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MEGA-DROPDOWN: "Features" (Matching media_1788677200432.png) */}
      {/* ========================================================================= */}
      {activeDropdown === 'FEATURES' && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 10px)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: '100%',
            maxWidth: '1040px',
            backgroundColor: '#FFFFFF',
            borderRadius: '20px',
            border: '1px solid rgba(0, 0, 0, 0.08)',
            boxShadow: '0 25px 50px -12px rgba(15, 23, 42, 0.25), 0 4px 16px rgba(0, 0, 0, 0.08)',
            padding: '28px 34px',
            animation: 'dropdownFadeIn 220ms cubic-bezier(0.16, 1, 0.3, 1)',
            zIndex: 101,
          }}
          onMouseEnter={() => handleMouseEnter('FEATURES')}
        >
          {/* Header Title */}
          <div style={{ marginBottom: '20px' }}>
            <h3
              style={{
                fontSize: '22px',
                fontFamily: 'var(--font-manrope)',
                fontWeight: 700,
                color: '#0F172A',
                margin: 0,
                letterSpacing: '-0.02em',
              }}
            >
              {locale === 'vi' ? 'Tính năng' : 'Features'}
            </h3>
          </div>

          {/* 3 Columns Grid with Dividers */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1px 1fr 1px 1fr',
              gap: '24px',
              alignItems: 'start',
            }}
          >
            {/* Column 1: Studio Operations */}
            <div>
              <div style={featureSectionHeaderStyle}>{locale === 'vi' ? 'Vận hành studio' : 'Studio Operations'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <FeatureCardLink
                  href="/features/class-scheduling-booking"
                  icon={CalendarCheck}
                  title={locale === 'vi' ? 'Lịch học & Đặt chỗ' : 'Scheduling & Booking'}
                  subtitle={locale === 'vi' ? 'Tối ưu thao tác, học viên tự đặt lịch tiện lợi' : 'Fewer clicks, seamless member booking'}
                />
                <FeatureCardLink
                  href="/features/attendance-checkin"
                  icon={QrCode}
                  title={locale === 'vi' ? 'Điểm danh & Check-in' : 'Attendance & Check-in'}
                  subtitle={locale === 'vi' ? '1-chạm siêu tốc, quét mã QR và kiosk tablet' : '1-tap check-in, QR scanning & tablet kiosk'}
                />
                <FeatureCardLink
                  href="/features/membership-management"
                  icon={Package}
                  title={locale === 'vi' ? 'Hội viên & Gói tập' : 'Memberships & Packages'}
                  subtitle={locale === 'vi' ? 'Quản lý gói buổi, chu kỳ thẻ và ví tín dụng' : 'Flexible passes, recurring tiers & credit wallets'}
                />
                <FeatureCardLink
                  href="/features/payments"
                  icon={CreditCard}
                  title={locale === 'vi' ? 'Thanh toán & Hóa đơn' : 'Payments & Billing'}
                  subtitle={locale === 'vi' ? 'VietQR tự động, 0% phí nền tảng, đối soát tức thì' : 'Automated VietQR, 0% platform fee & instant reconciliation'}
                />
              </div>
            </div>

            {/* Divider 1 */}
            <div style={{ width: '1px', backgroundColor: '#E2E8F0', height: '100%' }} />

            {/* Column 2: Members & Growth */}
            <div>
              <div style={featureSectionHeaderStyle}>{locale === 'vi' ? 'Học viên & Tăng trưởng' : 'Members & Growth'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <FeatureCardLink
                  href="/features/audience-advanced-marketing"
                  icon={UserList}
                  title={locale === 'vi' ? 'Quản lý học viên & CRM' : 'Members & CRM'}
                  subtitle={locale === 'vi' ? 'Hồ sơ 360°, lịch sử tập luyện và chăm sóc hội viên' : '360° member profiles, workout history & retention'}
                />
                <FeatureCardLink
                  href="/features/marketing"
                  icon={EnvelopeSimple}
                  title={locale === 'vi' ? 'Marketing & Tương tác' : 'Marketing & Engagement'}
                  subtitle={locale === 'vi' ? 'Chiến dịch gửi tin Zalo, SMS và nuôi dưỡng hội viên' : 'Targeted Zalo & SMS campaigns from day one'}
                />
                <FeatureCardLink
                  href="/features/automations"
                  icon={Lightning}
                  title={locale === 'vi' ? 'Tự động hóa & Quy trình' : 'Automations & Workflows'}
                  subtitle={locale === 'vi' ? 'Nhắc lịch, cảnh báo hết gói và tái kích hoạt tự động' : 'Smart triggers, expiry alerts & win-back automations'}
                />
                <FeatureCardLink
                  href="/features/team-payroll"
                  icon={UsersThree}
                  title={locale === 'vi' ? 'Nhân sự & Tính lương' : 'Team & Payroll'}
                  subtitle={locale === 'vi' ? 'Tự động tính lương ca dạy, hoa hồng và thưởng' : 'Automated shift wages, commissions & bonuses'}
                />
              </div>
            </div>

            {/* Divider 2 */}
            <div style={{ width: '1px', backgroundColor: '#E2E8F0', height: '100%' }} />

            {/* Column 3: Platform & Scale */}
            <div>
              <div style={featureSectionHeaderStyle}>{locale === 'vi' ? 'Nền tảng & Mở rộng' : 'Platform & Scale'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <FeatureCardLink
                  href="/features/performance-dashboard"
                  icon={ChartLineUp}
                  title={locale === 'vi' ? 'Báo cáo & Phân tích' : 'Reports & Analytics'}
                  subtitle={locale === 'vi' ? 'Báo cáo doanh thu, sĩ số và công suất phòng trực quan' : 'Real-time revenue, attendance & studio performance'}
                />
                <FeatureCardLink
                  href="/features/branded-app"
                  icon={DeviceMobile}
                  title={locale === 'vi' ? 'Ứng dụng thương hiệu riêng' : 'Branded Member App'}
                  subtitle={locale === 'vi' ? 'App mobile iOS & Android mang nhận diện riêng của studio' : 'Custom iOS & Android app tailored to your studio brand'}
                />
                <FeatureCardLink
                  href="/features/sales"
                  icon={ShoppingBag}
                  title={locale === 'vi' ? 'Bán lẻ tại quầy' : 'Studio Sales'}
                  subtitle={locale === 'vi' ? 'Bán phụ kiện, thảm tập, nước uống nhanh gọn' : 'In-studio POS, merchandise & retail concessions'}
                />
                <FeatureCardLink
                  href="/features/integrations"
                  icon={Plugs}
                  title={locale === 'vi' ? 'Tích hợp hệ thống' : 'Integrations'}
                  subtitle={locale === 'vi' ? 'Kết nối linh hoạt với ngân hàng, Zalo, SMS Brandname' : 'Seamless connections with banks, webhooks & messaging'}
                />
                <FeatureCardLink
                  href="/developers"
                  icon={TerminalWindow}
                  title="STUVIN API"
                  subtitle={locale === 'vi' ? 'API mở dành cho chuỗi đa cơ sở và đối tác kỹ thuật' : 'Modern developer API & webhooks for multi-location scale'}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MOBILE MENU ACCORDION */}
      {/* ========================================================================= */}
      {mobileMenuOpen && (
        <nav
          id="public-mobile-navigation"
          className="public-navbar-mobile-panel"
          aria-label={locale === 'vi' ? 'Điều hướng' : 'Navigation'}
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            left: 0,
            right: 0,
            backgroundColor: '#0F172A',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            borderRadius: '16px',
            padding: '20px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
            maxHeight: 'calc(100dvh - 112px)',
            overflowY: 'auto',
            zIndex: 102,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Mobile Made for */}
            <div>
              <button
                onClick={() => setMobileSection(mobileSection === 'MADE_FOR' ? null : 'MADE_FOR')}
                style={mobileHeaderButtonStyle}
              >
                <span>{locale === 'vi' ? 'Dành cho' : 'Made for'}</span>
                <CaretDown
                  size={14}
                  style={{
                    transform: mobileSection === 'MADE_FOR' ? 'rotate(180deg)' : 'rotate(0)',
                    transition: 'transform 200ms ease',
                  }}
                />
              </button>
              {mobileSection === 'MADE_FOR' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px 0 6px 12px' }}>
                  <Link href="/studios/yoga-studio-software" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Yoga & Thiền định' : 'Yoga & Wellness'}</Link>
                  <Link href="/studios/pilates-studio-software" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Pilates & Reformer' : 'Pilates & Reformer'}</Link>
                  <Link href="/studios/dance-studio-software" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Dance & Múa cột' : 'Dance & Aerial Studios'}</Link>
                  <Link href="/studios/spin-studio-software" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Đạp xe trong nhà' : 'Indoor Cycling'}</Link>
                  <Link href="/studios/barre-studio-software" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Barre & Vận động' : 'Barre & Movement'}</Link>
                  <Link href="/studios/boxing-studio-software" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Boxing & Võ thuật' : 'Boxing & Martial Arts'}</Link>
                  <Link href="/studios/bootcamp-studio-software" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Bootcamp & Thể lực HIIT' : 'Bootcamp & HIIT'}</Link>
                  <Link href="/studios/fitness-studio-software" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Phòng tập Fitness & Gym' : 'Fitness Studios'}</Link>
                  <Link href="/studios/pt-studio-software" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Studio PT & Kèm nhóm nhỏ' : 'PT & Semi-Private Studios'}</Link>
                  <Link href="/studios/multilocations-franchises" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Chuỗi Studio & Nhượng quyền' : 'Multi-location & Franchise'}</Link>
                </div>
              )}
            </div>

            {/* Mobile Features */}
            <div>
              <button
                onClick={() => setMobileSection(mobileSection === 'FEATURES' ? null : 'FEATURES')}
                style={mobileHeaderButtonStyle}
              >
                <span>{locale === 'vi' ? 'Tính năng' : 'Features'}</span>
                <CaretDown
                  size={14}
                  style={{
                    transform: mobileSection === 'FEATURES' ? 'rotate(180deg)' : 'rotate(0)',
                    transition: 'transform 200ms ease',
                  }}
                />
              </button>
              {mobileSection === 'FEATURES' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px 0 6px 12px' }}>
                  <Link href="/features/class-scheduling-booking" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Lịch học & Đặt chỗ' : 'Scheduling & Booking'}</Link>
                  <Link href="/features/attendance-checkin" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Điểm danh & Check-in' : 'Attendance & Check-in'}</Link>
                  <Link href="/features/membership-management" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Hội viên & Gói tập' : 'Memberships & Packages'}</Link>
                  <Link href="/features/audience-advanced-marketing" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Quản lý học viên & CRM' : 'Members & CRM'}</Link>
                  <Link href="/features/payments" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Thanh toán & Hóa đơn' : 'Payments & Billing'}</Link>
                  <Link href="/features/team-payroll" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Nhân sự & Tính lương' : 'Team & Payroll'}</Link>
                  <Link href="/features/marketing" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Marketing & Tương tác' : 'Marketing & Engagement'}</Link>
                  <Link href="/features/automations" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Tự động hóa & Quy trình' : 'Automations & Workflows'}</Link>
                  <Link href="/features/performance-dashboard" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Báo cáo & Phân tích' : 'Reports & Analytics'}</Link>
                  <Link href="/features/branded-app" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Ứng dụng thương hiệu riêng' : 'Branded Member App'}</Link>
                  <Link href="/features/sales" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Bán lẻ tại quầy' : 'Studio Sales'}</Link>
                  <Link href="/features/integrations" style={mobileSubLinkStyle}>{locale === 'vi' ? 'Tích hợp hệ thống' : 'Integrations'}</Link>
                  <Link href="/developers" style={mobileSubLinkStyle}>STUVIN API</Link>
                </div>
              )}
            </div>

            {/* Customer Stories */}
            <Link href="/customer-stories" style={mobileHeaderLinkStyle}>
              {locale === 'vi' ? 'Khách hàng' : 'Customer Stories'}
            </Link>

            {/* Pricing */}
            <Link href="/pricing" style={mobileHeaderLinkStyle}>
              {locale === 'vi' ? 'Bảng giá' : 'Pricing'}
            </Link>

            {/* Open a Studio */}
            <Link href="/opening-studio" style={mobileHeaderLinkStyle}>
              {locale === 'vi' ? 'Khởi tạo' : 'Open a Studio'}
            </Link>

            {/* Actions */}
            <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.1)', paddingTop: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <Link
                href="/login"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '10px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  color: 'white',
                  textDecoration: 'none',
                  fontWeight: 600,
                  fontSize: '14px',
                }}
              >
                {locale === 'vi' ? 'Đăng nhập' : 'Login'}
              </Link>
              <Link
                href="/register"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '12px',
                  borderRadius: '999px',
                  backgroundColor: 'var(--brand-mint-500)',
                  color: '#0F172A',
                  textDecoration: 'none',
                  fontWeight: 700,
                  fontSize: '14px',
                }}
              >
                <span>{locale === 'vi' ? 'Bắt đầu miễn phí' : 'Get Started Free'}</span>
                <ArrowRight size={14} weight="bold" />
              </Link>
            </div>
          </div>
        </nav>
      )}


    </div>
  )
}

function FeatureCardLink({
  href,
  icon: Icon,
  title,
  subtitle,
}: {
  href: string
  icon: React.ElementType
  title: string
  subtitle: string
}) {
  return (
    <Link href={href} className="feature-card-link">
      <div
        style={{
          width: '32px',
          height: '32px',
          borderRadius: '8px',
          backgroundColor: '#F0FDFA',
          border: '1px solid #CCFBF1',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#0D9488',
          flexShrink: 0,
          marginTop: '2px',
        }}
      >
        <Icon size={18} weight="bold" />
      </div>
      <div>
        <div
          className="feature-title"
          style={{
            fontSize: '14px',
            fontWeight: 600,
            color: '#0F172A',
            fontFamily: 'var(--font-inter)',
            lineHeight: 1.3,
            transition: 'color 150ms ease',
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontSize: '12px',
            color: '#64748B',
            fontFamily: 'var(--font-inter)',
            marginTop: '2px',
            lineHeight: 1.4,
          }}
        >
          {subtitle}
        </div>
      </div>
    </Link>
  )
}

const madeForLinkStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '7px 10px',
  borderRadius: '8px',
  textDecoration: 'none',
  fontSize: '14px',
  fontWeight: 500,
}

const featureSectionHeaderStyle: React.CSSProperties = {
  fontSize: '12px',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  color: '#94A3B8',
  marginBottom: '14px',
  fontFamily: 'var(--font-inter)',
}

const mobileHeaderButtonStyle: React.CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '8px 0',
  background: 'none',
  border: 'none',
  color: '#FFFFFF',
  fontSize: '15px',
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'var(--font-inter)',
}

const mobileHeaderLinkStyle: React.CSSProperties = {
  display: 'block',
  padding: '8px 0',
  color: '#FFFFFF',
  fontSize: '15px',
  fontWeight: 600,
  textDecoration: 'none',
  fontFamily: 'var(--font-inter)',
}

const mobileSubLinkStyle: React.CSSProperties = {
  fontSize: '13.5px',
  color: '#94A3B8',
  textDecoration: 'none',
  padding: '4px 0',
}
