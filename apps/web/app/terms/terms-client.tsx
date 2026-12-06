'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  FileText,
  ShieldCheck,
  CheckCircle,
  Info,
  Scales,
  Clock,
  ArrowUpRight,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

export function TermsClient() {
  const locale = useLocale()
  const isVi = locale === 'vi'
  const [activeSection, setActiveSection] = useState('section-1')

  const sections = [
    { id: 'section-1', num: '01', title: isVi ? 'Giới thiệu & Phạm vi áp dụng' : 'Introduction & Scope' },
    { id: 'section-2', num: '02', title: isVi ? 'Tài khoản Studio & Bảo mật' : 'Studio Accounts & Security' },
    { id: 'section-3', num: '03', title: isVi ? 'Không gian Studio & Tên miền phụ' : 'Studio Workspaces & Subdomains' },
    { id: 'section-4', num: '04', title: isVi ? 'Biểu phí & Miễn phí khởi tạo' : 'Pricing, Billing & Free Tier' },
    { id: 'section-5', num: '05', title: isVi ? 'Quyền sở hữu & Cách ly Dữ liệu' : 'Data Ownership & Multi-tenant Isolation' },
    { id: 'section-6', num: '06', title: isVi ? 'Cam kết Dịch vụ & Uptime SLA' : 'Service Availability & Uptime SLA' },
    { id: 'section-7', num: '07', title: isVi ? 'Giới hạn Trách nhiệm' : 'Limitation of Liability' },
    { id: 'section-8', num: '08', title: isVi ? 'Chấm dứt & Đóng tài khoản' : 'Termination & Account Closure' },
    { id: 'section-9', num: '09', title: isVi ? 'Luật điều chỉnh & Tranh chấp' : 'Governing Law & Disputes' },
    { id: 'section-10', num: '10', title: isVi ? 'Liên hệ & Hỗ trợ Pháp lý' : 'Legal Inquiries & Support' },
  ]

  useEffect(() => {
    const handleScroll = () => {
      const scrollPosition = window.scrollY + 200
      for (const section of sections) {
        const el = document.getElementById(section.id)
        if (el) {
          const top = el.offsetTop
          const height = el.offsetHeight
          if (scrollPosition >= top && scrollPosition < top + height) {
            setActiveSection(section.id)
            break
          }
        }
      }
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [sections])

  const scrollToSection = (id: string) => {
    const element = document.getElementById(id)
    if (element) {
      const yOffset = -100
      const y = element.getBoundingClientRect().top + window.pageYOffset + yOffset
      window.scrollTo({ top: y, behavior: 'smooth' })
    }
  }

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
          <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '0 24px' }}>
            {/* Header Card / Hero */}
            <div
              style={{
                backgroundColor: '#F8FAFC',
                borderRadius: '28px',
                border: '1px solid #E2E8F0',
                padding: 'clamp(28px, 4vw, 44px)',
                marginBottom: '48px',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              {/* Subtle background glow */}
              <div
                style={{
                  position: 'absolute',
                  top: '-80px',
                  right: '-80px',
                  width: '280px',
                  height: '280px',
                  borderRadius: '50%',
                  background: 'radial-gradient(circle, rgba(45, 212, 191, 0.15) 0%, transparent 70%)',
                  pointerEvents: 'none',
                }}
              />

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '20px' }}>
                <div style={{ maxWidth: '720px' }}>
                  {/* Badge */}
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
                      marginBottom: '16px',
                    }}
                  >
                    <FileText size={14} weight="bold" />
                    <span>{isVi ? 'ĐIỀU KHOẢN DỊCH VỤ' : 'TERMS OF SERVICE'}</span>
                  </div>

                  <h1
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: 'clamp(32px, 4.2vw, 48px)',
                      fontWeight: 800,
                      color: '#0F172A',
                      letterSpacing: '-0.03em',
                      lineHeight: 1.18,
                      marginBottom: '14px',
                    }}
                  >
                    {isVi ? 'Điều khoản Sử dụng Dịch vụ STUVIN' : 'STUVIN Platform Terms of Service'}
                  </h1>

                  <p
                    style={{
                      fontFamily: 'var(--font-inter)',
                      fontSize: '15.5px',
                      color: '#64748B',
                      lineHeight: 1.6,
                      margin: 0,
                    }}
                  >
                    {isVi
                      ? 'Quy định rõ ràng về quyền lợi, nghĩa vụ và cam kết bảo vệ quyền sở hữu dữ liệu của chủ phòng tập khi vận hành trên nền tảng STUVIN.'
                      : 'Clear rules regarding rights, obligations, and our binding commitment to protect your studio data ownership on the STUVIN platform.'}
                  </p>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '16px',
                      marginTop: '20px',
                      fontSize: '13px',
                      fontFamily: 'var(--font-inter)',
                      color: '#94A3B8',
                      fontWeight: 500,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Clock size={15} weight="bold" color="#0D9488" />
                      <span>{isVi ? 'Cập nhật: Tháng 9, 2026' : 'Last updated: September 2026'}</span>
                    </div>
                    <span>•</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Scales size={15} weight="bold" color="#0D9488" />
                      <span>{isVi ? 'Phiên bản 2.4 chính thức' : 'Official Version 2.4'}</span>
                    </div>
                  </div>
                </div>

                {/* Legal Switcher Tabs */}
                <div
                  style={{
                    display: 'inline-flex',
                    backgroundColor: '#FFFFFF',
                    padding: '4px',
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
                  }}
                >
                  <Link
                    href="/terms"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      borderRadius: '8px',
                      fontSize: '13.5px',
                      fontWeight: 700,
                      fontFamily: 'var(--font-inter)',
                      textDecoration: 'none',
                      backgroundColor: '#0F172A',
                      color: '#FFFFFF',
                      transition: 'all 150ms ease',
                    }}
                  >
                    <FileText size={15} weight="bold" />
                    <span>{isVi ? 'Điều khoản dịch vụ' : 'Terms of Service'}</span>
                  </Link>
                  <Link
                    href="/privacy"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      borderRadius: '8px',
                      fontSize: '13.5px',
                      fontWeight: 600,
                      fontFamily: 'var(--font-inter)',
                      textDecoration: 'none',
                      backgroundColor: 'transparent',
                      color: '#64748B',
                      transition: 'all 150ms ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.color = '#0F172A'
                      e.currentTarget.style.backgroundColor = '#F1F5F9'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.color = '#64748B'
                      e.currentTarget.style.backgroundColor = 'transparent'
                    }}
                  >
                    <ShieldCheck size={15} weight="bold" />
                    <span>{isVi ? 'Chính sách bảo mật' : 'Privacy Policy'}</span>
                  </Link>
                </div>
              </div>
            </div>

            {/* 2-Column Layout */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: '48px',
                alignItems: 'start',
              }}
            >
              {/* Left Column: Sticky Table of Contents */}
              <div
                style={{
                  position: 'sticky',
                  top: '120px',
                  backgroundColor: '#FFFFFF',
                  borderRadius: '20px',
                  border: '1px solid #E2E8F0',
                  padding: '24px',
                  boxShadow: '0 4px 20px -2px rgba(0, 0, 0, 0.05)',
                }}
              >
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '15px',
                    fontWeight: 800,
                    color: '#0F172A',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    marginBottom: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <FileText size={18} weight="bold" color="#0D9488" />
                  <span>{isVi ? 'Mục lục điều khoản' : 'Table of Contents'}</span>
                </h3>

                <nav style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {sections.map((s) => {
                    const isCurrent = activeSection === s.id
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => scrollToSection(s.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '8px 12px',
                          borderRadius: '10px',
                          textAlign: 'left',
                          border: 'none',
                          backgroundColor: isCurrent ? '#F0FDFA' : 'transparent',
                          color: isCurrent ? '#0D9488' : '#475569',
                          fontWeight: isCurrent ? 700 : 500,
                          fontSize: '13.5px',
                          fontFamily: 'var(--font-inter)',
                          cursor: 'pointer',
                          transition: 'all 150ms ease',
                          width: '100%',
                        }}
                        onMouseEnter={(e) => {
                          if (!isCurrent) {
                            e.currentTarget.style.backgroundColor = '#F8FAFC'
                            e.currentTarget.style.color = '#0F172A'
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!isCurrent) {
                            e.currentTarget.style.backgroundColor = 'transparent'
                            e.currentTarget.style.color = '#475569'
                          }
                        }}
                      >
                        <span
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 700,
                            color: isCurrent ? '#0D9488' : '#94A3B8',
                            fontFamily: 'var(--font-inter)',
                          }}
                        >
                          {s.num}
                        </span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {s.title}
                        </span>
                      </button>
                    )
                  })}
                </nav>

                {/* Support box inside sidebar */}
                <div
                  style={{
                    marginTop: '24px',
                    padding: '16px',
                    backgroundColor: '#F8FAFC',
                    borderRadius: '14px',
                    border: '1px solid #E2E8F0',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                    <Info size={16} weight="bold" color="#0D9488" />
                    <span style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                      {isVi ? 'Hỗ trợ pháp lý & hợp đồng' : 'Legal & Contract Support'}
                    </span>
                  </div>
                  <p style={{ fontSize: '12.5px', color: '#64748B', margin: '0 0 10px 0', lineHeight: 1.5 }}>
                    {isVi
                      ? 'Cần xuất hóa đơn VAT doanh nghiệp hoặc phụ lục hợp đồng dịch vụ riêng biệt?'
                      : 'Need corporate invoicing or a custom enterprise service agreement?'}
                  </p>
                  <a
                    href="mailto:legal@stuvin.com"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      color: '#0D9488',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      textDecoration: 'none',
                    }}
                  >
                    <span>legal@stuvin.com</span>
                    <ArrowUpRight size={13} weight="bold" />
                  </a>
                </div>
              </div>

              {/* Right Column: Comprehensive Content Sections */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '40px', minWidth: 0 }}>
                {/* Section 1 */}
                <section id="section-1" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>01</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '1. Giới thiệu & Phạm vi áp dụng' : '1. Introduction & Acceptance of Terms'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Chào mừng bạn đến với STUVIN — Hệ điều hành vận hành thông minh tất cả-trong-một (All-in-One Studio Operating Platform) dành riêng cho các Boutique Studio: Yoga, Pilates, Dance, HIIT, Martial Arts và Thể dục thể thao chuyên biệt.'
                        : 'Welcome to STUVIN — the intelligent all-in-one studio operating platform purpose-built for boutique movement studios: Yoga, Pilates, Dance, HIIT, Martial Arts, and specialized boutique fitness.'}
                    </p>
                    <p>
                      {isVi
                        ? 'Bằng việc đăng ký tài khoản Studio, sử dụng Cổng khách hàng (Customer Portal) hoặc bất kỳ tính năng dịch vụ nào do STUVIN cung cấp, bạn (gồm Chủ sở hữu, Quản lý được ủy quyền hoặc Học viên) đồng ý bị ràng buộc vô điều kiện bởi các Điều khoản dịch vụ này. Nếu bạn không đồng ý với bất kỳ điều khoản nào, vui lòng ngưng sử dụng nền tảng.'
                        : 'By registering a Studio account, accessing the Customer Portal, or utilizing any features provided by STUVIN, you (whether an Owner, Authorized Manager, or Member) agree to be unconditionally bound by these Terms of Service. If you disagree with any provision, you must discontinue using our services.'}
                    </p>
                  </div>
                </section>

                {/* Section 2 */}
                <section id="section-2" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>02</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '2. Trách nhiệm Tài khoản & An toàn Bảo mật' : '2. Account Responsibilities & Security'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Khi khởi tạo tài khoản quản trị Studio, bạn cam kết cung cấp thông tin chính xác, trung thực về pháp nhân hoặc đại diện pháp luật của phòng tập. Bạn chịu trách nhiệm hoàn toàn đối với mọi hoạt động diễn ra dưới tài khoản và các tài khoản phân quyền con (Nhân viên lễ tân, Huấn luyện viên).'
                        : 'When creating a Studio administrator account, you agree to provide truthful and accurate legal business details. You maintain full responsibility for all activities conducted under your organization and subsidiary sub-accounts (Staff, Instructors).'}
                    </p>
                    <ul style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px', margin: 0 }}>
                      <li>
                        <strong>{isVi ? 'Phân quyền nhân sự (RBAC):' : 'Role-Based Access Control (RBAC):'}</strong> {isVi ? 'Hệ thống cung cấp cơ chế phân quyền chặt chẽ giữa Quản trị viên, Lễ tân và Huấn luyện viên nhằm ngăn chặn rò rỉ dữ liệu nhạy cảm.' : 'Granular role-based boundaries ensure trainers and receptionists only access appropriate data sets.'}
                      </li>
                      <li>
                        <strong>{isVi ? 'Bảo mật thông tin đăng nhập:' : 'Credential Confidentiality:'}</strong> {isVi ? 'Không được chia sẻ tài khoản chung hoặc mật khẩu cho bên thứ ba. STUVIN khuyến nghị bật xác thực đa lớp (2FA) đối với tài khoản Chủ studio.' : 'Sharing credentials outside authorized staff is prohibited. We recommend two-factor authentication for owner accounts.'}
                      </li>
                    </ul>
                  </div>
                </section>

                {/* Section 3 */}
                <section id="section-3" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>03</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '3. Không gian Studio & Tên miền phụ (Subdomain)' : '3. Studio Workspaces & Subdomains'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Mỗi studio khi đăng ký sẽ được chỉ định một tên miền phụ độc lập (ví dụ: ' : 'Each studio is assigned a dedicated workspace subdomain (e.g., '}
                      <code style={{ backgroundColor: '#F1F5F9', color: '#0D9488', padding: '2px 6px', borderRadius: '4px', fontFamily: 'monospace' }}>your-studio.stuvin.com</code>
                      {isVi
                        ? ') để học viên truy cập đặt lịch và xem hồ sơ tập luyện.'
                        : ') enabling students to view class schedules and book sessions.'}
                    </p>
                    <p>
                      {isVi
                        ? 'STUVIN bảo lưu quyền thu hồi hoặc yêu cầu đổi tên miền phụ trong các trường hợp: (i) Xâm phạm nhãn hiệu thương mại đã được bảo hộ của bên thứ ba; (ii) Có dấu hiệu lừa đảo, mạo danh cơ sở khác; hoặc (iii) Chứa nội dung vi phạm thuần phong mỹ tục và pháp luật Việt Nam.'
                        : 'STUVIN reserves the right to reclaim or reassign subdomains if: (i) They infringe on registered trademarks; (ii) Involve fraudulent impersonation; or (iii) Violate applicable laws.'}
                    </p>
                  </div>
                </section>

                {/* Section 4 */}
                <section id="section-4" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>04</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '4. Biểu phí, Chu kỳ Thanh toán & Chính sách Miễn phí' : '4. Pricing, Billing Cycles & Free Tier'}
                    </h2>
                  </div>

                  {/* Highlight Callout: 0% fee */}
                  <div
                    style={{
                      backgroundColor: '#F0FDFA',
                      border: '1px solid #CCFBF1',
                      borderRadius: '16px',
                      padding: '20px',
                      display: 'flex',
                      gap: '14px',
                      alignItems: 'flex-start',
                      marginBottom: '14px',
                    }}
                  >
                    <CheckCircle size={22} weight="fill" color="#0D9488" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ fontSize: '14px', color: '#0F766E', lineHeight: 1.6 }}>
                      <strong>{isVi ? 'Cam kết 0% phí hoa hồng giao dịch:' : '0% Hidden Transaction Fee Guarantee:'}</strong>{' '}
                      {isVi
                        ? 'STUVIN không thu bất kỳ khoản phần trăm hoa hồng nào trên doanh số bán gói tập hay lượt đặt chỗ của phòng tập. Tiền học viên chuyển khoản qua VietQR chuyển thẳng trực tiếp vào tài khoản ngân hàng của Studio.'
                        : 'STUVIN charges 0% commission on your class packages and bookings. Member payments via VietQR route straight to your studio bank account.'}
                    </div>
                  </div>

                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Gói khởi tạo ban đầu là hoàn toàn miễn phí, không yêu cầu cung cấp thông tin thẻ tín dụng (No credit card required). Đối với các gói nâng cấp chuyên nghiệp (Pro, Scale), phí dịch vụ được thanh toán định kỳ hàng tháng hoặc hàng năm theo đúng mức giá niêm yết tại trang Bảng giá.'
                        : 'Our free starter tier requires no credit card. Paid subscription plans (Pro, Scale) are billed on monthly or annual cycles according to the publicly posted Pricing page.'}
                    </p>
                    <p>
                      {isVi
                        ? 'Studio có quyền nâng cấp, hạ cấp hoặc hủy gói bất kỳ lúc nào. Khi hủy gói trả phí, hệ thống sẽ tiếp tục duy trì quyền lợi đến hết chu kỳ đã thanh toán mà không phát sinh thêm bất kỳ chi phí phạt nào.'
                        : 'Studios may upgrade, downgrade, or cancel subscriptions at any time. When cancelled, benefits remain active until the end of the current billing cycle with zero penalties.'}
                    </p>
                  </div>
                </section>

                {/* Section 5 */}
                <section id="section-5" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>05</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '5. Quyền sở hữu Dữ liệu & Cách ly Đa người thuê (Multi-tenant)' : '5. Data Ownership & Multi-tenant Isolation'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Toàn bộ dữ liệu kinh doanh — bao gồm danh sách học viên, số điện thoại, lịch sử tập luyện, bảng chấm công huấn luyện viên và báo cáo doanh số — thuộc quyền sở hữu tài sản độc quyền của Studio. STUVIN là đơn vị cung cấp hạ tầng công nghệ xử lý dữ liệu và tuyệt đối không có quyền thương mại hóa hoặc bán dữ liệu này cho bất kỳ bên thứ ba nào.'
                        : 'All proprietary business data — including member rosters, phone numbers, attendance logs, instructor payroll, and financial reports — remains 100% your studio property. STUVIN serves strictly as the cloud infrastructure processor and will never commercialize or sell this data.'}
                    </p>
                    <p>
                      {isVi
                        ? 'Hạ tầng cơ sở dữ liệu của STUVIN được thiết kế với tiêu chuẩn cách ly đa tầng (Multi-tenant Data Isolation) bắt buộc theo từng organizationId. Bạn có toàn quyền trích xuất (Export) toàn bộ cơ sở dữ liệu của phòng tập dưới dạng tệp Excel/CSV bất cứ khi nào có nhu cầu.'
                        : 'Our database architecture enforces strict multi-tenant isolation keyed to your organization ID. You retain full rights to export your complete studio records into standard CSV/Excel formats anytime.'}
                    </p>
                  </div>
                </section>

                {/* Section 6 */}
                <section id="section-6" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>06</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '6. Cam kết Sẵn sàng Dịch vụ (SLA) & Sao lưu Hạ tầng' : '6. Service Availability & Uptime SLA'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'STUVIN cam kết duy trì mức độ sẵn sàng của hệ thống (Uptime) tối thiểu đạt 99.9% hàng tháng. Mọi hoạt động bảo trì nâng cấp máy chủ định kỳ sẽ được thông báo trước ít nhất 24 giờ và luôn diễn ra vào khung giờ đêm (23:00 - 04:00) để không làm gián đoạn các lớp học ban ngày của studio.'
                        : 'STUVIN targets a monthly uptime commitment of at least 99.9%. Scheduled maintenance updates are announced at least 24 hours in advance and executed during off-peak night hours (11:00 PM - 4:00 AM) to prevent disruption to studio operations.'}
                    </p>
                    <p>
                      {isVi
                        ? 'Dữ liệu được sao lưu tự động (Automated Backups) hàng ngày và phân tán tại nhiều trung tâm dữ liệu độc lập, đảm bảo khả năng khôi phục nhanh chóng trong các tình huống khẩn cấp.'
                        : 'Automated daily backups are distributed across redundant cloud zones, ensuring fast disaster recovery and continuous operational integrity.'}
                    </p>
                  </div>
                </section>

                {/* Section 7 */}
                <section id="section-7" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>07</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '7. Giới hạn Trách nhiệm' : '7. Limitation of Liability'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'STUVIN cung cấp phần mềm trên nguyên tắc sẵn có và nỗ lực tối đa về mặt kỹ thuật. STUVIN không chịu trách nhiệm bồi thường đối với các thiệt hại gián tiếp phát sinh từ: gián đoạn đường truyền Internet tại cơ sở của Studio, lỗi thiết bị phần cứng cửa từ của bên thứ ba, hoặc việc người dùng để lộ mật khẩu quản trị.'
                        : 'STUVIN delivers its platform on an "as-is" and commercially reasonable basis. STUVIN shall not be held liable for indirect damages arising from on-premise studio internet outages, third-party hardware failures, or compromised credentials caused by local user negligence.'}
                    </p>
                    <p>
                      {isVi
                        ? 'Studio có trách nhiệm tự bảo đảm các điều kiện về giấy phép hoạt động kinh doanh thể dục thể thao, an toàn phòng cháy chữa cháy và nghĩa vụ thuế liên quan theo luật định.'
                        : 'Studio operators maintain sole responsibility for ensuring valid municipal sports licensing, safety regulations, and local tax compliances.'}
                    </p>
                  </div>
                </section>

                {/* Section 8 */}
                <section id="section-8" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>08</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '8. Chấm dứt Sử dụng & Thời gian Đệm Dữ liệu' : '8. Termination & Data Grace Period'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Bạn có quyền ngừng sử dụng và yêu cầu đóng tài khoản studio bất cứ lúc nào. Khi tài khoản bị đóng, STUVIN áp dụng thời gian đệm bảo lưu an toàn 30 ngày (Grace Period) để bạn có thể xuất toàn bộ dữ liệu hoặc kích hoạt lại nếu muốn. Sau 30 ngày, dữ liệu sẽ được xóa vĩnh viễn theo đúng quy trình an toàn thông tin.'
                        : 'You may terminate your studio account at any time. Upon closure, STUVIN maintains a 30-day grace period during which you can download all archives or reactivate your studio. Following this period, data is permanently scrubbed according to security protocols.'}
                    </p>
                  </div>
                </section>

                {/* Section 9 */}
                <section id="section-9" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>09</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '9. Luật điều chỉnh & Giải quyết Tranh chấp' : '9. Governing Law & Dispute Resolution'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Các Điều khoản này được điều chỉnh và giải thích theo pháp luật nước Cộng hòa Xã hội Chủ nghĩa Việt Nam. Mọi bất đồng hoặc tranh chấp phát sinh sẽ được giải quyết trước hết thông qua thương lượng hòa giải trên tinh thần tôn trọng quyền lợi của đối tác. Nếu không đạt được thỏa thuận, vụ việc sẽ được đưa ra Trung tâm Trọng tài Quốc tế Việt Nam (VIAC) hoặc Tòa án có thẩm quyền tại Hà Nội.'
                        : 'These Terms are governed by and construed in accordance with the laws of the Socialist Republic of Vietnam. Any disputes shall first be resolved through good-faith negotiation. If unresolved, disputes shall be submitted to the Vietnam International Arbitration Centre (VIAC) or competent courts in Hanoi.'}
                    </p>
                  </div>
                </section>

                {/* Section 10 */}
                <section id="section-10" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>10</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '10. Liên hệ & Hỗ trợ Pháp lý' : '10. Contact & Legal Inquiries'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <p>
                      {isVi
                        ? 'Nếu bạn có bất kỳ thắc mắc nào liên quan đến các Điều khoản Dịch vụ này hoặc cần cung cấp hợp đồng bằng văn bản, xin vui lòng liên hệ trực tiếp với Ban Pháp chế của STUVIN:'
                        : 'If you have questions regarding these Terms or require a countersigned corporate enterprise agreement, please contact the STUVIN Legal Department directly:'}
                    </p>
                    <div
                      style={{
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        borderRadius: '16px',
                        padding: '20px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        fontSize: '14.5px',
                      }}
                    >
                      <div>
                        <strong>{isVi ? 'Pháp nhân đại diện:' : 'Operating Entity:'}</strong> STUVIN Technology Vietnam Company Limited
                      </div>
                      <div>
                        <strong>Email:</strong> <a href="mailto:legal@stuvin.com" style={{ color: '#0D9488', textDecoration: 'none', fontWeight: 600 }}>legal@stuvin.com</a>
                      </div>
                      <div>
                        <strong>Hotline:</strong> 1900 888 626 (8:30 - 18:00, Thứ 2 - Thứ 7)
                      </div>
                      <div>
                        <strong>{isVi ? 'Trụ sở:' : 'Headquarters:'}</strong> {isVi ? 'Tầng 6, STUVIN Tech Tower, Ba Đình, Hà Nội, Việt Nam' : '6th Floor, STUVIN Tech Tower, Ba Dinh District, Hanoi, Vietnam'}
                      </div>
                    </div>
                  </div>
                </section>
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
          title={
            isVi
              ? 'Trải nghiệm công cụ xếp lịch & đặt chỗ thông minh trong thực tế'
              : 'Experience smart studio scheduling & booking in action'
          }
          subtitle={
            isVi
              ? 'Tự mình trải nghiệm sự khác biệt và tối ưu hóa vận hành studio ngay hôm nay.'
              : 'Experience the difference yourself and optimize your studio operations today.'
          }
          ctaText={isVi ? 'Bắt đầu miễn phí' : 'Get Started Free'}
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
