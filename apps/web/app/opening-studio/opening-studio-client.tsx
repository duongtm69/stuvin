'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Sparkle,
  ArrowRight,
  CheckCircle,
  CalendarCheck,
  UserPlus,
  DeviceMobile,
  UsersThree,
  Clock,
  TrendUp,
  Storefront,
  CreditCard,
  QrCode,
  Globe,
  ChartBar,
  VideoCamera,
  MegaphoneSimple,
  X,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

// ============================================================================
// DATA & CONSTANTS
// ============================================================================

const TRUSTED_STUDIOS = [
  { name: 'ONYX' },
  { name: 'MERIDIAN' },
  { name: 'EAST OF EDEN' },
  { name: 'SWEAT' },
  { name: 'PI STUDIO' },
  { name: 'MAD' },
  { name: '1|SCULPT' },
  { name: 'ZENITH' },
  { name: 'BONDI' },
]

const CORE_FEATURES = [
  {
    icon: CalendarCheck,
    nameVi: 'Xếp lịch học & Đặt chỗ',
    nameEn: 'Class Scheduling & Booking',
    descVi: 'Xếp lịch linh hoạt cho lớp nhóm, ca tập 1-1 và sự kiện hội thảo.',
    descEn: 'Flexible scheduling for group classes, 1-on-1 private sessions, and events.',
  },
  {
    icon: UserPlus,
    nameVi: 'Quản lý hội viên & CRM',
    nameEn: 'Member CRM & Retention',
    descVi: 'Quản lý thông tin học viên, lịch sử tập luyện và phễu chuyển đổi.',
    descEn: 'Member profiles, workout history, lead stages, and conversion funnels.',
  },
  {
    icon: DeviceMobile,
    nameVi: 'Mobile App thương hiệu riêng',
    nameEn: 'Branded Mobile Apps',
    descVi: 'Ứng dụng di động riêng mang nhận diện logo và màu sắc của studio.',
    descEn: 'White-label mobile app with your studio logo, colors, and branding.',
  },
  {
    icon: CreditCard,
    nameVi: 'Thanh toán & Hóa đơn',
    nameEn: 'Payments & Invoicing',
    descVi: 'Thanh toán tự động VietQR, thẻ ngân hàng và xuất hóa đơn điện tử.',
    descEn: 'VietQR dynamic QR codes, credit cards, and automated invoicing.',
  },
  {
    icon: QrCode,
    nameVi: 'Kiểm soát ra vào & QR Check-in',
    nameEn: 'Access Control & QR Check-in',
    descVi: 'Điểm danh 1-chạm qua mã QR tại cửa, tự động tích hợp barrier/cổng từ.',
    descEn: '1-tap QR check-in at front desk, integratable with gates/turnstiles.',
  },
  {
    icon: Globe,
    nameVi: 'Tích hợp Booking Website',
    nameEn: 'Website Booking Widget',
    descVi: 'Widget booking nhúng trực tiếp website giúp học viên đặt lịch 24/7.',
    descEn: 'Embeddable booking widget for your website for 24/7 client booking.',
  },
  {
    icon: Storefront,
    nameVi: 'Bán lẻ & POS tại quầy',
    nameEn: 'POS & Retail Store',
    descVi: 'Bán lẻ thảm tập, trang phục, thức uống và phụ kiện ngay tại quầy.',
    descEn: 'Sell mats, apparel, beverages, and accessories right at the front desk.',
  },
  {
    icon: ChartBar,
    nameVi: 'Báo cáo & Phân tích',
    nameEn: 'Analytics & Reports',
    descVi: 'Báo cáo doanh thu, tỷ lệ lấp đầy ca dạy và đánh giá hiệu suất HLV.',
    descEn: 'Real-time revenue reports, class fill rates, and instructor payroll performance.',
  },
  {
    icon: VideoCamera,
    nameVi: 'Lớp trực tuyến & Video VOD',
    nameEn: 'Livestream & Video On-Demand',
    descVi: 'Tích hợp lớp học trực tuyến Zoom và kho bài tập video theo yêu cầu.',
    descEn: 'Zoom integration for live sessions and on-demand workout video library.',
  },
  {
    icon: MegaphoneSimple,
    nameVi: 'Marketing tự động đa kênh',
    nameEn: 'Automated Marketing',
    descVi: 'Tự động gửi email, tin nhắn Zalo kích hoạt lại học viên ngủ quên.',
    descEn: 'Automated email and Zalo ZNS campaigns to re-engage inactive members.',
  },
]

