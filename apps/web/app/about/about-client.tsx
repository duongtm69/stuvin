'use client'

import React from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Sparkle,
  ArrowRight,
  ShieldCheck,
  Lightning,
  Heart,
  Cpu,
  UsersThree,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

export function AboutClient() {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const stats = [
    {
      value: '500+',
      label: isVi ? 'Studio tin cậy' : 'Trusted Studios',
      desc: isVi ? 'Đồng hành khắp các thành phố lớn tại Việt Nam' : 'Partnered across major cities in Vietnam',
    },
    {
      value: '99.98%',
      label: isVi ? 'Uptime vận hành' : 'System Uptime',
      desc: isVi ? 'Hạ tầng đám mây bảo mật & sẵn sàng cao' : 'Enterprise cloud resilience & redundancy',
    },
    {
      value: '0%',
      label: isVi ? 'Phí giao dịch' : 'Transaction Fees',
      desc: isVi ? 'Không cắt phế doanh thu nạp rút của chủ studio' : 'Zero commissions taken from your revenue',
    },
    {
      value: '2.5M+',
      label: isVi ? 'Lượt đặt lịch' : 'Class Bookings',
      desc: isVi ? 'Xử lý mượt mà trên website và mobile app' : 'Processed seamlessly via web & mobile app',
    },
  ]

  const values = [
    {
      icon: ShieldCheck,
      title: isVi ? 'Minh Bạch Tuyệt Đối' : 'Absolute Transparency',
      desc: isVi
        ? 'Chúng tôi cam kết 0% phí hoa hồng giao dịch, không chi phí ẩn. Lợi nhuận của studio thuộc về 100% người sáng lập.'
        : 'Zero transaction cuts, zero hidden charges. 100% of your studio earnings belong to the founders.',
      color: '#0D9488',
      bg: '#F0FDFA',
    },
    {
      icon: Lightning,
      title: isVi ? 'Tốc Độ & Tinh Tế' : 'Speed & Elegance',
      desc: isVi
        ? 'Học viên đặt lớp dưới 3 giây qua Mobile Web và App. Giao diện tối giản, hiện đại, tôn vinh thương hiệu studio của bạn.'
        : 'Students book sessions under 3 seconds. Minimalist, premium UI tailored to highlight your boutique brand.',
      color: '#0D9488',
      bg: '#F0FDFA',
    },
    {
      icon: Heart,
      title: isVi ? 'Đồng Hành Tận Tâm' : 'Dedicated Partnership',
      desc: isVi
        ? 'Đội ngũ chuyên gia bản địa hỗ trợ 24/7 qua Zalo, hotline và trực tiếp tại phòng tập. Onboarding chuyển dữ liệu 1-1 miễn phí.'
        : 'Local 24/7 support via hotline and direct studio visits. Complimentary 1-on-1 member data migration.',
      color: '#0D9488',
      bg: '#F0FDFA',
    },
    {
      icon: Cpu,
      title: isVi ? 'Đột Phá Tự Động Hóa' : 'Smart Automation',
      desc: isVi
        ? 'Tự động gửi nhắc lịch qua Zalo/SMS, kích hoạt ưu đãi giữ chân hội viên trước khi rời bỏ và tối ưu công suất từng ca tập.'
        : 'Automated Zalo/SMS reminders, predictive churn retention triggers, and capacity optimization algorithms.',
      color: '#0D9488',
      bg: '#F0FDFA',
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

            {/* Header Hero */}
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
                <span>{isVi ? 'VỀ CHÚNG TÔI • STUVIN PLATFORM' : 'ABOUT US • STUVIN PLATFORM'}</span>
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
                    Kiến tạo kỷ nguyên vận hành mới cho các{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Boutique Studio
                    </span>
                  </>
                ) : (
                  <>
                    Empowering the Next Generation of{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Boutique Studios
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
                  ? 'STUVIN sinh ra với sứ mệnh giải phóng các chủ studio Yoga, Pilates, Dance và Fitness khỏi sự hỗn loạn của bảng tính Excel, sổ sách thủ công và các phần mềm quốc tế đắt đỏ, cồng kềnh không hỗ trợ thanh toán bản địa.'
                  : 'STUVIN was built with a clear mission: to free Yoga, Pilates, Dance, and Fitness studio owners from spreadsheet chaos, manual attendance books, and clunky international software that fails to support local payment workflows.'}
              </p>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-4">
                <Link
                  href="/register"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '14px 28px',
                    backgroundColor: '#2DD4BF',
                    color: '#0F172A',
                    borderRadius: '12px',
                    fontSize: '15px',
                    fontWeight: 700,
                    textDecoration: 'none',
                    boxShadow: '0 4px 14px rgba(45, 212, 191, 0.35)',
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
                  <span>{isVi ? 'Bắt đầu miễn phí ngay' : 'Get Started Free'}</span>
                  <ArrowRight size={18} weight="bold" />
                </Link>

                <Link
                  href="/contact"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '14px 28px',
                    backgroundColor: '#FFFFFF',
                    color: '#0F172A',
                    border: '1px solid #E2E8F0',
                    borderRadius: '12px',
                    fontSize: '15px',
                    fontWeight: 700,
                    textDecoration: 'none',
                    transition: 'all 0.2s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = '#F8FAFC'
                    e.currentTarget.style.borderColor = '#CBD5E1'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = '#FFFFFF'
                    e.currentTarget.style.borderColor = '#E2E8F0'
                  }}
                >
                  <span>{isVi ? 'Đặt lịch tư vấn 1-1' : 'Schedule 1-on-1 Demo'}</span>
                </Link>
              </div>
            </div>

            {/* Numbers Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '20px',
                padding: '36px',
                backgroundColor: '#0F172A',
                borderRadius: '24px',
                color: '#FFFFFF',
              }}
            >
              {stats.map((stat, idx) => (
                <div key={idx} className="space-y-1 text-center md:text-left">
                  <div
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: '38px',
                      fontWeight: 800,
                      color: '#2DD4BF',
                      letterSpacing: '-0.02em',
                    }}
                  >
                    {stat.value}
                  </div>
                  <div style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>
                    {stat.label}
                  </div>
                  <div style={{ fontSize: '13px', color: '#94A3B8', lineHeight: 1.4 }}>
                    {stat.desc}
                  </div>
                </div>
              ))}
            </div>

            {/* Story & Philosophy Section */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                gap: '48px',
                alignItems: 'center',
              }}
            >
              <div className="space-y-6">
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 12px',
                    borderRadius: '9999px',
                    backgroundColor: '#F0FDFA',
                    border: '1px solid #CCFBF1',
                    color: '#0D9488',
                    fontSize: '12px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                  }}
                >
                  <UsersThree size={14} weight="bold" />
                  <span>{isVi ? 'CÂU CHUYỆN SÁNG LẬP' : 'OUR FOUNDING STORY'}</span>
                </div>

                <h2
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: 'clamp(26px, 3.5vw, 36px)',
                    fontWeight: 800,
                    color: '#0F172A',
                    lineHeight: 1.25,
                  }}
                >
                  {isVi
                    ? 'Phát triển từ chính nỗi đau của những người vận hành studio'
                    : 'Born from the real pain points of studio operators'}
                </h2>

                <div style={{ fontSize: '15.5px', color: '#475569', lineHeight: 1.7 }} className="space-y-4">
                  <p>
                    {isVi
                      ? 'Chúng tôi bắt đầu STUVIN sau khi chứng kiến hàng trăm chủ studio dành hơn 4 tiếng mỗi ngày chỉ để kiểm tra sao kê chuyển khoản ngân hàng, nhắn tin nhắc học viên xếp lịch qua Zalo và đối chiếu ca dạy của huấn luyện viên.'
                      : 'We founded STUVIN after witnessing hundreds of studio founders spend over 4 hours every day verifying bank statements, messaging members on chat apps to reserve spots, and manually cross-checking trainer payrolls.'}
                  </p>
                  <p>
                    {isVi
                      ? 'Các phần mềm nước ngoài áp dụng mức giá hàng triệu đồng mỗi tháng kèm theo việc giữ tiền hoa hồng thanh toán 3 - 5%. STUVIN mang lại một làn gió mới: Trực quan, tốc độ cao, tích hợp VietQR tự động và không thu bất kỳ đồng phí hoa hồng nào.'
                      : 'Legacy platforms charge hefty monthly fees plus 3-5% transaction cuts. STUVIN brings a fresh alternative: lightning-fast, native VietQR automation, and 0% payment commission.'}
                  </p>
                </div>
              </div>

              {/* Founder Quote Card */}
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: '24px',
                  border: '1px solid #E2E8F0',
                  padding: '36px',
                  position: 'relative',
                }}
              >
                <div style={{ fontSize: '36px', color: '#2DD4BF', lineHeight: 1, marginBottom: '16px', fontFamily: 'serif' }}>
                  “
                </div>
                <blockquote
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '18px',
                    fontWeight: 600,
                    color: '#0F172A',
                    lineHeight: 1.6,
                    marginBottom: '24px',
                  }}
                >
                  {isVi
                    ? 'Công nghệ tốt nhất là công nghệ làm việc âm thầm phía sau, giúp chủ studio tập trung 100% vào chất lượng giảng dạy và trải nghiệm của học viên.'
                    : 'The best technology operates quietly behind the scenes, allowing studio owners to focus 100% on teaching excellence and student transformation.'}
                </blockquote>
                <div className="flex items-center gap-4">
                  <div
                    style={{
                      width: '48px',
                      height: '48px',
                      borderRadius: '50%',
                      backgroundColor: '#0D9488',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: '18px',
                    }}
                  >
                    S
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, color: '#0F172A', fontSize: '15px' }}>
                      STUVIN Leadership Team
                    </div>
                    <div style={{ fontSize: '13px', color: '#64748B' }}>
                      Product & Engineering
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Core Values Section */}
            <div className="space-y-12">
              <div className="text-center max-w-2xl mx-auto space-y-4">
                <div
                  style={{
                    color: '#0D9488',
                    fontSize: '13px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                  }}
                >
                  {isVi ? 'GIÁ TRỊ CỐT LÕI' : 'CORE VALUES'}
                </div>
                <h2
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: 'clamp(26px, 3.5vw, 36px)',
                    fontWeight: 800,
                    color: '#0F172A',
                  }}
                >
                  {isVi ? '4 Nguyên Tắc Xây Dựng Sản Phẩm' : '4 Product Principles We Live By'}
                </h2>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  gap: '24px',
                }}
              >
                {values.map((v, idx) => {
                  const Icon = v.icon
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
                          backgroundColor: v.bg,
                          color: v.color,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          marginBottom: '20px',
                        }}
                      >
                        <Icon size={26} weight="bold" />
                      </div>
                      <h3
                        style={{
                          fontFamily: 'var(--font-manrope)',
                          fontSize: '18px',
                          fontWeight: 700,
                          color: '#0F172A',
                          marginBottom: '10px',
                        }}
                      >
                        {v.title}
                      </h3>
                      <p style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.6, margin: 0 }}>
                        {v.desc}
                      </p>
                    </div>
                  )
                })}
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
