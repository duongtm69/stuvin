'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import {
  Sparkle,
  DownloadSimple,
  Newspaper,
  EnvelopeSimple,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

export function PressClient() {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const brandColors = [
    {
      name: 'Primary Mint',
      hex: '#2DD4BF',
      rgb: '45, 212, 191',
      desc: isVi ? 'Màu điểm nhấn công nghệ, năng lượng & nút chuyển đổi (CTA)' : 'Primary tech accent, energy & high-conversion CTAs',
    },
    {
      name: 'Electric Indigo',
      hex: '#4F46E5',
      rgb: '79, 70, 229',
      desc: isVi ? 'Màu chủ đạo nền tảng STUVIN, nhận diện cốt lõi & tương tác' : 'Platform core brand identity, focus rings & interactive elements',
    },
    {
      name: 'Deep Teal',
      hex: '#0D9488',
      rgb: '13, 148, 136',
      desc: isVi ? 'Màu nhấn thương hiệu trên nền sáng, huy hiệu & liên kết' : 'Deep contrast teal for tags, badges, and editorial links',
    },
    {
      name: 'Dark Slate',
      hex: '#0F172A',
      rgb: '15, 23, 42',
      desc: isVi ? 'Màu nền tối sang trọng, cấu trúc tương phản & chân trang' : 'Structural dark canvas, curtain footer & high-contrast surfaces',
    },
    {
      name: 'Pure White',
      hex: '#FFFFFF',
      rgb: '255, 255, 255',
      desc: isVi ? 'Màu nền bề mặt thẻ, nội dung văn bản & tài liệu' : 'Card surface background & crisp editorial readability',
    },
  ]

  const releases = [
    {
      date: isVi ? 'Tháng 2, 2026' : 'February 2026',
      title: isVi
        ? 'STUVIN cán mốc 500+ Boutique Studio kích hoạt giải pháp tự động hóa vận hành'
        : 'STUVIN Surpasses 500+ Boutique Studios Operating on Unified Platform',
      source: isVi ? 'Thông cáo báo chí' : 'Press Release',
      desc: isVi
        ? 'Khẳng định vị thế nền tảng quản lý phòng tập Yoga & Pilates thế hệ mới với tỷ lệ giữ chân khách hàng đạt trên 98%.'
        : 'Solidifying our leadership as the premier boutique operating system across Vietnam with a 98.4% retention rate.',
    },
    {
      date: isVi ? 'Tháng 1, 2026' : 'January 2026',
      title: isVi
        ? 'Ra mắt tính năng VietQR PRO: Xác nhận thanh toán gói tập trong 1 giây'
        : 'STUVIN Unveils VietQR PRO: Zero-Fee Sub-Second Payment Verification',
      source: isVi ? 'Công nghệ & Đổi mới' : 'Product Announcement',
      desc: isVi
        ? 'Giúp chủ studio loại bỏ hoàn toàn việc đối soát chuyển khoản thủ công và không mất phí hoa hồng trung gian.'
        : 'Empowering studio founders to eliminate manual bank reconciliation with automated instant bank webhooks.',
    },
    {
      date: isVi ? 'Tháng 11, 2025' : 'November 2025',
      title: isVi
        ? 'Công bố giải pháp Branded Mobile App cho chuỗi Studio nhượng quyền'
        : 'White-Label Branded Mobile Apps for Multi-Location Boutique Franchises',
      source: isVi ? 'Sản phẩm mới' : 'New Feature',
      desc: isVi
        ? 'Cho phép mỗi phòng tập sở hữu ứng dụng di động riêng trên iOS và Android mang đậm phong cách nhận diện thương hiệu.'
        : 'Offering turnkey iOS and Android member booking apps fully customized to each boutique studio brand.',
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
                <span>{isVi ? 'PHÒNG BÁO CHÍ & TÀI NGUYÊN THƯƠNG HIỆU' : 'STUVIN PRESS ROOM & BRAND KIT'}</span>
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
                    Tài Nguyên Thương Hiệu &{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Thông Cáo Báo Chí
                    </span>
                  </>
                ) : (
                  <>
                    Official Brand Assets &{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Press Room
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
                  ? 'Tải về bộ tài nguyên logo vector, quy chuẩn màu sắc nhận diện thương hiệu STUVIN và các tài liệu chính thức phục vụ truyền thông báo chí.'
                  : 'Download official high-resolution logo marks, brand color palettes, guidelines, and access our latest press announcements.'}
              </p>
            </div>

            {/* Official Logos */}
            <div className="space-y-8">
              <div>
                <div
                  style={{
                    color: '#0D9488',
                    fontSize: '13px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    fontFamily: 'var(--font-inter)',
                    marginBottom: '8px',
                  }}
                >
                  {isVi ? 'TÀI NGUYÊN HÌNH ẢNH' : 'LOGO ASSETS'}
                </div>
                <h2
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '28px',
                    fontWeight: 800,
                    color: '#0F172A',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Logo & Biểu Tượng Chính Thức' : 'Official Logos & Marks'}
                </h2>
                <p style={{ fontSize: '15px', color: '#64748B', margin: '4px 0 0', fontFamily: 'var(--font-inter)' }}>
                  {isVi
                    ? 'Sử dụng đúng logo và quy chuẩn thương hiệu STUVIN trong mọi ấn phẩm truyền thông'
                    : 'Ensure proper clearance and contrast when featuring STUVIN across print and digital media'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Dark Logo Card */}
                <div
                  style={{
                    backgroundColor: '#0F172A',
                    borderRadius: '24px',
                    padding: '36px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: '260px',
                    boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      style={{
                        width: '52px',
                        height: '52px',
                        backgroundColor: '#FFFFFF',
                        borderRadius: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '6px',
                        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.25)',
                        flexShrink: 0,
                      }}
                    >
                      <img src="/logo-icon.png" alt="STUVIN Logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    </div>
                    <span
                      style={{
                        fontSize: '28px',
                        fontFamily: 'var(--font-manrope)',
                        fontWeight: 800,
                        color: '#FFFFFF',
                        letterSpacing: '-0.02em',
                      }}
                    >
                      STUVIN
                    </span>
                  </div>
                  <div style={{ marginTop: '32px' }}>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF', fontFamily: 'var(--font-manrope)' }}>
                      {isVi ? 'Logo STUVIN (Nền tối)' : 'STUVIN Logo (Dark Surface)'}
                    </div>
                    <div style={{ fontSize: '13px', color: '#94A3B8', marginBottom: '18px', fontFamily: 'var(--font-inter)' }}>
                      {isVi ? 'Biểu tượng đặt trên khung nền trắng tương phản cao cho nền tối, slate hoặc ảnh chụp' : 'Icon enclosed in high-contrast white squircle container for dark surfaces'}
                    </div>
                    <a
                      href="/logo-icon.png"
                      download="stuvin-logo-dark.png"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '10px 20px',
                        borderRadius: '9999px',
                        backgroundColor: 'rgba(255, 255, 255, 0.15)',
                        color: '#FFFFFF',
                        fontSize: '13px',
                        fontWeight: 700,
                        fontFamily: 'var(--font-inter)',
                        textDecoration: 'none',
                        transition: 'background 200ms ease, transform 200ms ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.25)'
                        e.currentTarget.style.transform = 'translateY(-1px)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.15)'
                        e.currentTarget.style.transform = 'none'
                      }}
                    >
                      <DownloadSimple size={16} weight="bold" />
                      <span>{isVi ? 'Tải PNG' : 'Download PNG'}</span>
                    </a>
                  </div>
                </div>

                {/* Light Logo Card */}
                <div
                  style={{
                    backgroundColor: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    borderRadius: '24px',
                    padding: '36px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: '260px',
                    boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)',
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      style={{
                        width: '52px',
                        height: '52px',
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '6px',
                        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.04)',
                        flexShrink: 0,
                      }}
                    >
                      <img src="/logo-icon.png" alt="STUVIN Logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    </div>
                    <span
                      style={{
                        fontSize: '28px',
                        fontFamily: 'var(--font-manrope)',
                        fontWeight: 800,
                        color: '#0F172A',
                        letterSpacing: '-0.02em',
                      }}
                    >
                      STUVIN
                    </span>
                  </div>
                  <div style={{ marginTop: '32px' }}>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                      {isVi ? 'Logo STUVIN (Nền sáng)' : 'STUVIN Logo (Light Surface)'}
                    </div>
                    <div style={{ fontSize: '13px', color: '#64748B', marginBottom: '18px', fontFamily: 'var(--font-inter)' }}>
                      {isVi ? 'Sử dụng trên nền trắng, tài liệu in ấn và văn bản chính thức' : 'For crisp reproduction on white paper and editorial prints'}
                    </div>
                    <a
                      href="/logo-icon.png"
                      download="stuvin-logo-light.png"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '10px 20px',
                        borderRadius: '9999px',
                        backgroundColor: '#0F172A',
                        color: '#FFFFFF',
                        fontSize: '13px',
                        fontWeight: 700,
                        fontFamily: 'var(--font-inter)',
                        textDecoration: 'none',
                        transition: 'background 200ms ease, transform 200ms ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = '#1E293B'
                        e.currentTarget.style.transform = 'translateY(-1px)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = '#0F172A'
                        e.currentTarget.style.transform = 'none'
                      }}
                    >
                      <DownloadSimple size={16} weight="bold" />
                      <span>{isVi ? 'Tải PNG' : 'Download PNG'}</span>
                    </a>
                  </div>
                </div>
              </div>
            </div>

            {/* Brand Color Palette */}
            <div className="space-y-6">
              <div>
                <div
                  style={{
                    color: '#0D9488',
                    fontSize: '13px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    fontFamily: 'var(--font-inter)',
                    marginBottom: '8px',
                  }}
                >
                  {isVi ? 'QUY CHUẨN NHẬN DIỆN' : 'COLOR SYSTEM'}
                </div>
                <h2
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '28px',
                    fontWeight: 800,
                    color: '#0F172A',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Bảng Màu Thương Hiệu Chuẩn' : 'Brand Color Palette'}
                </h2>
                <p style={{ fontSize: '15px', color: '#64748B', margin: '4px 0 0', fontFamily: 'var(--font-inter)' }}>
                  {isVi
                    ? 'Hệ thống màu sắc nhận diện thương hiệu STUVIN với mã màu Hex và RGB quy chuẩn'
                    : 'Canonical STUVIN brand color system with standardized Hex and RGB values'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {brandColors.map((c, idx) => (
                  <div
                    key={idx}
                    style={{
                      border: '1px solid #E2E8F0',
                      borderRadius: '16px',
                      overflow: 'hidden',
                      backgroundColor: '#FFFFFF',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.03)',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    <div
                      style={{
                        height: '96px',
                        backgroundColor: c.hex,
                        borderBottom: '1px solid #E2E8F0',
                        boxShadow: c.hex === '#FFFFFF' ? 'inset 0 0 0 1px #E2E8F0' : undefined,
                      }}
                    />
                    <div style={{ padding: '16px', flex: 1, display: 'flex', flexDirection: 'column' }}>
                      <div
                        style={{
                          fontSize: '15px',
                          fontWeight: 700,
                          color: '#0F172A',
                          fontFamily: 'var(--font-manrope)',
                          letterSpacing: '-0.01em',
                        }}
                      >
                        {c.name}
                      </div>
                      <div style={{ fontFamily: 'monospace', fontSize: '13px', color: '#0D9488', fontWeight: 700, margin: '2px 0' }}>
                        {c.hex}
                      </div>
                      <div style={{ fontFamily: 'monospace', fontSize: '11px', color: '#64748B', marginBottom: '8px' }}>
                        RGB: {c.rgb}
                      </div>
                      <div
                        style={{
                          fontSize: '12px',
                          color: '#64748B',
                          lineHeight: 1.5,
                          fontFamily: 'var(--font-inter)',
                          marginTop: 'auto',
                        }}
                      >
                        {c.desc}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Press Releases */}
            <div className="space-y-6">
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  color: '#0D9488',
                  fontSize: '13px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <Newspaper size={18} weight="bold" />
                <span>{isVi ? 'THÔNG CÁO BÁO CHÍ GẦN ĐÂY' : 'RECENT PRESS RELEASES'}</span>
              </div>

              <div className="space-y-4">
                {releases.map((r, idx) => (
                  <div
                    key={idx}
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '18px',
                      padding: '24px',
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
                    <div className="flex items-center gap-3 text-xs text-slate-500 font-semibold mb-2">
                      <span
                        style={{
                          color: '#0D9488',
                          backgroundColor: '#F0FDFA',
                          border: '1px solid #CCFBF1',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          fontFamily: 'var(--font-inter)',
                          fontWeight: 700,
                        }}
                      >
                        {r.source}
                      </span>
                      <span>•</span>
                      <span style={{ fontFamily: 'var(--font-inter)' }}>{r.date}</span>
                    </div>
                    <h3
                      style={{
                        fontFamily: 'var(--font-manrope)',
                        fontSize: '18px',
                        fontWeight: 700,
                        color: '#0F172A',
                        marginBottom: '6px',
                        letterSpacing: '-0.01em',
                      }}
                    >
                      {r.title}
                    </h3>
                    <p style={{ fontSize: '14px', color: '#475569', margin: 0, lineHeight: 1.6, fontFamily: 'var(--font-inter)' }}>
                      {r.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Media Contact Card */}
            <div
              style={{
                backgroundColor: '#0F172A',
                borderRadius: '28px',
                padding: '40px 36px',
                color: '#FFFFFF',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '24px',
              }}
            >
              <div className="space-y-2 max-w-xl">
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '24px',
                    fontWeight: 800,
                    color: '#FFFFFF',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Liên Hệ Phỏng Vấn & Đối Tác Truyền Thông' : 'Media Inquiries & Press Contacts'}
                </h3>
                <p style={{ fontSize: '14px', color: '#94A3B8', margin: 0, lineHeight: 1.6, fontFamily: 'var(--font-inter)' }}>
                  {isVi
                    ? 'Dành riêng cho các nhà báo, phóng viên và đơn vị truyền thông cần tư liệu chuyên sâu về thị trường Boutique Studio & Wellness Tech tại Việt Nam.'
                    : 'For journalists, interview requests, and media assets regarding the boutique fitness tech industry in Vietnam and Southeast Asia.'}
                </p>
              </div>

              <a
                href="mailto:press@stuvin.com?subject=Press%20Inquiry%20-%20STUVIN"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '14px 28px',
                  backgroundColor: '#2DD4BF',
                  color: '#0F172A',
                  borderRadius: '9999px',
                  fontSize: '15px',
                  fontWeight: 700,
                  fontFamily: 'var(--font-inter)',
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
                <EnvelopeSimple size={18} weight="bold" />
                <span>press@stuvin.com</span>
              </a>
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
