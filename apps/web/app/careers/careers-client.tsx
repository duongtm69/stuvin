'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import {
  Sparkle,
  MapPin,
  Clock,
  ArrowRight,
  CurrencyCircleDollar,
  Laptop,
  Heartbeat,
  AirplaneTilt,
  EnvelopeSimple,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

export function CareersClient() {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const perks = [
    {
      icon: CurrencyCircleDollar,
      title: isVi ? 'Thu Nhập & ESOP Cạnh Tranh' : 'Competitive Pay & ESOP',
      desc: isVi
        ? 'Mức lương thỏa thuận xứng đáng với năng lực, review lương định kỳ 6 tháng/lần và thưởng cổ phần ESOP cho nhân sự cốt lõi.'
        : 'Top-tier compensation packages, bi-annual merit reviews, and meaningful stock options for core contributors.',
    },
    {
      icon: Laptop,
      title: isVi ? 'Thiết Bị Làm Việc Cao Cấp' : 'Modern Workstation',
      desc: isVi
        ? 'Trang bị trọn bộ MacBook Pro M3/M4 và màn hình 4K công thái học, phục vụ tối đa hiệu suất làm việc của kỹ sư và nhà thiết kế.'
        : 'Latest MacBook Pro M3/M4 silicon paired with 4K ergonomic displays and premium productivity tools.',
    },
    {
      icon: Heartbeat,
      title: isVi ? 'Sức Khỏe & Thể Thao Toàn Diện' : 'Wellness & Premium Studio Pass',
      desc: isVi
        ? 'Bảo hiểm sức khỏe quốc tế cao cấp cùng thẻ tập luyện miễn phí tại toàn bộ 500+ studio Yoga, Pilates, Gym đối tác của STUVIN.'
        : 'Comprehensive international healthcare coverage and free unlimited access to 500+ boutique partner studios.',
    },
    {
      icon: AirplaneTilt,
      title: isVi ? 'Văn Hóa Mở & Linh Hoạt' : 'Hybrid Freedom & Retreats',
      desc: isVi
        ? 'Chính sách làm việc kết hợp Hybrid linh hoạt, tôn trọng tự do sáng tạo và các chuyến team building nghỉ dưỡng thường niên.'
        : 'Flexible hybrid environment respecting autonomy, deep work hours, and bi-annual company wellness retreats.',
    },
  ]

  const jobs = [
    {
      title: isVi
        ? 'Senior Full-Stack Engineer (Next.js / Node.js / PostgreSQL)'
        : 'Senior Full-Stack Engineer (Next.js / Node.js / PostgreSQL)',
      dept: isVi ? 'Kỹ thuật & Công nghệ' : 'Engineering',
      location: isVi ? 'TP. Hồ Chí Minh / Hybrid' : 'Ho Chi Minh City / Hybrid',
      type: isVi ? 'Toàn thời gian' : 'Full-time',
      desc: isVi
        ? 'Xây dựng và tối ưu hóa các module thời gian thực: xếp lịch đặt chỗ, cổng thanh toán VietQR và hệ thống automation marketing.'
        : 'Architect and scale real-time booking engines, VietQR instant payment webhooks, and automated studio marketing flows.',
    },
    {
      title: isVi
        ? 'Senior Product Designer (UI/UX - Design Systems)'
        : 'Senior Product Designer (UI/UX - Design Systems)',
      dept: isVi ? 'Thiết kế Sản phẩm' : 'Product Design',
      location: isVi ? 'TP. Hồ Chí Minh' : 'Ho Chi Minh City',
      type: isVi ? 'Toàn thời gian' : 'Full-time',
      desc: isVi
        ? 'Định hình ngôn ngữ thiết kế STUVIN Design System v3, tối ưu luồng trải nghiệm trên Mobile App học viên và Web Quản trị studio.'
        : 'Shape the STUVIN Design System v3 across responsive studio management consoles and member mobile apps.',
    },
    {
      title: isVi
        ? 'B2B Enterprise Account Executive (Fitness Tech)'
        : 'B2B Enterprise Account Executive (Fitness Tech)',
      dept: isVi ? 'Kinh doanh & Phát triển' : 'Business Development',
      location: isVi ? 'Hà Nội / TP. Hồ Chí Minh' : 'Hanoi / Ho Chi Minh City',
      type: isVi ? 'Toàn thời gian' : 'Full-time',
      desc: isVi
        ? 'Tư vấn giải pháp chuyển đổi số cho các chuỗi phòng tập Yoga, Pilates, Dance và Fitness cao cấp trên cả nước.'
        : 'Consult and close partnerships with premier boutique Pilates, Yoga, and multi-location wellness chains.',
    },
    {
      title: isVi
        ? 'Customer Success & Studio Onboarding Specialist'
        : 'Customer Success & Studio Onboarding Specialist',
      dept: isVi ? 'Vận hành Khách hàng' : 'Customer Operations',
      location: isVi ? 'TP. Hồ Chí Minh' : 'Ho Chi Minh City',
      type: isVi ? 'Toàn thời gian' : 'Full-time',
      desc: isVi
        ? 'Đồng hành cùng chủ studio mới: đào tạo nhân sự, chuyển dữ liệu hội viên từ phần mềm cũ và tối ưu quy trình vận hành thực tế.'
        : 'Empower studio founders during onboarding: staff training, legacy data migration, and workflow optimization.',
    },
  ]

  return (
    <div style={{ backgroundColor: '#0F172A', minHeight: '100vh', color: '#0F172A' }}>
      <PublicNavbar />

      {/* UPPER CURTAIN SHEET */}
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
        <main style={{ paddingTop: '140px', paddingBottom: '100px' }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-20">

            {/* Hero Header */}
            <div className="text-center max-w-3xl mx-auto space-y-6">
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 14px',
                  borderRadius: '9999px',
                  backgroundColor: '#F0FDFA',
                  border: '1px solid #CCFBF1',
                  color: '#0D9488',
                  fontSize: '12px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <Sparkle size={14} weight="fill" />
                <span>{isVi ? 'TUYỂN DỤNG • GIA NHẬP STUVIN' : 'CAREERS • JOIN TEAM STUVIN'}</span>
              </div>

              <h1
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(34px, 4.5vw, 52px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  lineHeight: 1.15,
                  letterSpacing: '-0.03em',
                }}
              >
                {isVi ? (
                  <>
                    Cùng chúng tôi nâng tầm vận hành{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Thể Thao & Sức Khỏe
                    </span>
                  </>
                ) : (
                  <>
                    Build the Future of{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Boutique Fitness Tech
                    </span>
                  </>
                )}
              </h1>

              <p
                style={{
                  fontSize: '18px',
                  lineHeight: 1.6,
                  color: '#475569',
                  fontFamily: 'var(--font-inter)',
                  fontWeight: 400,
                }}
              >
                {isVi
                  ? 'Tại STUVIN, chúng tôi tin rằng công nghệ xuất sắc đến từ những con người đam mê sự hoàn mỹ. Hãy cùng xây dựng những sản phẩm thay đổi cách hàng ngàn phòng tập vận hành mỗi ngày.'
                  : 'At STUVIN, world-class products stem from artisans obsessed with elegance and precision. Join us in shaping how modern boutique fitness studios operate across Southeast Asia.'}
              </p>
            </div>

            {/* Perks Section */}
            <div className="space-y-8">
              <div className="text-center max-w-2xl mx-auto">
                <div style={{ color: '#0D9488', fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '8px' }}>
                  {isVi ? 'ĐÃI NGỘ & PHÚC LỢI' : 'BENEFITS & CULTURE'}
                </div>
                <h2
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '28px',
                    fontWeight: 800,
                    color: '#0F172A',
                  }}
                >
                  {isVi ? 'Quyền Lợi Đẳng Cấp Tại STUVIN' : 'Why You Will Love Working at STUVIN'}
                </h2>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  gap: '24px',
                }}
              >
                {perks.map((p, idx) => {
                  const Icon = p.icon
                  return (
                    <div
                      key={idx}
                      style={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '20px',
                        padding: '28px',
                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)',
                        transition: 'transform 200ms ease, box-shadow 200ms ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'translateY(-4px)'
                        e.currentTarget.style.boxShadow = '0 12px 24px -4px rgba(0, 0, 0, 0.08)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'none'
                        e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0, 0, 0, 0.05)'
                      }}
                    >
                      <div
                        style={{
                          width: '48px',
                          height: '48px',
                          borderRadius: '12px',
                          backgroundColor: '#F0FDFA',
                          color: '#0D9488',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          marginBottom: '18px',
                        }}
                      >
                        <Icon size={24} weight="bold" />
                      </div>
                      <h3
                        style={{
                          fontFamily: 'var(--font-manrope)',
                          fontSize: '18px',
                          fontWeight: 700,
                          color: '#0F172A',
                          marginBottom: '8px',
                        }}
                      >
                        {p.title}
                      </h3>
                      <p style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.6, margin: 0 }}>
                        {p.desc}
                      </p>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Jobs List */}
            <div className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: '28px',
                      fontWeight: 800,
                      color: '#0F172A',
                    }}
                  >
                    {isVi ? 'Vị Trí Đang Mở Tuyển' : 'Open Positions'}
                  </h2>
                  <p style={{ fontSize: '15px', color: '#64748B', margin: '4px 0 0' }}>
                    {isVi ? 'Tìm kiếm cơ hội phù hợp với chuyên môn của bạn' : 'Explore opportunities across our engineering, design, and growth teams'}
                  </p>
                </div>
                <span
                  style={{
                    padding: '6px 14px',
                    borderRadius: '9999px',
                    backgroundColor: '#F0FDFA',
                    border: '1px solid #CCFBF1',
                    fontSize: '13px',
                    fontWeight: 700,
                    color: '#0D9488',
                  }}
                >
                  {jobs.length} {isVi ? 'Vị trí khả dụng' : 'Active Roles'}
                </span>
              </div>

              <div className="space-y-4">
                {jobs.map((job, idx) => (
                  <div
                    key={idx}
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '20px',
                      padding: '28px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '16px',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.03)',
                      transition: 'border-color 200ms ease, box-shadow 200ms ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = '#2DD4BF'
                      e.currentTarget.style.boxShadow = '0 8px 20px -4px rgba(45, 212, 191, 0.15)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = '#E2E8F0'
                      e.currentTarget.style.boxShadow = '0 2px 4px rgba(0,0,0,0.03)'
                    }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-2 max-w-2xl">
                        <div className="flex flex-wrap items-center gap-3">
                          <span
                            style={{
                              fontSize: '12px',
                              fontWeight: 700,
                              color: '#0D9488',
                              backgroundColor: '#F0FDFA',
                              padding: '4px 10px',
                              borderRadius: '6px',
                            }}
                          >
                            {job.dept}
                          </span>
                          <span style={{ fontSize: '13px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <MapPin size={14} weight="bold" />
                            {job.location}
                          </span>
                          <span style={{ fontSize: '13px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <Clock size={14} weight="bold" />
                            {job.type}
                          </span>
                        </div>
                        <h3
                          style={{
                            fontFamily: 'var(--font-manrope)',
                            fontSize: '20px',
                            fontWeight: 800,
                            color: '#0F172A',
                          }}
                        >
                          {job.title}
                        </h3>
                        <p style={{ fontSize: '14px', color: '#475569', lineHeight: 1.6 }}>
                          {job.desc}
                        </p>
                      </div>

                      <a
                        href={`mailto:careers@stuvin.com?subject=${encodeURIComponent(isVi ? `Ứng tuyển vị trí ${job.title}` : `Application for ${job.title}`)}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '12px 24px',
                          backgroundColor: '#2DD4BF',
                          color: '#0F172A',
                          borderRadius: '10px',
                          fontSize: '14px',
                          fontWeight: 700,
                          textDecoration: 'none',
                          whiteSpace: 'nowrap',
                          alignSelf: 'center',
                          boxShadow: '0 4px 12px rgba(45, 212, 191, 0.3)',
                          transition: 'all 0.2s ease',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = '#14B8A6'
                          e.currentTarget.style.transform = 'translateY(-2px)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = '#2DD4BF'
                          e.currentTarget.style.transform = 'none'
                        }}
                      >
                        <span>{isVi ? 'Ứng tuyển' : 'Apply Now'}</span>
                        <ArrowRight size={16} weight="bold" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* General Inquiry Banner */}
            <div
              style={{
                backgroundColor: '#0F172A',
                borderRadius: '28px',
                padding: '48px 36px',
                color: '#FFFFFF',
                textAlign: 'center',
              }}
            >
              <div className="max-w-2xl mx-auto space-y-4">
                <EnvelopeSimple size={44} weight="duotone" color="#2DD4BF" style={{ margin: '0 auto' }} />
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '26px',
                    fontWeight: 800,
                    color: '#FFFFFF',
                  }}
                >
                  {isVi ? 'Không tìm thấy vị trí phù hợp với bạn?' : "Don't see your role listed?"}
                </h3>
                <p style={{ fontSize: '15px', color: '#94A3B8', lineHeight: 1.6 }}>
                  {isVi ? (
                    <>
                      Chúng tôi luôn chào đón những tài năng xuất sắc gia nhập STUVIN. Hãy gửi CV và Portfolio của bạn tới email{' '}
                      <strong style={{ color: '#2DD4BF' }}>careers@stuvin.com</strong>. Chúng tôi sẽ liên hệ lại ngay khi có cơ hội phù hợp!
                    </>
                  ) : (
                    <>
                      We are always seeking exceptional people. Send your CV and portfolio to{' '}
                      <strong style={{ color: '#2DD4BF' }}>careers@stuvin.com</strong>. We will reach out as soon as a fitting match arises!
                    </>
                  )}
                </p>
                <div className="pt-2">
                  <a
                    href="mailto:careers@stuvin.com?subject=Open%20Application%20-%20STUVIN"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '12px 28px',
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      color: '#FFFFFF',
                      border: '1px solid rgba(255, 255, 255, 0.2)',
                      borderRadius: '12px',
                      fontSize: '14px',
                      fontWeight: 700,
                      textDecoration: 'none',
                      transition: 'all 0.2s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.2)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.1)'
                    }}
                  >
                    <span>careers@stuvin.com</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* ========================================================================= */}
      {/* PRE-FOOTER CTA (STICKY REVEAL CURTAIN - MATCHING /blog)                   */}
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
          title={isVi ? "Trải nghiệm công cụ xếp lịch & đặt chỗ thông minh trong thực tế" : "Experience intelligent scheduling & booking in action"}
          subtitle={isVi ? "Tự mình trải nghiệm sự khác biệt và tối ưu hóa vận hành studio ngay hôm nay." : "See the difference for yourself and optimize your studio operations today."}
          ctaText={isVi ? "Bắt đầu miễn phí" : "Get Started Free"}
          ctaHref="/register"
          isHomepage={true}
        />
      </div>

      {/* ========================================================================= */}
      {/* ATTACHED PUBLIC FOOTER                                                   */}
      {/* ========================================================================= */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>
    </div>
  )
}
