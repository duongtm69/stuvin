import React from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cookies } from 'next/headers'
import {
  CalendarCheck,
  Sparkle,
  ArrowRight,
  Lightning,
} from '@phosphor-icons/react/dist/ssr'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { FEATURE_MODULES } from '@/lib/marketing-data'
import { FaqAccordion } from '@/components/marketing/faq-accordion'

export function generateStaticParams() {
  return Object.keys(FEATURE_MODULES).map((slug) => ({ slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const rawFeature = FEATURE_MODULES[slug]
  if (!rawFeature) {
    return {
      title: isVi ? 'Tính Năng Nền Tảng | STUVIN Platform' : 'Platform Features | STUVIN Platform',
      description: isVi ? 'Hệ thống tính năng quản lý studio toàn diện của STUVIN.' : 'Comprehensive studio management feature suite by STUVIN.',
    }
  }

  const feature = isVi ? (rawFeature.vi || rawFeature) : (rawFeature.en || rawFeature)
  return {
    title: `${feature.title} - ${feature.subtitle} | STUVIN`,
    description: feature.description,
  }
}

export default async function FeatureDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const rawFeature = FEATURE_MODULES[slug]

  if (!rawFeature) {
    notFound()
  }

  const feature = isVi ? (rawFeature.vi || rawFeature) : (rawFeature.en || rawFeature)
  const allFeatures = Object.values(FEATURE_MODULES).map((f) => ({
    slug: f.slug,
    title: isVi ? (f.vi?.title || f.title) : (f.en?.title || f.title),
  }))

  // Partner studio logos for social proof bar
  const partnerLogos = [
    'PAPER DRESS YOGA',
    'BONDI',
    'form & flow',
    'onyx',
    'MAD MOVEMENT',
    'east of eden',
    '1|SCULPT',
    'pi STUDIO',
  ]

  return (
    <div style={{ backgroundColor: '#0F172A', minHeight: '100vh', color: '#0F172A' }}>
      <PublicNavbar />

      {/* ========================================================================= */}
      {/* UPPER CURTAIN SHEET (Lifts off to reveal sticky pre-footer CTA below) */}
      {/* ========================================================================= */}
      <div
        id="curtain-upper"
        style={{
          position: 'relative',
          zIndex: 10,
          backgroundColor: '#FFFFFF',
          borderBottomLeftRadius: '44px',
          borderBottomRightRadius: '44px',
          boxShadow: '0 32px 64px -16px rgba(0, 0, 0, 0.45)',
        }}
      >
        {/* ========================================================================= */}
        {/* 1. HERO SECTION (Clean Light Split Layout with Visual Card) */}
        {/* ========================================================================= */}
        <section
          style={{
            backgroundColor: '#FFFFFF',
            paddingTop: '144px',
            paddingBottom: '64px',
            paddingLeft: '24px',
            paddingRight: '24px',
          }}
        >
          <div
            style={{
              maxWidth: '1280px',
              margin: '0 auto',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '48px',
              alignItems: 'center',
            }}
            className="feature-hero-grid"
          >
            {/* Left Column: Text & CTAs */}
            <div>
              {/* Category / Feature Badge */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '6px 14px',
                  borderRadius: '9999px',
                  backgroundColor: '#F0FDFA',
                  border: '1px solid #CCFBF1',
                  color: '#0D9488',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                  marginBottom: '20px',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <Sparkle size={14} weight="fill" />
                <span>{feature.heroBadge || feature.category}</span>
              </div>

              {/* Main Headline */}
              <h1
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(38px, 4.8vw, 58px)',
                  fontWeight: 800,
                  lineHeight: 1.15,
                  letterSpacing: '-0.03em',
                  color: '#0F172A',
                  marginBottom: '18px',
                }}
              >
                {feature.slug === 'class-scheduling-booking'
                  ? (isVi ? 'Dễ dàng trong từng thao tác' : 'Effortless in Every Step')
                  : feature.title}
              </h1>

              {/* Tagline / Subtitle */}
              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: '17px',
                  lineHeight: 1.65,
                  color: '#475569',
                  marginBottom: '36px',
                  maxWidth: '560px',
                }}
              >
                {feature.description}
              </p>

              {/* Action Buttons */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'center' }}>
                <Link
                  href="/register"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    backgroundColor: '#2DD4BF',
                    color: '#0F172A',
                    padding: '14px 28px',
                    borderRadius: '9999px',
                    fontWeight: 700,
                    fontSize: '15px',
                    textDecoration: 'none',
                    boxShadow: '0 8px 24px rgba(45, 212, 191, 0.35)',
                    fontFamily: 'var(--font-inter)',
                    transition: 'all 150ms ease',
                  }}
                >
                  <span>{isVi ? 'Tạo Studio Miễn Phí' : 'Start Free Studio'}</span>
                  <ArrowRight size={16} weight="bold" />
                </Link>

                <Link
                  href="/pricing"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #CBD5E1',
                    color: '#0F172A',
                    padding: '14px 24px',
                    borderRadius: '9999px',
                    fontWeight: 600,
                    fontSize: '15px',
                    textDecoration: 'none',
                    fontFamily: 'var(--font-inter)',
                    transition: 'all 150ms ease',
                  }}
                >
                  <span>{isVi ? 'Đặt lịch demo 1:1' : 'Book a 1:1 Demo'}</span>
                </Link>
              </div>
            </div>

            {/* Right Column: Hero Visual Card with Floating Status Badges */}
            <div
              style={{
                position: 'relative',
                borderRadius: '32px',
                overflow: 'hidden',
                boxShadow: '0 24px 50px -12px rgba(15, 23, 42, 0.12)',
                border: '1px solid #E2E8F0',
                height: '460px',
                backgroundColor: '#F8FAFC',
              }}
              className="feature-hero-card"
            >
              {/* Real Studio Photo */}
              <img
                src={
                  feature.images?.hero ||
                  (feature.slug === 'class-scheduling-booking'
                    ? '/images/class-scheduling-booking-1.jpg'
                    : '/images/2-laptop-phone.jpg')
                }
                alt="STUVIN Feature Management in Studio"
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  objectPosition: '50% 25%',
                }}
              />

              {/* Subtle Gradient Shade for Overlays */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background:
                    'linear-gradient(180deg, rgba(15, 23, 42, 0.05) 0%, rgba(15, 23, 42, 0.45) 100%)',
                  pointerEvents: 'none',
                }}
              />

              {/* Floating Live Activity Pills (as in reference image) */}
              <div
                style={{
                  position: 'absolute',
                  bottom: '20px',
                  left: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '8px',
                  zIndex: 2,
                  maxWidth: '330px',
                  width: 'calc(100% - 40px)',
                }}
              >
                {/* Pill 1 */}
                <div
                  style={{
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    backdropFilter: 'blur(10px)',
                    padding: '8px 12px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255, 255, 255, 0.9)',
                    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div
                      style={{
                        width: '30px',
                        height: '30px',
                        flexShrink: 0,
                        borderRadius: '9999px',
                        backgroundColor: '#0F172A',
                        color: '#2DD4BF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontFamily: 'var(--font-manrope)',
                        fontWeight: 700,
                        fontSize: '11px',
                      }}
                    >
                      SM
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontFamily: 'var(--font-manrope)', fontWeight: 700, fontSize: '12px', color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Sam • 10:00 Reformer Flow
                      </div>
                      <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {isVi ? 'Gói Unlimited 6 Tháng' : '6-Month Unlimited Pass'}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '3px 8px',
                      borderRadius: '9999px',
                      backgroundColor: '#F0FDFA',
                      color: '#0D9488',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      fontFamily: 'var(--font-inter)',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    {isVi ? 'Đã xác nhận' : 'Confirmed'}
                  </span>
                </div>

                {/* Pill 2 */}
                <div
                  style={{
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    backdropFilter: 'blur(10px)',
                    padding: '8px 12px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255, 255, 255, 0.9)',
                    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div
                      style={{
                        width: '30px',
                        height: '30px',
                        flexShrink: 0,
                        borderRadius: '9999px',
                        backgroundColor: '#0D9488',
                        color: '#FFFFFF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontFamily: 'var(--font-manrope)',
                        fontWeight: 700,
                        fontSize: '11px',
                      }}
                    >
                      SH
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontFamily: 'var(--font-manrope)', fontWeight: 700, fontSize: '12px', color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Sarah • 11:00 Mat Yoga
                      </div>
                      <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {isVi ? 'Check-in Kiosk 1-chạm' : '1-Tap Kiosk Check-in'}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '3px 8px',
                      borderRadius: '9999px',
                      backgroundColor: '#DCFCE7',
                      color: '#166534',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      fontFamily: 'var(--font-inter)',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    {isVi ? 'Đã Check-in' : 'Checked In'}
                  </span>
                </div>

                {/* Pill 3 */}
                <div
                  style={{
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    backdropFilter: 'blur(10px)',
                    padding: '8px 12px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255, 255, 255, 0.9)',
                    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div
                      style={{
                        width: '30px',
                        height: '30px',
                        flexShrink: 0,
                        borderRadius: '9999px',
                        backgroundColor: '#312E81',
                        color: '#818CF8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontFamily: 'var(--font-manrope)',
                        fontWeight: 700,
                        fontSize: '11px',
                      }}
                    >
                      AL
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontFamily: 'var(--font-manrope)', fontWeight: 700, fontSize: '12px', color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Alex • 12:00 Private 1:1
                      </div>
                      <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {isVi ? 'HLV Tuấn Minh' : 'Coach Tuan Minh'}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '3px 8px',
                      borderRadius: '9999px',
                      backgroundColor: '#E0F2FE',
                      color: '#0369A1',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      fontFamily: 'var(--font-inter)',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    {isVi ? 'Waitlist ➔ Vào lớp' : 'Waitlist ➔ Enrolled'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* 2. SOCIAL PROOF / PARTNER BRAND LOGOS BAR */}
        {/* ========================================================================= */}
        <div
          style={{
            maxWidth: '1280px',
            margin: '0 auto',
            padding: '28px 24px 64px',
            borderBottom: '1px solid #F1F5F9',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              fontSize: '13px',
              fontFamily: 'var(--font-inter)',
              fontWeight: 600,
              color: '#94A3B8',
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              marginBottom: '24px',
            }}
          >
            {isVi
              ? 'Được tin chọn bởi hơn 500+ studio thể thao & nghệ thuật trên toàn quốc'
              : 'Trusted by over 500+ fitness & movement studios nationwide'}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexWrap: 'wrap',
              gap: '32px 48px',
            }}
          >
            {partnerLogos.map((logo, idx) => (
              <span
                key={idx}
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '14.5px',
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  color: '#94A3B8',
                  opacity: 0.85,
                  userSelect: 'none',
                }}
              >
                {logo}
              </span>
            ))}
          </div>
        </div>

        {/* ========================================================================= */}
        {/* 3. BENTO GRID: IT ALL HAPPENS HERE */}
        {/* ========================================================================= */}
        <section style={{ padding: '88px 24px 96px', maxWidth: '1280px', margin: '0 auto' }}>
          {/* Section Header */}
          <div style={{ textAlign: 'center', maxWidth: '720px', margin: '0 auto 56px' }}>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(30px, 4vw, 44px)',
                fontWeight: 800,
                color: '#0F172A',
                letterSpacing: '-0.025em',
                marginBottom: '12px',
                lineHeight: 1.2,
              }}
            >
              {isVi ? 'Tất cả diễn ra tại một nơi' : 'It all happens in one place'}
            </h2>
            <p
              style={{
                fontFamily: 'var(--font-inter)',
                fontSize: '16.5px',
                color: '#64748B',
                lineHeight: 1.6,
                margin: 0,
              }}
            >
              {isVi
                ? 'Đơn giản hóa từng tác vụ vận hành, tự động lấp đầy ca học và tối ưu trải nghiệm của học viên'
                : 'Streamline every operational task, automatically fill sessions, and elevate the student experience'}
            </p>
          </div>

          {/* 6-Card Bento Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(12, 1fr)',
              gap: '24px',
            }}
          >
            {/* ------------------------------------------------------------- */}
            {/* Card 1: Schedule classes your way (span 7) */}
            {/* ------------------------------------------------------------- */}
            <div
              className="bento-col-7"
              style={{
                gridColumn: 'span 7',
                backgroundColor: '#F8FAFC',
                borderRadius: '28px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '10px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Xếp lịch lớp học theo cách của bạn' : 'Schedule classes your way'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.6, marginBottom: '24px' }}>
                  {isVi
                    ? 'Xếp lịch tuần linh hoạt theo phòng tập, bộ môn và cấp độ. Dễ dàng sao chép lịch hoặc khóa ca dạy chỉ với 1 cú chạm.'
                    : 'Flexible weekly scheduling by room, modality, and level. Duplicate schedules or lock sessions with a single tap.'}
                </p>
              </div>

              {/* Interactive Schedule Calendar UI Preview */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '18px',
                  border: '1px solid #E2E8F0',
                  padding: '20px',
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.03)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', borderBottom: '1px solid #F1F5F9', paddingBottom: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <CalendarCheck size={18} color="#0D9488" weight="bold" />
                    <span style={{ fontFamily: 'var(--font-manrope)', fontWeight: 700, fontSize: '13.5px', color: '#0F172A' }}>
                      {isVi ? 'Thời khóa biểu hôm nay (Thứ Tư)' : "Today's Schedule (Wednesday)"}
                    </span>
                  </div>
                  <span style={{ fontSize: '12px', color: '#0D9488', fontWeight: 700, fontFamily: 'var(--font-inter)' }}>
                    {isVi ? '+ Thêm ca học' : '+ Add Class'}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {/* Slot 1 */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#F0FDFA', borderRadius: '12px', border: '1px solid #CCFBF1' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '13px', color: '#0F172A' }}>09:00 - 10:00 • Pilates Reformer Core</div>
                      <div style={{ fontSize: '11.5px', color: '#0D9488' }}>
                        {isVi ? 'HLV Hoàng Oanh • Phòng Studio 1' : 'Coach Hoang Oanh • Studio Room 1'}
                      </div>
                    </div>
                    <span style={{ padding: '3px 8px', borderRadius: '6px', backgroundColor: '#2DD4BF', color: '#0F172A', fontSize: '11px', fontWeight: 800 }}>
                      {isVi ? '10/10 Kín lớp' : '10/10 Full'}
                    </span>
                  </div>

                  {/* Slot 2 */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#F8FAFC', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '13px', color: '#0F172A' }}>10:30 - 11:30 • Hatha Yoga Flow</div>
                      <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                        {isVi ? 'HLV Thu Thảo • Thảm chính' : 'Coach Thu Thao • Main Floor'}
                      </div>
                    </div>
                    <span style={{ padding: '3px 8px', borderRadius: '6px', backgroundColor: '#FEF3C7', color: '#92400E', fontSize: '11px', fontWeight: 700 }}>
                      {isVi ? '8/12 chỗ' : '8/12 Spots'}
                    </span>
                  </div>

                  {/* Slot 3 */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#F8FAFC', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '13px', color: '#0F172A' }}>17:30 - 18:30 • Indoor Cycling Rush</div>
                      <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                        {isVi ? 'HLV Tuấn Minh • Phòng Xe' : 'Coach Tuan Minh • Cycle Room'}
                      </div>
                    </div>
                    <span style={{ padding: '3px 8px', borderRadius: '6px', backgroundColor: '#DCFCE7', color: '#166534', fontSize: '11px', fontWeight: 700 }}>
                      {isVi ? '16/16 • Chờ 3' : '16/16 • Waitlist 3'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* ------------------------------------------------------------- */}
            {/* Card 2: Plan around real demand (span 5) */}
            {/* ------------------------------------------------------------- */}
            <div
              className="bento-col-5"
              style={{
                gridColumn: 'span 5',
                backgroundColor: '#F8FAFC',
                borderRadius: '28px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '10px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Lập kế hoạch theo nhu cầu thực tế' : 'Plan around real demand'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.6, marginBottom: '24px' }}>
                  {isVi
                    ? 'Biểu đồ phân tích công suất phòng tập và tỷ lệ lấp đầy thảm/máy chuẩn xác theo từng ngày trong tuần.'
                    : 'Accurate utilization charts and mat/machine occupancy breakdown for every day of the week.'}
                </p>
              </div>

              {/* Demand & Occupancy Bar Chart Widget */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '18px',
                  border: '1px solid #E2E8F0',
                  padding: '22px',
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.03)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                    {isVi ? 'Tỷ lệ lấp đầy ca học tuần này' : 'Class occupancy this week'}
                  </span>
                  <span style={{ fontSize: '12px', color: '#0D9488', fontWeight: 700 }}>
                    {isVi ? 'TB: 94.2%' : 'Avg: 94.2%'}
                  </span>
                </div>

                {/* Bars */}
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', height: '110px', gap: '8px', paddingBottom: '8px' }}>
                  {[
                    { day: isVi ? 'T2' : 'Mon', h: '82%', peak: false },
                    { day: isVi ? 'T3' : 'Tue', h: '94%', peak: true },
                    { day: isVi ? 'T4' : 'Wed', h: '98%', peak: true },
                    { day: isVi ? 'T5' : 'Thu', h: '76%', peak: false },
                    { day: isVi ? 'T6' : 'Fri', h: '92%', peak: true },
                    { day: isVi ? 'T7' : 'Sat', h: '100%', peak: true },
                    { day: isVi ? 'CN' : 'Sun', h: '88%', peak: false },
                  ].map((bar, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', flex: 1 }}>
                      <div
                        style={{
                          width: '100%',
                          height: bar.h,
                          borderRadius: '6px 6px 2px 2px',
                          backgroundColor: bar.peak ? '#2DD4BF' : '#CBD5E1',
                          transition: 'all 200ms ease',
                        }}
                      />
                      <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>{bar.day}</span>
                    </div>
                  ))}
                </div>

                <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #F1F5F9', fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '999px', backgroundColor: '#2DD4BF' }} />
                  <span>{isVi ? 'Giờ cao điểm: 17:30 - 19:30 (Kín 100%)' : 'Peak hours: 17:30 - 19:30 (100% full)'}</span>
                </div>
              </div>
            </div>

            {/* ------------------------------------------------------------- */}
            {/* Card 3: Fill quieter sessions (span 12 - Wide Split Card) */}
            {/* ------------------------------------------------------------- */}
            <div
              style={{
                gridColumn: 'span 12',
                backgroundColor: '#F8FAFC',
                borderRadius: '28px',
                border: '1px solid #E2E8F0',
                padding: '36px 40px',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '40px',
                alignItems: 'center',
              }}
              className="bento-split-card"
            >
              <div>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    backgroundColor: '#F0FDFA',
                    color: '#0D9488',
                    fontSize: '12px',
                    fontWeight: 700,
                    marginBottom: '12px',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <Lightning size={14} weight="fill" />
                  <span>{isVi ? 'TỐI ƯU CÔNG SUẤT' : 'CAPACITY OPTIMIZATION'}</span>
                </div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '24px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '12px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Lấp đầy các ca học khung giờ thấp điểm' : 'Fill quieter off-peak sessions'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.65, margin: 0 }}>
                  {isVi
                    ? 'Tự động gợi ý học viên đăng ký ca vắng bằng chính sách thẻ buổi linh hoạt. Giữ vững doanh thu ca dạy và tính toán thù lao HLV minh bạch, công bằng.'
                    : 'Automatically nudge students to off-peak slots with flexible credit packs. Protect session revenue and calculate instructor payouts fairly and transparently.'}
                </p>
              </div>

              {/* Instructor Session Payout & Attendance Widget */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '18px',
                  border: '1px solid #E2E8F0',
                  padding: '24px',
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.03)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div
                      style={{
                        width: '40px',
                        height: '40px',
                        borderRadius: '9999px',
                        backgroundColor: '#0F172A',
                        color: '#2DD4BF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontFamily: 'var(--font-manrope)',
                        fontWeight: 800,
                        fontSize: '14px',
                      }}
                    >
                      MA
                    </div>
                    <div>
                      <div style={{ fontFamily: 'var(--font-manrope)', fontWeight: 700, fontSize: '14px', color: '#0F172A' }}>
                        {isVi ? 'HLV Minh Anh (HLV Trưởng)' : 'Coach Minh Anh (Master Coach)'}
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748B' }}>
                        {isVi ? 'Ca sáng 08:30 • Pilates Reformer' : 'Morning 08:30 • Pilates Reformer'}
                      </div>
                    </div>
                  </div>
                  <span style={{ padding: '4px 10px', borderRadius: '8px', backgroundColor: '#F0FDFA', color: '#0D9488', fontWeight: 800, fontSize: '13px' }}>
                    +450.000đ
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', paddingTop: '14px', borderTop: '1px solid #F1F5F9' }}>
                  <div style={{ backgroundColor: '#F8FAFC', padding: '10px 14px', borderRadius: '10px' }}>
                    <div style={{ fontSize: '11px', color: '#64748B' }}>{isVi ? 'Lấp đầy ca dạy' : 'Session fill rate'}</div>
                    <div style={{ fontWeight: 800, fontSize: '15px', color: '#0D9488', fontFamily: 'var(--font-manrope)' }}>88% (+24%)</div>
                  </div>
                  <div style={{ backgroundColor: '#F8FAFC', padding: '10px 14px', borderRadius: '10px' }}>
                    <div style={{ fontSize: '11px', color: '#64748B' }}>{isVi ? 'Điểm danh QR' : 'QR Check-in'}</div>
                    <div style={{ fontWeight: 800, fontSize: '15px', color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                      {isVi ? '14 Học viên' : '14 Attendees'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ------------------------------------------------------------- */}
            {/* Card 4: Find it. Tap it. Booked. (span 6) */}
            {/* ------------------------------------------------------------- */}
            <div
              className="bento-col-6"
              style={{
                gridColumn: 'span 6',
                backgroundColor: '#F8FAFC',
                borderRadius: '28px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '10px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Tìm lớp. Chạm nhẹ. Đặt chỗ xong.' : 'Find it. Tap it. Booked.'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.6, marginBottom: '24px' }}>
                  {isVi
                    ? 'Giao diện đặt lịch tối ưu cho điện thoại: Học viên tra cứu lịch trống, chọn ca và hoàn tất giữ chỗ chỉ trong 3 chạm.'
                    : 'Mobile-first booking interface: Students browse open slots, pick a time, and confirm reservations in 3 quick taps.'}
                </p>
              </div>

              {/* Mobile Mockup Screen Card */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '20px',
                  border: '1px solid #E2E8F0',
                  padding: '20px',
                  maxWidth: '360px',
                  margin: '0 auto',
                  width: '100%',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.04)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A' }}>
                    {isVi ? 'Đặt lịch tập hôm nay' : 'Book your class today'}
                  </span>
                  <span style={{ fontSize: '11px', color: '#0D9488', fontWeight: 700 }}>
                    {isVi ? 'Tháng 9' : 'September'}
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
                  {(isVi ? ['T4 10', 'T5 11', 'T6 12', 'T7 13'] : ['Wed 10', 'Thu 11', 'Fri 12', 'Sat 13']).map((d, i) => (
                    <div
                      key={i}
                      style={{
                        flex: 1,
                        padding: '8px 4px',
                        textAlign: 'center',
                        borderRadius: '8px',
                        fontSize: '11px',
                        fontWeight: 700,
                        backgroundColor: i === 0 ? '#0F172A' : '#F1F5F9',
                        color: i === 0 ? '#2DD4BF' : '#64748B',
                      }}
                    >
                      {d}
                    </div>
                  ))}
                </div>

                <div style={{ padding: '12px', backgroundColor: '#F8FAFC', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                  <div style={{ fontWeight: 700, fontSize: '13px', color: '#0F172A' }}>Pilates Reformer Flow</div>
                  <div style={{ fontSize: '11.5px', color: '#64748B', marginBottom: '10px' }}>
                    {isVi ? '09:00 - 10:00 • Máy số 04' : '09:00 - 10:00 • Machine #04'}
                  </div>
                  <button
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: '#2DD4BF',
                      border: 'none',
                      borderRadius: '8px',
                      fontWeight: 700,
                      fontSize: '12.5px',
                      color: '#0F172A',
                      cursor: 'pointer',
                    }}
                  >
                    {isVi ? 'Xác nhận đặt chỗ ⚡' : 'Confirm Reservation ⚡'}
                  </button>
                </div>
              </div>
            </div>

            {/* ------------------------------------------------------------- */}
            {/* Card 5: Control aggregator spots (span 6) */}
            {/* ------------------------------------------------------------- */}
            <div
              className="bento-col-6"
              style={{
                gridColumn: 'span 6',
                backgroundColor: '#F8FAFC',
                borderRadius: '28px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '10px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Kiểm soát số lượng chỗ & thiết bị' : 'Control spot & machine capacity'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.6, marginBottom: '24px' }}>
                  {isVi
                    ? 'Chỉ định cụ thể số máy Reformer, khóa trước vị trí thảm ưu tiên cho học viên VIP và điều tiết slot đặt chỗ theo thời gian thực.'
                    : 'Assign specific Reformer machines, reserve prime spots for VIP members, and balance capacity in real time.'}
                </p>
              </div>

              {/* Spot Booking Capacity Controller Widget */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '18px',
                  border: '1px solid #E2E8F0',
                  padding: '22px',
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.03)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                    {isVi ? 'Sơ đồ phòng máy Reformer (8 máy)' : 'Reformer room layout (8 machines)'}
                  </span>
                  <span style={{ fontSize: '12px', color: '#166534', fontWeight: 700, backgroundColor: '#DCFCE7', padding: '2px 8px', borderRadius: '4px' }}>
                    {isVi ? '6/8 Đã giữ chỗ' : '6/8 Reserved'}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((num) => (
                    <div
                      key={num}
                      style={{
                        padding: '12px 6px',
                        textAlign: 'center',
                        borderRadius: '10px',
                        border: num <= 6 ? '1px solid #CCFBF1' : '1px dashed #CBD5E1',
                        backgroundColor: num <= 6 ? '#F0FDFA' : '#FFFFFF',
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '13px', color: num <= 6 ? '#0D9488' : '#94A3B8' }}>
                        #{num}
                      </div>
                      <div style={{ fontSize: '10.5px', color: num <= 6 ? '#0D9488' : '#64748B', marginTop: '2px' }}>
                        {num <= 6 ? (isVi ? 'Đã đặt' : 'Booked') : (isVi ? 'Trống' : 'Available')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ------------------------------------------------------------- */}
            {/* Card 6: Never waste a spot (span 12 - Wide Split Card with Photo) */}
            {/* ------------------------------------------------------------- */}
            <div
              style={{
                gridColumn: 'span 12',
                backgroundColor: '#F8FAFC',
                borderRadius: '28px',
                border: '1px solid #E2E8F0',
                overflow: 'hidden',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                alignItems: 'center',
              }}
              className="bento-split-card"
            >
              <div style={{ padding: '40px' }}>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    backgroundColor: '#F0FDFA',
                    color: '#0D9488',
                    fontSize: '12px',
                    fontWeight: 700,
                    marginBottom: '12px',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <Sparkle size={14} weight="fill" />
                  <span>{isVi ? 'HÀNG CHỜ THÔNG MINH' : 'SMART WAITLIST'}</span>
                </div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '26px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '12px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Không bao giờ lãng phí một chỗ trống' : 'Never waste an open spot'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.65, margin: 0 }}>
                  {isVi
                    ? 'Khi có học viên hủy lớp sát giờ, hệ thống lập tức đôn học viên từ hàng chờ vào lớp và gửi thông báo xác nhận tự động. Giúp studio luôn duy trì tỷ lệ kín chỗ 100%.'
                    : 'When someone cancels late, the system instantly bumps students from the waitlist into class with automatic notifications. Keeps your studio at 100% capacity.'}
                </p>
              </div>

              {/* Photo Side with Floating Badge */}
              <div
                style={{
                  position: 'relative',
                  height: '320px',
                  width: '100%',
                }}
              >
                <img
                  src={
                    feature.images?.bento ||
                    (feature.slug === 'class-scheduling-booking'
                      ? '/images/class-scheduling-booking-2.jpg'
                      : '/images/4-reformer-coach.jpg')
                  }
                  alt="Studio Spinning Cycling Class Full Capacity"
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: '20px',
                    right: '20px',
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    backdropFilter: 'blur(8px)',
                    padding: '8px 14px',
                    borderRadius: '9999px',
                    border: '1px solid rgba(255, 255, 255, 0.8)',
                    boxShadow: '0 8px 20px rgba(0, 0, 0, 0.1)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#0D9488',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <Lightning size={14} weight="fill" color="#2DD4BF" />
                  <span>{isVi ? '⚡ Đã tự động lấp đầy +8 chỗ trống' : '⚡ Automatically filled +8 vacant spots'}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* 4. CUSTOMER SUCCESS STORY / TESTIMONIAL (Hear from our customers) */}
        {/* ========================================================================= */}
        <section style={{ padding: '0 24px 88px', maxWidth: '1280px', margin: '0 auto' }}>
          <div
            style={{
              backgroundColor: '#F0FDFA',
              border: '1px solid #CCFBF1',
              borderRadius: '36px',
              padding: '56px 48px',
            }}
            className="testimonial-container"
          >
            <div style={{ textAlign: 'center', maxWidth: '640px', margin: '0 auto 40px' }}>
              <div
                style={{
                  fontSize: '12.5px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: '#0D9488',
                  marginBottom: '10px',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                {isVi ? 'CÂU CHUYỆN KHÁCH HÀNG' : 'CUSTOMER STORIES'}
              </div>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(26px, 3.4vw, 38px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '-0.02em',
                }}
              >
                {isVi
                  ? 'Lắng nghe từ các chủ studio đồng hành cùng STUVIN'
                  : 'Hear from studio owners who grow with STUVIN'}
              </h2>
            </div>

            {/* Split Testimonial Card */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '44px',
                display: 'grid',
                gridTemplateColumns: '1.2fr 1fr',
                gap: '40px',
                alignItems: 'center',
                boxShadow: '0 8px 30px rgba(0, 0, 0, 0.04)',
              }}
              className="testimonial-split-card"
            >
              {/* Left Quote & Metrics */}
              <div>
                <div
                  style={{
                    display: 'inline-block',
                    fontFamily: 'var(--font-manrope)',
                    fontWeight: 800,
                    fontSize: '15px',
                    letterSpacing: '0.06em',
                    color: '#0F172A',
                    padding: '6px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#F1F5F9',
                    marginBottom: '20px',
                  }}
                >
                  MAD MOVEMENT STUDIO
                </div>

                <p
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: 'clamp(17px, 2vw, 21px)',
                    fontWeight: 700,
                    lineHeight: 1.5,
                    color: '#0F172A',
                    marginBottom: '24px',
                  }}
                >
                  {isVi
                    ? '“Chuyển sang STUVIN là quyết định đúng đắn nhất của chúng tôi. Học viên đặt lịch qua ứng dụng rất hài lòng, không còn tình trạng nhầm lớp hay hủy sát giờ bỏ trống máy Reformer.”'
                    : '“Switching to STUVIN was the best decision for our studio. Students love booking through the app, and late cancellations no longer leave Reformers sitting empty.”'}
                </p>

                <div style={{ marginBottom: '28px' }}>
                  <div style={{ fontFamily: 'var(--font-manrope)', fontWeight: 700, fontSize: '15px', color: '#0F172A' }}>
                    Nguyễn Hoàng Long
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: '#64748B' }}>
                    {isVi ? 'Nhà sáng lập & HLV Trưởng • MAD Movement (Hà Nội)' : 'Founder & Head Coach • MAD Movement (Hanoi)'}
                  </div>
                </div>

                {/* Metric Pills */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                  <div style={{ padding: '8px 16px', backgroundColor: '#F0FDFA', border: '1px solid #CCFBF1', borderRadius: '9999px', fontSize: '13px', fontWeight: 700, color: '#0D9488' }}>
                    {isVi ? '+38% Học viên hoạt động đều đặn' : '+38% Active regular students'}
                  </div>
                  <div style={{ padding: '8px 16px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '9999px', fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                    {isVi ? '98% Lớp cao điểm kín chỗ' : '98% Peak session occupancy'}
                  </div>
                </div>
              </div>

              {/* Right Photo */}
              <div style={{ position: 'relative', height: '320px', borderRadius: '20px', overflow: 'hidden' }}>
                <img
                  src={
                    feature.images?.testimonial ||
                    (feature.slug === 'class-scheduling-booking'
                      ? '/images/class-scheduling-booking-3.jpg'
                      : '/images/10-expert-advice.jpg')
                  }
                  alt="Studio Founders Team"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* 5. OTHER FEATURES NAVIGATION CHIPS */}
        {/* ========================================================================= */}
        <section style={{ padding: '0 24px 72px', maxWidth: '1280px', margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: '20px' }}>
            <span style={{ fontSize: '13.5px', color: '#64748B', fontFamily: 'var(--font-inter)', fontWeight: 600 }}>
              {isVi ? 'Khám phá các phân hệ tính năng khác của STUVIN:' : 'Explore other STUVIN platform features:'}
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
              justifyContent: 'center',
            }}
          >
            {allFeatures.map((f) => (
              <Link
                key={f.slug}
                href={`/features/${f.slug}`}
                style={{
                  display: 'inline-block',
                  padding: '8px 16px',
                  borderRadius: '999px',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  textDecoration: 'none',
                  fontFamily: 'var(--font-inter)',
                  border: f.slug === feature.slug ? '1px solid #0D9488' : '1px solid #E2E8F0',
                  backgroundColor: f.slug === feature.slug ? '#F0FDFA' : '#FFFFFF',
                  color: f.slug === feature.slug ? '#0D9488' : '#475569',
                  transition: 'all 150ms ease',
                }}
              >
                {f.title}
              </Link>
            ))}
          </div>
        </section>

        {/* ========================================================================= */}
        {/* 6. FAQ SECTION (With rounded bottom corners on upper curtain) */}
        {/* ========================================================================= */}
        {feature.faqs && feature.faqs.length > 0 && (
          <section
            style={{
              backgroundColor: '#FFFFFF',
              padding: '88px 24px 104px',
              borderTop: '1px solid #E2E8F0',
              borderBottomLeftRadius: '44px',
              borderBottomRightRadius: '44px',
            }}
          >
            <div style={{ maxWidth: '800px', margin: '0 auto' }}>
              <div style={{ textAlign: 'center', marginBottom: '44px' }}>
                <div
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    color: '#0D9488',
                    marginBottom: '10px',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  {isVi ? 'HỎI ĐÁP VỀ TÍNH NĂNG' : 'FEATURE FAQS'}
                </div>
                <h2
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: 'clamp(24px, 3vw, 34px)',
                    fontWeight: 800,
                    color: '#0F172A',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? `Giải đáp thắc mắc về ${feature.title}` : `Frequently Asked Questions about ${feature.title}`}
                </h2>
              </div>

              <FaqAccordion items={feature.faqs} />
            </div>
          </section>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 7. PRE-FOOTER CTA (STICKY REVEAL CURTAIN - CENTERED DARK LIKE REFERENCE) */}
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
          variant="centered-dark"
          bgImage={null}
          title={
            isVi
              ? (slug === 'class-scheduling-booking'
                  ? 'Trải nghiệm công cụ xếp lịch & đặt chỗ thông minh trong thực tế'
                  : `Trải nghiệm thực tế công cụ ${feature.title.toLowerCase().replace(/stuvin/gi, 'STUVIN').replace(/\bapi\b/gi, 'API')} cùng STUVIN`)
              : (slug === 'class-scheduling-booking'
                  ? 'Experience intelligent scheduling & booking in action'
                  : `Experience ${feature.title} in action with STUVIN`)
          }
          subtitle={
            isVi
              ? 'Tự mình trải nghiệm sự khác biệt và tối ưu hóa vận hành studio ngay hôm nay.'
              : 'Experience the difference firsthand and streamline your studio operations today.'
          }
          ctaText={isVi ? 'Bắt đầu dùng thử miễn phí' : 'Get Started Free'}
          ctaHref="/register"
          isHomepage={true}
        />
      </div>

      {/* ========================================================================= */}
      {/* 8. PUBLIC FOOTER (Attached in flow below reveal) */}
      {/* ========================================================================= */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media (max-width: 960px) {
              .feature-hero-grid {
                grid-template-columns: 1fr !important;
                gap: 40px !important;
              }
              .feature-hero-card {
                height: 380px !important;
              }
              .bento-col-7,
              .bento-col-5,
              .bento-col-6 {
                grid-column: span 12 !important;
              }
              .bento-split-card {
                grid-template-columns: 1fr !important;
                gap: 24px !important;
                padding: 28px !important;
              }
              .testimonial-split-card {
                grid-template-columns: 1fr !important;
                gap: 28px !important;
                padding: 28px !important;
              }
              .testimonial-container {
                padding: 36px 20px !important;
              }
            }
          `,
        }}
      />
    </div>
  )
}