const ACTIONABLE_GUIDES = [
  {
    image: '/images/5-open-sign.jpg',
    badgeVi: 'CẨM NANG',
    badgeEn: 'GUIDE',
    titleVi: 'Kế hoạch tài chính & dự toán chi phí mở Boutique Studio từ A-Z',
    titleEn: 'Financial Planning & Cost Estimation for Boutique Studios from A-Z',
    readTimeVi: '8 phút đọc',
    readTimeEn: '8 min read',
    href: '/blog',
  },
  {
    image: '/images/10-expert-advice.jpg',
    badgeVi: 'CHIẾN LƯỢC',
    badgeEn: 'PLAYBOOK',
    titleVi: 'Chiến lược thu hút 100 học viên đầu tiên trong tuần lễ khai trương',
    titleEn: 'Strategies to Attract Your First 100 Members During Grand Opening Week',
    readTimeVi: '6 phút đọc',
    readTimeEn: '6 min read',
    href: '/blog',
  },
  {
    image: '/images/1-yoga.jpg',
    badgeVi: 'DANH MỤC TIÊU CHUẨN',
    badgeEn: 'CHECKLIST',
    titleVi: 'Quy chuẩn thiết kế không gian & danh mục trang thiết bị tiêu chuẩn',
    titleEn: 'Studio Space Layout Standards & Equipment Checklist',
    readTimeVi: '5 phút đọc',
    readTimeEn: '5 min read',
    href: '/blog',
  },
]

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export function OpeningStudioClient() {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const [demoModalOpen, setDemoModalOpen] = useState(false)
  const [demoSubmitted, setDemoSubmitted] = useState(false)
  const [demoName, setDemoName] = useState('')
  const [demoPhone, setDemoPhone] = useState('')
  const [demoDiscipline, setDemoDiscipline] = useState('')

  const handleDemoSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await fetch('/api/public/webchat/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studioSlug: 'stuvin-platform',
          name: demoName.trim() || 'Opening Studio Lead',
          phone: demoPhone.trim() || '0900000000',
          message: `[Opening Studio] ${demoDiscipline.trim()}`,
        }),
      })
    } catch {
      // Non-fatal fallback
    }
    setDemoSubmitted(true)
    setDemoName('')
    setDemoPhone('')
    setDemoDiscipline('')
    setTimeout(() => {
      setDemoSubmitted(false)
      setDemoModalOpen(false)
    }, 2500)
  }

  return (
    <div
      style={{
        position: 'relative',
        backgroundColor: '#0F172A',
        minHeight: '100vh',
        fontFamily: 'var(--font-inter)',
      }}
    >
      {/* Floating Navbar */}
      <PublicNavbar />

      {/* ========================================================================= */}
      {/* UPPER CURTAIN: LIGHT/CLEAN EDITORIAL CONTAINER */}
      {/* ========================================================================= */}
      <div
        id="curtain-upper"
        style={{
          position: 'relative',
          zIndex: 10,
          backgroundColor: '#FAFBFB',
          borderBottomLeftRadius: '44px',
          borderBottomRightRadius: '44px',
          boxShadow: '0 32px 64px -16px rgba(0, 0, 0, 0.45)',
          overflow: 'hidden',
        }}
      >
        {/* ----------------------------------------------------------------------- */}
        {/* 1. HERO SECTION WITH BACKGROUND IMAGE */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            position: 'relative',
            minHeight: '660px',
            display: 'flex',
            alignItems: 'flex-end',
            paddingBottom: '80px',
            paddingLeft: '24px',
            paddingRight: '24px',
            overflow: 'hidden',
          }}
        >
          {/* Background Image with Dark Atmospheric Gradient */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 0,
            }}
          >
            <img
              src="/images/reformer-curtain-bg.jpg"
              alt="Opening a Boutique Studio"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: 'center 35%',
                display: 'block',
              }}
            />
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background:
                  'linear-gradient(to top, rgba(7, 24, 18, 0.95) 0%, rgba(15, 23, 42, 0.65) 45%, rgba(15, 23, 42, 0.4) 100%)',
              }}
            />
          </div>

          {/* Hero Content */}
          <div
            style={{
              position: 'relative',
              zIndex: 1,
              maxWidth: '1240px',
              margin: '0 auto',
              width: '100%',
            }}
          >
            <div style={{ maxWidth: '780px' }}>
              {/* Eyebrow Badge */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 14px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(45, 212, 191, 0.18)',
                  border: '1px solid rgba(45, 212, 191, 0.35)',
                  color: '#2DD4BF',
                  fontSize: '12px',
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  marginBottom: '20px',
                }}
              >
                <Sparkle size={13} weight="fill" />
                <span>{isVi ? 'BẠN ĐANG MỞ STUDIO MỚI?' : 'OPENING A STUDIO?'}</span>
              </div>

              {/* Title */}
              <h1
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(40px, 5.8vw, 68px)',
                  fontWeight: 800,
                  letterSpacing: '-0.025em',
                  color: '#FFFFFF',
                  lineHeight: 1.1,
                  margin: '0 0 18px 0',
                }}
              >
                {isVi ? 'Khởi đầu vững chắc cho Studio của bạn' : 'Get the strongest start for your studio'}
              </h1>

              {/* Subtitle */}
              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: '17px',
                  lineHeight: 1.6,
                  color: 'rgba(255, 255, 255, 0.85)',
                  margin: '0 0 32px 0',
                  maxWidth: '620px',
                }}
              >
                {isVi
                  ? 'Trọn bộ giải pháp công nghệ và quy trình giúp bạn tự tin mở studio, thu hút 100 học viên đầu tiên và vận hành trơn tru từ ngày đầu tiên.'
                  : 'Everything you need to launch and grow your new boutique studio without complexity. Confidently open, attract your first 100 members, and run seamlessly.'}
              </p>

              {/* Action Button */}
              <div>
                <button
                  onClick={() => setDemoModalOpen(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    backgroundColor: '#2DD4BF',
                    color: '#072018',
                    border: 'none',
                    padding: '13px 30px',
                    borderRadius: '9999px',
                    fontSize: '14.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 8px 24px -4px rgba(45, 212, 191, 0.5)',
                    transition: 'all 200ms ease',
                    fontFamily: 'var(--font-inter)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-2px)'
                    e.currentTarget.style.boxShadow =
                      '0 12px 28px -4px rgba(45, 212, 191, 0.65)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)'
                    e.currentTarget.style.boxShadow =
                      '0 8px 24px -4px rgba(45, 212, 191, 0.5)'
                  }}
                >
                  <span>{isVi ? 'Đặt lịch tư vấn & Demo' : 'Book a demo'}</span>
                  <ArrowRight size={15} weight="bold" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 2. TRUSTED STUDIOS LOGO BANNER */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            padding: '44px 24px 54px 24px',
            maxWidth: '1240px',
            margin: '0 auto',
            textAlign: 'center',
            borderBottom: '1px solid #EEF2F6',
          }}
        >
          <div
            style={{
              fontSize: '13px',
              fontWeight: 600,
              color: '#94A3B8',
              letterSpacing: '0.04em',
              marginBottom: '26px',
            }}
          >
            {isVi ? 'ĐƯỢC TIN DÙNG BỞI CÁC BOUTIQUE STUDIO HÀNG ĐẦU' : 'TRUSTED BY TOP BOUTIQUE STUDIOS'}
          </div>

          <div
            className="trusted-studios-ribbon"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexWrap: 'wrap',
              gap: '40px',
            }}
          >
            {TRUSTED_STUDIOS.map((studio, idx) => (
              <span
                key={idx}
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '16px',
                  fontWeight: 900,
                  letterSpacing: '0.08em',
                  color: '#0F172A',
                  opacity: 0.65,
                  cursor: 'default',
                  transition: 'opacity 200ms ease',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
                onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.65')}
              >
                {studio.name}
              </span>
            ))}
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 3. "YOU'VE GOT THE PASSION. WE'VE GOT THE PLATFORM." */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            padding: '80px 24px 90px 24px',
            maxWidth: '1200px',
            margin: '0 auto',
          }}
        >
          {/* Top Row: Two Column Editorial Header */}
          <div
            className="passion-platform-header"
            style={{
              display: 'grid',
              gridTemplateColumns: '1.1fr 1fr',
              gap: '48px',
              alignItems: 'center',
              marginBottom: '54px',
            }}
          >
            <div>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(32px, 4vw, 48px)',
                  fontWeight: 800,
                  letterSpacing: '-0.025em',
                  color: '#0F172A',
                  lineHeight: 1.15,
                  margin: 0,
                }}
              >
                {isVi ? 'Bạn có đam mê giảng dạy. Chúng tôi có nền tảng vận hành.' : "You’ve got the passion. We’ve got the platform."}
              </h2>
            </div>
            <div>
              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: '16px',
                  lineHeight: 1.65,
                  color: '#64748B',
                  margin: 0,
                }}
              >
                {isVi
                  ? 'Ngay từ ngày khai trương, bạn cần một giải pháp giúp tập trung 100% vào việc giảng dạy và trải nghiệm của học viên, thay vì phải chìm trong những file Excel phức tạp hay tin nhắn Zalo quá tải. STUVIN hợp nhất mọi khâu vận hành từ xếp lịch, thanh toán đến chăm sóc khách hàng trên một nền tảng duy nhất.'
                  : 'From opening day, you need software that lets you focus 100% on teaching and member experience—not getting overwhelmed by spreadsheets and manual messaging. STUVIN centralizes scheduling, automated payments, and client retention in one unified platform.'}
              </p>
            </div>
          </div>

          {/* Bottom Row: Photo + Tinted Quote Card */}
          <div
            className="passion-platform-media"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '24px',
              alignItems: 'stretch',
            }}
          >
            {/* Left Photo */}
            <div
              style={{
                borderRadius: '24px',
                overflow: 'hidden',
                minHeight: '340px',
                boxShadow: '0 12px 32px -8px rgba(0, 0, 0, 0.08)',
              }}
            >
              <img
                src="/images/2-pilates.jpg"
                alt="Studio Passion Experience"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
            </div>

            {/* Right Tinted Quote Card */}
            <div
              style={{
                backgroundColor: '#F0FDFA',
                border: '1px solid #CCFBF1',
                borderRadius: '24px',
                padding: '44px 40px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  backgroundColor: '#CCFBF1',
                  color: '#0D9488',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '20px',
                }}
              >
                <Sparkle size={20} weight="fill" />
              </div>

              <blockquote
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(20px, 2.4vw, 24px)',
                  fontWeight: 700,
                  color: '#0F172A',
                  lineHeight: 1.45,
                  margin: '0 0 28px 0',
                }}
              >
                {isVi
                  ? '“Tôi muốn có một nền tảng vận hành bài bản ngay từ đầu để sau này mở thêm cơ sở không phải đập đi xây lại. STUVIN đã cho tôi sự tự tin tuyệt đối để mở studio và phát triển vững vàng từ ngày đầu tiên.”'
                  : '“I wanted a solid operational system from day one so opening future locations wouldn’t mean starting from scratch. STUVIN gave me total confidence to launch and scale right from our grand opening.”'}
              </blockquote>

              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '9999px',
                    overflow: 'hidden',
                    backgroundColor: '#99F6E4',
                  }}
                >
                  <img
                    src="/images/8-stretch-connect.jpg"
                    alt="Ngọc Bích"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A' }}>
                    Ngọc Bích
                  </div>
                  <div style={{ fontSize: '12.5px', color: '#64748B' }}>
                    Founder &amp; Master Trainer, Zenith Pilates
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 4. "READY TO HIT YOUR STRIDE?" (BENTO GRID 5 CARDS) */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            padding: '20px 24px 90px 24px',
            maxWidth: '1200px',
            margin: '0 auto',
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: '50px' }}>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(32px, 4.5vw, 48px)',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: '#0F172A',
                margin: '0 0 12px 0',
              }}
            >
              {isVi ? 'Sẵn sàng bứt phá cùng Studio của bạn?' : 'Ready to hit your stride?'}
            </h2>
            <p style={{ fontSize: '16px', color: '#64748B', maxWidth: '580px', margin: '0 auto' }}>
              {isVi
                ? 'Bộ công cụ công nghệ thông minh giúp studio của bạn vận hành trơn tru và bứt phá doanh số.'
                : 'Smart boutique management tools that help your new studio run seamlessly and maximize revenue.'}
            </p>
          </div>

          <div
            className="bento-opening-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '24px',
            }}
          >
            {/* Card 1: Class booking and waitlists */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 4px 20px -4px rgba(0,0,0,0.05)',
              }}
            >
              {/* Graphic Mockup Box */}
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: '16px',
                  border: '1px solid #E2E8F0',
                  padding: '20px',
                  marginBottom: '24px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                    Reformer Allegro 2 • 09:00 - 10:00
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      backgroundColor: '#ECFDF5',
                      color: '#059669',
                      padding: '3px 8px',
                      borderRadius: '9999px',
                    }}
                  >
                    {isVi ? '10/10 Đầy chỗ' : '10/10 Full'}
                  </span>
                </div>
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '10px',
                    padding: '12px 14px',
                    border: '1px dashed #0D9488',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ fontSize: '12.5px', color: '#475569' }}>
                    {isVi ? (
                      <>Hàng chờ thông minh: <strong>2 học viên đang đợi</strong></>
                    ) : (
                      <>Smart waitlist: <strong>2 clients waiting</strong></>
                    )}
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#0D9488' }}>
                    {isVi ? 'Tự động đôn chỗ' : 'Auto-promotion'}
                  </span>
                </div>
              </div>

              <div>
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                  {isVi ? 'Xếp lịch học & Hàng chờ thông minh' : 'Class booking & waitlists'}
                </h3>
                <p style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.55, margin: 0 }}>
                  {isVi
                    ? 'Xếp lịch thông minh và tự động lấp đầy lớp học ngay khi có hội viên hủy sát giờ, tối đa hóa công suất máy tập.'
                    : 'Intelligent scheduling that automatically fills last-minute cancellations from waitlists, maximizing mat and reformer occupancy.'}
                </p>
              </div>
            </div>

            {/* Card 2: Lead capture */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 4px 20px -4px rgba(0,0,0,0.05)',
              }}
            >
              {/* Graphic Mockup Box */}
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: '16px',
                  border: '1px solid #E2E8F0',
                  padding: '20px',
                  marginBottom: '24px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                  <div style={{ width: '32px', height: '32px', borderRadius: '9999px', backgroundColor: '#E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <UserPlus size={16} color="#0D9488" weight="bold" />
                  </div>
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                      {isVi ? 'Minh Anh • Đăng ký tập thử' : 'Minh Anh • Trial Session'}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748B' }}>
                      {isVi ? 'Nguồn: Instagram Ads • 2 phút trước' : 'Source: Instagram Ads • 2m ago'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <span style={{ fontSize: '11px', backgroundColor: '#E0F2FE', color: '#0369A1', padding: '3px 8px', borderRadius: '6px', fontWeight: 600 }}>
                    {isVi ? 'Zalo ZNS đã gửi' : 'Welcome SMS sent'}
                  </span>
                  <span style={{ fontSize: '11px', backgroundColor: '#F0FDFA', color: '#0F766E', padding: '3px 8px', borderRadius: '6px', fontWeight: 600 }}>
                    {isVi ? 'Phân bổ HLV Tú' : 'Assigned to Coach Tu'}
                  </span>
                </div>
              </div>

              <div>
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                  {isVi ? 'Thu hút học viên tiềm năng & CRM' : 'Lead capture & CRM'}
                </h3>
                <p style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.55, margin: 0 }}>
                  {isVi
                    ? 'Thu thập học viên tiềm năng từ mạng xã hội, tự động kích hoạt kịch bản chăm sóc và chốt thẻ tập thử với tỷ lệ chuyển đổi cao.'
                    : 'Capture leads from social media ads and landing pages, automatically nurture them, and convert trial clients into long-term members.'}
                </p>
              </div>
            </div>

            {/* Card 3: Automations */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 4px 20px -4px rgba(0,0,0,0.05)',
              }}
            >
              {/* Graphic Flowchart */}
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: '16px',
                  border: '1px solid #E2E8F0',
                  padding: '20px',
                  marginBottom: '24px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '8px 12px', fontSize: '11.5px', fontWeight: 700, color: '#0F172A' }}>
                  {isVi ? 'Lớp hoàn tất' : 'Class done'}
                </div>
                <ArrowRight size={14} color="#94A3B8" />
                <div style={{ backgroundColor: '#F1F5F9', borderRadius: '8px', padding: '8px 12px', fontSize: '11.5px', color: '#64748B' }}>
                  {isVi ? 'Đợi 2h' : 'Wait 2h'}
                </div>
                <ArrowRight size={14} color="#94A3B8" />
                <div style={{ backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: '8px', padding: '8px 12px', fontSize: '11.5px', fontWeight: 700, color: '#059669' }}>
                  {isVi ? 'Gửi ưu đãi thẻ' : 'Send package promo'}
                </div>
              </div>

              <div>
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                  {isVi ? 'Kịch bản tự động hóa' : 'Automations'}
                </h3>
                <p style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.55, margin: 0 }}>
                  {isVi
                    ? 'Kịch bản tự động hóa nhắc lịch tập, chúc mừng sinh nhật và kích hoạt tái ký thẻ qua Zalo ZNS và Email hoàn toàn tự động.'
                    : 'Automated workflows for booking reminders, birthday greetings, and membership renewals via messaging and email.'}
                </p>
              </div>
            </div>

            {/* Card 4: Your branded mobile app */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 4px 20px -4px rgba(0,0,0,0.05)',
              }}
            >
              {/* Phone Graphic Box */}
              <div
                style={{
                  backgroundColor: '#072018',
                  borderRadius: '16px',
                  padding: '18px 20px',
                  marginBottom: '24px',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <DeviceMobile size={28} color="#2DD4BF" weight="bold" />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 800 }}>{isVi ? 'ỨNG DỤNG RIÊNG' : 'STUDIO APP'}</div>
                    <div style={{ fontSize: '11px', color: 'rgba(255, 255, 255, 0.7)' }}>iOS &amp; Android</div>
                  </div>
                </div>
                <span style={{ fontSize: '11px', backgroundColor: '#2DD4BF', color: '#072018', fontWeight: 800, padding: '4px 10px', borderRadius: '9999px' }}>
                  White-label
                </span>
              </div>

              <div>
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                  {isVi ? 'Ứng dụng di động thương hiệu riêng' : 'Your branded mobile app'}
                </h3>
                <p style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.55, margin: 0 }}>
                  {isVi
                    ? 'Ứng dụng riêng mang tên thương hiệu, giúp học viên tra cứu lịch, đặt chỗ 1 chạm và theo dõi hạn thẻ trong 3 giây.'
                    : 'Your own custom-branded mobile app on the App Store and Google Play for seamless one-tap bookings and credit tracking.'}
                </p>
              </div>
            </div>

            {/* Card 5 (Full Width): Onboarding & launch support */}
            <div
              style={{
                gridColumn: '1 / -1',
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '36px 40px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '32px',
                boxShadow: '0 4px 20px -4px rgba(0,0,0,0.05)',
              }}
            >
              <div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#0D9488', textTransform: 'uppercase', marginBottom: '8px' }}>
                  <UsersThree size={16} weight="bold" />
                  <span>{isVi ? 'Đồng hành 1-1 từ ngày đầu' : 'Dedicated 1-on-1 onboarding'}</span>
                </div>
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                  {isVi ? 'Hỗ trợ thiết lập & Ra mắt studio' : 'Onboarding & launch support'}
                </h3>
                <p style={{ fontSize: '14.5px', color: '#64748B', lineHeight: 1.55, margin: 0, maxWidth: '640px' }}>
                  {isVi
                    ? 'Đội ngũ chuyên viên STUVIN trực tiếp hỗ trợ cấu hình bảng giá, import dữ liệu và trực hotline kỹ thuật trong tuần lễ khai trương để đảm bảo không một sự cố nào xảy ra.'
                    : 'Our onboarding specialists guide you through package configuration, timetable setup, data imports, and dedicated opening week support.'}
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                {['/images/4-reformer-coach.jpg', '/images/8-stretch-connect.jpg', '/images/3-pilates-woman.jpg'].map((src, i) => (
                  <div
                    key={i}
                    style={{
                      width: '46px',
                      height: '46px',
                      borderRadius: '9999px',
                      overflow: 'hidden',
                      border: '2px solid #FFFFFF',
                      boxShadow: '0 4px 10px rgba(0,0,0,0.1)',
                    }}
                  >
                    <img src={src} alt="Support Team" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 5. DARK SECTION: "STUVIN IS GOOD FOR BUSINESS" */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            backgroundColor: '#071F18',
            color: '#FFFFFF',
            padding: '90px 24px 80px 24px',
          }}
        >
          <div
            style={{
              maxWidth: '1200px',
              margin: '0 auto',
            }}
          >
            {/* Top Grid: Title vs 5 Metrics */}
            <div
              className="dark-metrics-grid"
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1.2fr',
                gap: '60px',
                alignItems: 'center',
                marginBottom: '70px',
              }}
            >
              {/* Left Column */}
              <div>
                <h2
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: 'clamp(36px, 4.5vw, 56px)',
                    fontWeight: 800,
                    letterSpacing: '-0.025em',
                    lineHeight: 1.15,
                    margin: '0 0 24px 0',
                  }}
                >
                  {isVi ? 'STUVIN mang lại hiệu quả kinh doanh vượt trội' : 'STUVIN is good for business'}
                </h2>
                <p
                  style={{
                    fontSize: '16px',
                    color: 'rgba(255, 255, 255, 0.75)',
                    lineHeight: 1.6,
                    margin: '0 0 32px 0',
                    maxWidth: '460px',
                  }}
                >
                  {isVi
                    ? 'Hiệu quả kinh doanh vượt trội được chứng minh qua số liệu thực tế từ hơn 500+ studio thể thao và nghệ thuật đang vận hành trên nền tảng STUVIN.'
                    : 'Proven business impact across 500+ boutique fitness, wellness, and movement studios powered by the STUVIN operating platform.'}
                </p>

                <button
                  onClick={() => setDemoModalOpen(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    backgroundColor: '#2DD4BF',
                    color: '#072018',
                    border: 'none',
                    padding: '12px 26px',
                    borderRadius: '9999px',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <span>{isVi ? 'Tìm hiểu thêm' : 'Learn more'}</span>
                  <ArrowRight size={15} weight="bold" />
                </button>
              </div>

              {/* Right Column: 5 Metrics */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                {[
                  {
                    val: '125h',
                    icon: Clock,
                    labelVi: 'Thời gian quản trị thủ công được tiết kiệm mỗi năm cho mỗi studio',
                    labelEn: 'Hours of manual admin work saved per year per studio',
                  },
                  {
                    val: '98%',
                    icon: CheckCircle,
                    labelVi: 'Tỷ lệ lấp đầy thảm tập và máy tập trong khung giờ cao điểm',
                    labelEn: 'Average reformer and mat occupancy during peak hours',
                  },
                  {
                    val: '79.54%',
                    icon: TrendUp,
                    labelVi: 'Tỷ lệ học viên quay lại tái ký thẻ tập (Member retention rate)',
                    labelEn: 'Average member renewal and retention rate',
                  },
                  {
                    val: '500+',
                    icon: Storefront,
                    labelVi: 'Boutique Studio thể thao & nghệ thuật đang tin dùng STUVIN',
                    labelEn: 'Boutique studios trusting STUVIN across the region',
                  },
                  {
                    val: '+38%',
                    icon: Sparkle,
                    labelVi: 'Tăng trưởng doanh thu trung bình sau 6 tháng chuyển sang STUVIN',
                    labelEn: 'Average revenue increase after 6 months on STUVIN',
                  },
                ].map((m, idx) => {
                  const Icon = m.icon
                  return (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '20px',
                        paddingBottom: '20px',
                        borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
                      }}
                    >
                      <div
                        style={{
                          fontFamily: 'var(--font-manrope)',
                          fontSize: '32px',
                          fontWeight: 800,
                          color: '#2DD4BF',
                          minWidth: '130px',
                        }}
                      >
                        {m.val}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <Icon size={20} color="#2DD4BF" weight="bold" />
                        <span style={{ fontSize: '14px', color: 'rgba(255, 255, 255, 0.85)', lineHeight: 1.45 }}>
                          {isVi ? m.labelVi : m.labelEn}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Bottom Testimonial Banner */}
            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(45, 212, 191, 0.25)',
                borderRadius: '24px',
                padding: '40px 48px',
                textAlign: 'center',
              }}
            >
              <blockquote
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(20px, 2.6vw, 26px)',
                  fontWeight: 700,
                  color: '#FFFFFF',
                  lineHeight: 1.4,
                  margin: '0 auto 16px auto',
                  maxWidth: '820px',
                }}
              >
                {isVi
                  ? '“Chúng tôi cần một giải pháp tất-cả-trong-một đơn giản để tập trung mọi thứ: lịch dạy, đặt chỗ, thanh toán tự động và chăm sóc học viên... STUVIN đáp ứng hoàn hảo mọi kỳ vọng.”'
                  : '“We needed a simple, all-in-one tool to centralize everything: scheduling, bookings, payments, customer relationships... STUVIN checked all the boxes.”'}
              </blockquote>
              <div style={{ fontSize: '14px', color: '#2DD4BF', fontWeight: 600 }}>
                {isVi ? 'Elena Vương • Giám đốc Điều hành, Paper Dress Yoga' : 'Elena Vuong • Managing Director, Paper Dress Yoga'}
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 6. "EVERYTHING YOUR STUDIO NEEDS" (10-FEATURE GRID) */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            padding: '90px 24px',
            maxWidth: '1200px',
            margin: '0 auto',
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '20px',
              marginBottom: '48px',
            }}
          >
            <div>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(32px, 4vw, 44px)',
                  fontWeight: 800,
                  letterSpacing: '-0.02em',
                  color: '#0F172A',
                  margin: 0,
                }}
              >
                {isVi ? 'Mọi công cụ studio của bạn cần' : 'Everything your studio needs'}
              </h2>
            </div>

            <div style={{ display: 'flex', gap: '12px' }}>
              <Link
                href="/pricing"
                style={{
                  padding: '9px 18px',
                  borderRadius: '9999px',
                  backgroundColor: '#ECFDF5',
                  color: '#0D9488',
                  fontSize: '13px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                {isVi ? 'Xem bảng giá' : 'Plan offers'}
              </Link>
              <Link
                href="/features"
                style={{
                  padding: '9px 18px',
                  borderRadius: '9999px',
                  backgroundColor: '#0D9488',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                {isVi ? 'Xem tất cả tính năng' : 'View all features'}
              </Link>
            </div>
          </div>

          {/* 10-Feature Grid */}
          <div
            className="core-features-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(5, 1fr)',
              gap: '20px',
            }}
          >
            {CORE_FEATURES.map((feat, idx) => {
              const Icon = feat.icon
              return (
                <div
                  key={idx}
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '20px',
                    border: '1px solid #E2E8F0',
                    padding: '24px 20px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: '160px',
                    transition: 'all 200ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-4px)'
                    e.currentTarget.style.boxShadow = '0 12px 24px -6px rgba(0,0,0,0.08)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)'
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                >
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '10px',
                      backgroundColor: '#ECFDF5',
                      color: '#0D9488',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '16px',
                    }}
                  >
                    <Icon size={18} weight="bold" />
                  </div>
                  <div>
                    <h3
                      style={{
                        fontFamily: 'var(--font-manrope)',
                        fontSize: '15px',
                        fontWeight: 700,
                        color: '#0F172A',
                        margin: '0 0 6px 0',
                      }}
                    >
                      {isVi ? feat.nameVi : feat.nameEn}
                    </h3>
                    <p style={{ fontSize: '12.5px', color: '#64748B', lineHeight: 1.45, margin: 0 }}>
                      {isVi ? feat.descVi : feat.descEn}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 7. "ACTIONABLE GUIDES AND TOOLS" (3 BLOG CARDS) */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            padding: '20px 24px 100px 24px',
            maxWidth: '1200px',
            margin: '0 auto',
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '36px',
            }}
          >
            <div>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(28px, 3.5vw, 38px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  margin: 0,
                }}
              >
                {isVi ? 'Cẩm nang & Tài liệu thực chiến' : 'Actionable guides and tools'}
              </h2>
            </div>
            <Link
              href="/blog"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '9px 20px',
                borderRadius: '9999px',
                backgroundColor: '#0D9488',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 700,
                textDecoration: 'none',
              }}
            >
              <span>{isVi ? 'Xem tất cả cẩm nang' : 'View all guides'}</span>
              <ArrowRight size={14} weight="bold" />
            </Link>
          </div>

          {/* 3 Guide Cards */}
          <div
            className="guides-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: '24px',
            }}
          >
            {ACTIONABLE_GUIDES.map((item, idx) => (
              <Link
                key={idx}
                href={item.href}
                style={{
                  textDecoration: 'none',
                  backgroundColor: '#FFFFFF',
                  borderRadius: '20px',
                  overflow: 'hidden',
                  border: '1px solid #E2E8F0',
                  display: 'flex',
                  flexDirection: 'column',
                  transition: 'all 200ms ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'translateY(-4px)'
                  e.currentTarget.style.boxShadow = '0 16px 32px -8px rgba(0,0,0,0.1)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)'
                  e.currentTarget.style.boxShadow = 'none'
                }}
              >
                <div style={{ position: 'relative', height: '210px', overflow: 'hidden' }}>
                  <img
                    src={item.image}
                    alt={isVi ? item.titleVi : item.titleEn}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: '14px',
                      left: '14px',
                      backgroundColor: 'rgba(15, 23, 42, 0.75)',
                      color: '#FFFFFF',
                      fontSize: '10.5px',
                      fontWeight: 800,
                      padding: '3px 10px',
                      borderRadius: '6px',
                      letterSpacing: '0.06em',
                    }}
                  >
                    {isVi ? item.badgeVi : item.badgeEn}
                  </div>
                </div>

                <div style={{ padding: '24px', flexGrow: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: '12px', color: '#94A3B8', marginBottom: '8px' }}>
                      {isVi ? item.readTimeVi : item.readTimeEn}
                    </div>
                    <h3
                      style={{
                        fontFamily: 'var(--font-manrope)',
                        fontSize: '17px',
                        fontWeight: 700,
                        color: '#0F172A',
                        lineHeight: 1.45,
                        margin: '0 0 16px 0',
                      }}
                    >
                      {isVi ? item.titleVi : item.titleEn}
                    </h3>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '13px',
                      fontWeight: 700,
                      color: '#0D9488',
                    }}
                  >
                    <span>{isVi ? 'Đọc cẩm nang' : 'Read guide'}</span>
                    <ArrowRight size={14} weight="bold" />
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>

      {/* ========================================================================= */}
      {/* 8. PRE-FOOTER CTA (STICKY REVEAL CURTAIN - HOMEPAGE IMAGE STANDARD) */}
      {/* ========================================================================= */}
      <div
        id="wrap-footer-reveal"
        style={{
          position: 'sticky',
          bottom: 0,
          zIndex: 1,
        }}
      >
        <PublicPreFooterCTA
          bgImage="/images/indoor-cycling-curtain-bg.jpg"
          altText="Get started with free access for new studios"
          eyebrow={isVi ? 'BẮT ĐẦU VẬN HÀNH CHUYÊN NGHIỆP' : 'RUN YOUR STUDIO RIGHT'}
          title={
            isVi
              ? 'Khởi tạo studio và bứt phá vận hành ngay hôm nay'
              : 'Get started with free access for new studios'
          }
          subtitle={
            isVi
              ? 'Đội ngũ chuyên viên STUVIN sẽ hỗ trợ bạn cài đặt hệ thống, import bảng giá và đào tạo nhân sự trực tiếp.'
              : 'Our dedicated specialists will guide you through system setup, pricing configuration, and team onboarding.'
          }
          ctaText={isVi ? 'Đặt lịch tư vấn & Demo' : 'Book a demo'}
          ctaHref="/register?type=demo"
          isHomepage={true}
        />
      </div>

      {/* ========================================================================= */}
      {/* 9. ATTACHED PUBLIC FOOTER */}
      {/* ========================================================================= */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>

      {/* ========================================================================= */}
      {/* INTERACTIVE DEMO MODAL */}
      {/* ========================================================================= */}
      {demoModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 999,
            backgroundColor: 'rgba(15, 23, 42, 0.8)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
          }}
          onClick={() => setDemoModalOpen(false)}
        >
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '24px',
              maxWidth: '520px',
              width: '100%',
              padding: '36px',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.5)',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setDemoModalOpen(false)}
              style={{
                position: 'absolute',
                top: '20px',
                right: '20px',
                width: '32px',
                height: '32px',
                borderRadius: '9999px',
                backgroundColor: '#F1F5F9',
                color: '#475569',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={16} weight="bold" />
            </button>

            {demoSubmitted ? (
              <div style={{ textAlign: 'center', padding: '30px 10px' }}>
                <CheckCircle size={56} weight="fill" color="#0D9488" style={{ margin: '0 auto 16px' }} />
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                  {isVi ? 'Đăng Ký Thành Công!' : 'Request Submitted Successfully!'}
                </h3>
                <p style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.6 }}>
                  {isVi
                    ? 'Chuyên viên giải pháp STUVIN sẽ liên hệ với bạn qua Zalo/Điện thoại trong vòng 15 phút để tư vấn mô hình phù hợp nhất cho studio mới của bạn.'
                    : 'A STUVIN specialist will reach out to you within 15 minutes to tailor the best operational setup for your new studio.'}
                </p>
              </div>
            ) : (
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#0D9488', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '6px' }}>
                  {isVi ? 'Đồng hành khởi tạo Studio' : 'Dedicated Studio Launch'}
                </div>
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '24px', fontWeight: 800, color: '#0F172A', margin: '0 0 8px 0' }}>
                  {isVi ? 'Đặt Lịch Tư Vấn 1-1 Miễn Phí' : 'Book a 1-on-1 Free Consultation'}
                </h3>
                <p style={{ fontSize: '13.5px', color: '#64748B', margin: '0 0 24px 0', lineHeight: 1.5 }}>
                  {isVi
                    ? 'Nhận trọn bộ cẩm nang dự toán chi phí, bảng giá mẫu và trải nghiệm 14 ngày nền tảng STUVIN.'
                    : 'Get the complete cost estimation guide, sample pricing models, and a 14-day full STUVIN experience.'}
                </p>

                <form onSubmit={handleDemoSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isVi ? 'Họ và tên của bạn *' : 'Your Full Name *'}
                    </label>
                    <input
                      required
                      type="text"
                      name="fullName"
                      value={demoName}
                      onChange={(e) => setDemoName(e.target.value)}
                      placeholder={isVi ? 'Ví dụ: Hoàng Long' : 'e.g. Alex Nguyen'}
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                        outline: 'none',
                        fontFamily: 'var(--font-inter)',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isVi ? 'Số điện thoại / Zalo *' : 'Phone / WhatsApp / Zalo *'}
                    </label>
                    <input
                      required
                      type="tel"
                      name="phone"
                      value={demoPhone}
                      onChange={(e) => setDemoPhone(e.target.value)}
                      placeholder={isVi ? '0912 345 678' : '+84 912 345 678'}
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                        outline: 'none',
                        fontFamily: 'var(--font-inter)',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isVi ? 'Bộ môn dự kiến mở *' : 'Target Discipline / Concept *'}
                    </label>
                    <input
                      required
                      type="text"
                      name="discipline"
                      value={demoDiscipline}
                      onChange={(e) => setDemoDiscipline(e.target.value)}
                      placeholder={isVi ? 'Ví dụ: Pilates Reformer, Yoga, Dance...' : 'e.g. Reformer Pilates, Yoga, Barre...'}
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                        outline: 'none',
                        fontFamily: 'var(--font-inter)',
                      }}
                    />
                  </div>

                  <button
                    type="submit"
                    style={{
                      marginTop: '8px',
                      padding: '13px',
                      borderRadius: '9999px',
                      backgroundColor: '#2DD4BF',
                      color: '#072018',
                      fontSize: '14px',
                      fontWeight: 800,
                      border: 'none',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      boxShadow: '0 8px 20px -4px rgba(45, 212, 191, 0.45)',
                      fontFamily: 'var(--font-inter)',
                    }}
                  >
                    <span>{isVi ? 'Xác nhận đặt lịch tư vấn' : 'Confirm Consultation Request'}</span>
                    <ArrowRight size={16} weight="bold" />
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* RESPONSIVE STYLES */}
      {/* ========================================================================= */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media (max-width: 1024px) {
              .passion-platform-header,
              .passion-platform-media,
              .dark-metrics-grid {
                grid-template-columns: 1fr !important;
                gap: 32px !important;
              }
              .core-features-grid {
                grid-template-columns: repeat(3, 1fr) !important;
              }
            }
            @media (max-width: 768px) {
              .bento-opening-grid {
                grid-template-columns: 1fr !important;
              }
              .core-features-grid {
                grid-template-columns: repeat(2, 1fr) !important;
              }
              .guides-grid {
                grid-template-columns: 1fr !important;
              }
            }
          `,
        }}
      />
    </div>
  )
}
