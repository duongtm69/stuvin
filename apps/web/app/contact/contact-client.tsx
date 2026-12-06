'use client'

import React from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Sparkle,
  EnvelopeSimple,
  Headset,
  Handshake,
  Receipt,
  Clock,
  ShieldCheck,
  BookOpen,
  ArrowRight,
  ArrowSquareOut,
  CheckCircle,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

export function ContactClient() {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const mailboxes = [
    {
      id: 'sales',
      icon: Sparkle,
      email: 'sales@stuvin.com',
      titleVi: 'Tư vấn Giải pháp & Khách hàng mới',
      titleEn: 'Solutions & New Studios',
      descVi:
        'Tìm hiểu các tính năng quản lý, nhận tư vấn lựa chọn gói cước tối ưu và hỗ trợ chuyển đổi dữ liệu từ phần mềm cũ sang STUVIN hoàn toàn miễn phí.',
      descEn:
        'Explore platform capabilities, select the right plan tier, and get free data migration assistance from your previous software.',
      slaVi: 'Phản hồi trong vòng 2 giờ làm việc',
      slaEn: 'Response within 2 business hours',
      subjectVi: 'Tu van giai phap STUVIN cho Studio',
      subjectEn: 'STUVIN Platform Consultation Inquiry',
    },
    {
      id: 'support',
      icon: Headset,
      email: 'support@stuvin.com',
      titleVi: 'Hỗ trợ Kỹ thuật & Vận hành',
      titleEn: 'Technical Support & Helpdesk',
      descVi:
        'Hỗ trợ giải đáp nghiệp vụ, xử lý sự cố kỹ thuật, hướng dẫn thiết lập lịch học, phân quyền nhân sự, cổng thanh toán VietQR và ứng dụng hội viên.',
      descEn:
        'Receive prompt technical troubleshooting, schedule setup assistance, staff role configuration, VietQR payments, and member mobile app guidance.',
      slaVi: 'Phản hồi trong vòng 1-2 giờ làm việc',
      slaEn: 'Response within 1-2 business hours',
      subjectVi: 'Yeu cau ho tro ky thuat STUVIN',
      subjectEn: 'Technical Support Request for Studio',
    },
    {
      id: 'partners',
      icon: Handshake,
      email: 'partners@stuvin.com',
      titleVi: 'Hợp tác, Đối tác & Tích hợp API',
      titleEn: 'Partnerships & Custom APIs',
      descVi:
        'Dành cho nhà cung cấp thiết bị phần cứng (cửa từ, máy chấm công), đại lý giới thiệu và các chuỗi studio có nhu cầu kết nối API chuyên sâu.',
      descEn:
        'For hardware partners (turnstiles, biometric scanners), referral affiliates, and multi-location studio chains requiring custom API integrations.',
      slaVi: 'Phản hồi trong vòng 24 giờ',
      slaEn: 'Response within 24 business hours',
      subjectVi: 'De xuat hop tac cung STUVIN',
      subjectEn: 'Partnership & API Integration Proposal',
    },
    {
      id: 'billing',
      icon: Receipt,
      email: 'billing@stuvin.com',
      titleVi: 'Hóa đơn & Đối soát Tài chính',
      titleEn: 'Billing & Finance Inquiries',
      descVi:
        'Hỗ trợ thủ tục xuất hóa đơn điện tử VAT, thông tin gia hạn gói thuê bao studio, đối soát thanh toán và các chứng từ kế toán.',
      descEn:
        'Assistance with official VAT e-invoices, studio subscription renewals, payment reconciliation, and accounting documentation.',
      slaVi: 'Tiếp nhận & giải quyết trong ngày',
      slaEn: 'Handled within the same business day',
      subjectVi: 'Yeu cau ve hoa don & doi soat tai chinh',
      subjectEn: 'Billing and Invoicing Inquiry',
    },
  ]

  const quickResources = [
    {
      titleVi: 'Bảng giá & So sánh tính năng chi tiết',
      titleEn: 'Pricing & Detailed Feature Matrix',
      href: '/pricing',
      tagVi: 'Xem bảng giá',
      tagEn: 'View Pricing',
    },
    {
      titleVi: 'Cẩm nang & Công cụ quản lý studio',
      titleEn: 'Guides & Operational Playbooks',
      href: '/blog/category/guides-tools',
      tagVi: 'Đọc hướng dẫn',
      tagEn: 'Read Guides',
    },
    {
      titleVi: 'Câu chuyện thực tế từ các studio tiêu biểu',
      titleEn: 'Customer Stories & Case Studies',
      href: '/customer-stories',
      tagVi: 'Khám phá câu chuyện',
      tagEn: 'Explore Stories',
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
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
            {/* Header */}
            <div className="text-center max-w-3xl mx-auto space-y-5">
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
                <span>{isVi ? 'LIÊN HỆ & HỖ TRỢ' : 'CONTACT & SUPPORT'}</span>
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
                    Kết nối cùng{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Đội ngũ STUVIN
                    </span>
                  </>
                ) : (
                  <>
                    Get in Touch with{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Team STUVIN
                    </span>
                  </>
                )}
              </h1>

              <p
                style={{
                  fontSize: '17px',
                  lineHeight: 1.6,
                  color: '#475569',
                  fontFamily: 'var(--font-inter)',
                  fontWeight: 400,
                  maxWidth: '680px',
                  margin: '0 auto',
                }}
              >
                {isVi
                  ? 'Đội ngũ STUVIN luôn sẵn sàng giải đáp thắc mắc, tư vấn giải pháp và hỗ trợ kỹ thuật nhanh chóng cho mọi nhu cầu vận hành studio của bạn.'
                  : 'The STUVIN team is always ready to answer your questions, advise on custom solutions, and provide responsive technical support for your studio operations.'}
              </p>
            </div>

            {/* Department Mailboxes Grid (2x2) */}
            <div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))',
                  gap: '24px',
                }}
              >
                {mailboxes.map((item) => {
                  const Icon = item.icon
                  const mailtoLink = `mailto:${item.email}?subject=${encodeURIComponent(
                    isVi ? item.subjectVi : item.subjectEn
                  )}`

                  return (
                    <div
                      key={item.id}
                      style={{
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        borderRadius: '24px',
                        padding: '32px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        transition: 'transform 200ms ease, box-shadow 200ms ease, border-color 200ms ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'translateY(-4px)'
                        e.currentTarget.style.boxShadow = '0 16px 32px -8px rgba(0, 0, 0, 0.08)'
                        e.currentTarget.style.borderColor = '#99F6E4'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'none'
                        e.currentTarget.style.boxShadow = 'none'
                        e.currentTarget.style.borderColor = '#E2E8F0'
                      }}
                    >
                      <div>
                        {/* Top: Icon + SLA Badge */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginBottom: '20px',
                          }}
                        >
                          <div
                            style={{
                              width: '48px',
                              height: '48px',
                              borderRadius: '14px',
                              backgroundColor: '#F0FDFA',
                              border: '1px solid #CCFBF1',
                              color: '#0D9488',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Icon size={24} weight="bold" />
                          </div>

                          <span
                            style={{
                              fontSize: '12px',
                              fontWeight: 700,
                              color: '#0D9488',
                              backgroundColor: '#FFFFFF',
                              border: '1px solid #CCFBF1',
                              padding: '4px 10px',
                              borderRadius: '9999px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <CheckCircle size={13} weight="fill" />
                            <span>{isVi ? item.slaVi : item.slaEn}</span>
                          </span>
                        </div>

                        {/* Title */}
                        <h3
                          style={{
                            fontFamily: 'var(--font-manrope)',
                            fontSize: '19px',
                            fontWeight: 800,
                            color: '#0F172A',
                            margin: '0 0 10px 0',
                            letterSpacing: '-0.02em',
                          }}
                        >
                          {isVi ? item.titleVi : item.titleEn}
                        </h3>

                        {/* Description */}
                        <p
                          style={{
                            fontSize: '14px',
                            lineHeight: 1.6,
                            color: '#64748B',
                            margin: '0 0 24px 0',
                          }}
                        >
                          {isVi ? item.descVi : item.descEn}
                        </p>
                      </div>

                      {/* Email Action Box */}
                      <div
                        style={{
                          backgroundColor: '#FFFFFF',
                          border: '1px solid #E2E8F0',
                          borderRadius: '16px',
                          padding: '16px 18px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '12px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                          <EnvelopeSimple size={20} weight="bold" color="#0D9488" style={{ flexShrink: 0 }} />
                          <a
                            href={mailtoLink}
                            style={{
                              fontFamily: 'var(--font-manrope)',
                              fontSize: '15.5px',
                              fontWeight: 700,
                              color: '#0F172A',
                              textDecoration: 'none',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {item.email}
                          </a>
                        </div>

                        <a
                          href={mailtoLink}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            backgroundColor: '#2DD4BF',
                            color: '#0F172A',
                            padding: '8px 14px',
                            borderRadius: '10px',
                            fontSize: '13px',
                            fontWeight: 700,
                            textDecoration: 'none',
                            whiteSpace: 'nowrap',
                            transition: 'all 0.15s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = '#14B8A6'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = '#2DD4BF'
                          }}
                        >
                          <span>{isVi ? 'Gửi email' : 'Send email'}</span>
                          <ArrowSquareOut size={14} weight="bold" />
                        </a>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Information Grid: Operational Info & Self-Serve Cards */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                gap: '24px',
              }}
            >
              {/* Card 1: Operating Hours */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '24px',
                  padding: '32px',
                  boxShadow: '0 4px 12px -2px rgba(0, 0, 0, 0.04)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '12px',
                      backgroundColor: '#F0FDFA',
                      border: '1px solid #CCFBF1',
                      color: '#0D9488',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '18px',
                    }}
                  >
                    <Clock size={22} weight="bold" />
                  </div>

                  <h3
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: '18px',
                      fontWeight: 800,
                      color: '#0F172A',
                      marginBottom: '12px',
                    }}
                  >
                    {isVi ? 'Thời Gian Tiếp Nhận Trực Tuyến' : 'Online Support Hours'}
                  </h3>

                  <div className="space-y-3" style={{ fontSize: '13.5px', color: '#475569', lineHeight: 1.6 }}>
                    <div>
                      <strong style={{ color: '#0F172A' }}>
                        {isVi ? 'Thứ Hai – Thứ Bảy:' : 'Monday – Saturday:'}
                      </strong>{' '}
                      8:30 – 18:00 (GMT+7)
                    </div>
                    <div>
                      <strong style={{ color: '#0F172A' }}>
                        {isVi ? 'Chủ Nhật & Ngày lễ:' : 'Sunday & Public Holidays:'}
                      </strong>{' '}
                      {isVi
                        ? 'Hệ thống tiếp nhận thư điện tử liên tục 24/7. Các yêu cầu gửi ngoài giờ làm việc sẽ được xử lý vào đầu buổi làm việc kế tiếp.'
                        : 'Emails are received 24/7. Messages received after hours are prioritized at the start of the next business session.'}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    marginTop: '20px',
                    paddingTop: '16px',
                    borderTop: '1px solid #F1F5F9',
                    fontSize: '12.5px',
                    color: '#64748B',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <div
                    style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      backgroundColor: '#10B981',
                      boxShadow: '0 0 0 3px #D1FAE5',
                    }}
                  />
                  <span>{isVi ? 'Nền tảng máy chủ & VietQR hoạt động 24/7/365' : 'Cloud servers & VietQR operational 24/7/365'}</span>
                </div>
              </div>

              {/* Card 2: Existing Studio Portal */}
              <div
                style={{
                  backgroundColor: '#072018',
                  color: '#FFFFFF',
                  border: '1px solid #2DD4BF',
                  borderRadius: '24px',
                  padding: '32px',
                  boxShadow: '0 24px 48px -12px rgba(6, 42, 32, 0.5), 0 0 0 1px rgba(45, 212, 191, 0.2)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '12px',
                      backgroundColor: 'rgba(45, 212, 191, 0.18)',
                      color: '#2DD4BF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '18px',
                    }}
                  >
                    <ShieldCheck size={24} weight="bold" />
                  </div>

                  <h3
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: '18px',
                      fontWeight: 800,
                      color: '#FFFFFF',
                      marginBottom: '10px',
                    }}
                  >
                    {isVi ? 'Dành Cho Studio Đang Hoạt Động' : 'For Active Studio Partners'}
                  </h3>

                  <p
                    style={{
                      fontSize: '13.5px',
                      lineHeight: 1.6,
                      color: 'rgba(255, 255, 255, 0.8)',
                      margin: 0,
                    }}
                  >
                    {isVi
                      ? 'Đối tác có tài khoản Studio Admin có thể truy cập mục Hỗ trợ trong bảng điều khiển để gửi yêu cầu hỗ trợ ưu tiên, kèm theo ngữ cảnh kỹ thuật giúp đội ngũ xử lý tức thì.'
                      : 'Active studio admins can submit priority support requests directly from the Studio Admin dashboard, providing instant technical context for faster resolution.'}
                  </p>
                </div>

                <div style={{ marginTop: '24px' }}>
                  <Link
                    href="/login"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      backgroundColor: '#2DD4BF',
                      color: '#071813',
                      padding: '10px 18px',
                      borderRadius: '10px',
                      fontSize: '14px',
                      fontWeight: 700,
                      textDecoration: 'none',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = '#5EEAD4'
                      e.currentTarget.style.transform = 'translateY(-2px)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = '#2DD4BF'
                      e.currentTarget.style.transform = 'none'
                    }}
                  >
                    <span>{isVi ? 'Đăng nhập Studio Admin' : 'Log in to Studio Admin'}</span>
                    <ArrowRight size={16} weight="bold" />
                  </Link>
                </div>
              </div>

              {/* Card 3: Self-Serve Resources */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '24px',
                  padding: '32px',
                  boxShadow: '0 4px 12px -2px rgba(0, 0, 0, 0.04)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '12px',
                      backgroundColor: '#F0FDFA',
                      border: '1px solid #CCFBF1',
                      color: '#0D9488',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '18px',
                    }}
                  >
                    <BookOpen size={22} weight="bold" />
                  </div>

                  <h3
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: '18px',
                      fontWeight: 800,
                      color: '#0F172A',
                      marginBottom: '12px',
                    }}
                  >
                    {isVi ? 'Tài Liệu Tra Cứu Tự Phục Vụ' : 'Self-Service Resources'}
                  </h3>

                  <div className="space-y-3">
                    {quickResources.map((res, idx) => (
                      <Link
                        key={idx}
                        href={res.href}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          backgroundColor: '#F8FAFC',
                          border: '1px solid #F1F5F9',
                          textDecoration: 'none',
                          transition: 'all 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = '#F0FDFA'
                          e.currentTarget.style.borderColor = '#CCFBF1'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = '#F8FAFC'
                          e.currentTarget.style.borderColor = '#F1F5F9'
                        }}
                      >
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#1E293B' }}>
                          {isVi ? res.titleVi : res.titleEn}
                        </span>
                        <ArrowRight size={14} color="#0D9488" weight="bold" />
                      </Link>
                    ))}
                  </div>
                </div>

                <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid #F1F5F9' }}>
                  <Link
                    href="/register"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '13px',
                      fontWeight: 700,
                      color: '#0D9488',
                      textDecoration: 'none',
                    }}
                  >
                    <span>{isVi ? 'Bắt đầu dùng thử miễn phí' : 'Start your free trial'}</span>
                    <ArrowRight size={14} weight="bold" />
                  </Link>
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
          title={
            isVi
              ? 'Trải nghiệm công cụ xếp lịch & đặt chỗ thông minh trong thực tế'
              : 'Experience intelligent scheduling & booking in action'
          }
          subtitle={
            isVi
              ? 'Tự mình trải nghiệm sự khác biệt và tối ưu hóa vận hành studio ngay hôm nay.'
              : 'See the difference for yourself and optimize your studio operations today.'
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
