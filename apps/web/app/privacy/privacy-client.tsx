'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  ShieldCheck,
  FileText,
  LockKey,
  Database,
  Clock,
  ArrowUpRight,
  EyeSlash,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

export function PrivacyClient() {
  const locale = useLocale()
  const isVi = locale === 'vi'
  const [activeSection, setActiveSection] = useState('section-1')

  const sections = [
    { id: 'section-1', num: '01', title: isVi ? 'Cam kết Bảo mật Thông tin' : 'Our Privacy Commitment' },
    { id: 'section-2', num: '02', title: isVi ? 'Dữ liệu Thu thập & Nguồn gốc' : 'Information We Collect' },
    { id: 'section-3', num: '03', title: isVi ? 'Mục đích Xử lý Dữ liệu' : 'Purposes of Data Processing' },
    { id: 'section-4', num: '04', title: isVi ? 'Cách ly Dữ liệu Multi-tenant' : 'Multi-tenant Data Isolation' },
    { id: 'section-5', num: '05', title: isVi ? 'Tiêu chuẩn Mã hóa Hạ tầng' : 'Security & Encryption Standards' },
    { id: 'section-6', num: '06', title: isVi ? 'Chia sẻ với Bên thứ ba' : 'Third-Party Data Sharing Policy' },
    { id: 'section-7', num: '07', title: isVi ? 'Thời hạn Lưu trữ & Xóa' : 'Data Retention & Deletion' },
    { id: 'section-8', num: '08', title: isVi ? 'Quyền của Chủ thể Dữ liệu' : 'Your Data Protection Rights' },
    { id: 'section-9', num: '09', title: isVi ? 'Cập nhật Chính sách' : 'Policy Updates & Notifications' },
    { id: 'section-10', num: '10', title: isVi ? 'Cán bộ Bảo vệ Dữ liệu (DPO)' : 'Data Protection Officer (DPO)' },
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
                  background: 'radial-gradient(circle, rgba(13, 148, 136, 0.15) 0%, transparent 70%)',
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
                    <ShieldCheck size={14} weight="bold" />
                    <span>{isVi ? 'CHÍNH SÁCH BẢO MẬT' : 'PRIVACY POLICY'}</span>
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
                    {isVi ? 'Chính sách Bảo mật Thông tin STUVIN' : 'STUVIN Platform Privacy Policy'}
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
                      ? 'Cam kết tuân thủ toàn diện Nghị định 13/2023/NĐ-CP của Chính phủ về Bảo vệ Dữ liệu Cá nhân và các tiêu chuẩn an toàn đám mây quốc tế.'
                      : 'Committed to strict compliance with Decree 13/2023/ND-CP on Personal Data Protection and international enterprise cloud security standards.'}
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
                      <LockKey size={15} weight="bold" color="#0D9488" />
                      <span>{isVi ? 'Mã hóa cấp Enterprise TLS 1.3' : 'Enterprise TLS 1.3 Encryption'}</span>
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
                      fontWeight: 700,
                      fontFamily: 'var(--font-inter)',
                      textDecoration: 'none',
                      backgroundColor: '#0F172A',
                      color: '#FFFFFF',
                      transition: 'all 150ms ease',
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
                  <ShieldCheck size={18} weight="bold" color="#0D9488" />
                  <span>{isVi ? 'Mục lục bảo mật' : 'Privacy Outline'}</span>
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

                {/* DPO Quick Contact Card */}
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
                    <LockKey size={16} weight="bold" color="#0D9488" />
                    <span style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                      {isVi ? 'Tiếp nhận yêu cầu Dữ liệu' : 'Data Request Desk'}
                    </span>
                  </div>
                  <p style={{ fontSize: '12.5px', color: '#64748B', margin: '0 0 10px 0', lineHeight: 1.5 }}>
                    {isVi
                      ? 'Gửi yêu cầu tra cứu, chỉnh sửa hoặc hủy vĩnh viễn dữ liệu theo Nghị định 13.'
                      : 'Submit inquiries to access, rectify, or purge personal data per privacy laws.'}
                  </p>
                  <a
                    href="mailto:privacy@stuvin.com"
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
                    <span>privacy@stuvin.com</span>
                    <ArrowUpRight size={13} weight="bold" />
                  </a>
                </div>
              </div>

              {/* Right Column: Detailed Privacy Policy Content */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '40px', minWidth: 0 }}>
                {/* Section 1 */}
                <section id="section-1" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>01</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '1. Cam kết Bảo mật của STUVIN' : '1. Our Privacy Commitment'}
                    </h2>
                  </div>

                  {/* Highlight Callout: Decree 13 Compliance */}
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
                    <ShieldCheck size={22} weight="fill" color="#0D9488" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ fontSize: '14px', color: '#0F766E', lineHeight: 1.6 }}>
                      <strong>{isVi ? 'Tuân thủ Pháp luật & Chuẩn mực Toàn cầu:' : 'Regulatory & Global Compliance:'}</strong>{' '}
                      {isVi
                        ? 'STUVIN tuân thủ nghiêm ngặt các quy định tại Nghị định số 13/2023/NĐ-CP của Chính phủ về Bảo vệ Dữ liệu Cá nhân và áp dụng các tiêu chuẩn an toàn bảo mật hạ tầng đám mây ISO/IEC 27001 và SOC 2 Type II.'
                        : 'STUVIN rigorously adheres to Vietnam Decree 13/2023/ND-CP on Personal Data Protection as well as international cloud standards including ISO/IEC 27001 and SOC 2 Type II.'}
                    </div>
                  </div>

                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Chúng tôi hiểu rằng dữ liệu phòng tập và thông tin học viên là tài sản quý giá nhất của mỗi chủ studio. Chính sách Bảo mật này giải thích cách thức STUVIN thu thập, xử lý, bảo vệ và tôn trọng toàn vẹn các quyền đối với dữ liệu của bạn.'
                        : 'We recognize that studio records and member rosters represent your most critical business assets. This Privacy Policy details how STUVIN collects, processes, protects, and honors your data rights.'}
                    </p>
                  </div>
                </section>

                {/* Section 2 */}
                <section id="section-2" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>02</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '2. Thông tin Chúng tôi Thu thập & Nguồn gốc' : '2. Information We Collect & Sources'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'STUVIN chỉ thu thập những thông tin cần thiết tối thiểu (Data Minimization) để cung cấp các dịch vụ vận hành studio, bao gồm:'
                        : 'STUVIN collects strictly the minimum necessary data required to deliver high-quality studio operational services, categorized into:'}
                    </p>
                    <ul style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px', margin: 0 }}>
                      <li>
                        <strong>{isVi ? 'Thông tin tài khoản cá nhân:' : 'Personal Account Data:'}</strong> {isVi ? 'Họ tên, địa chỉ email, số điện thoại và mật khẩu đã được băm một chiều an toàn bằng thuật toán Bcrypt/Argon2.' : 'Name, email address, phone number, and one-way securely salted and hashed passwords via Bcrypt/Argon2.'}
                      </li>
                      <li>
                        <strong>{isVi ? 'Thông tin pháp nhân Studio:' : 'Studio Entity Details:'}</strong> {isVi ? 'Tên thương hiệu, tên miền phụ (subdomain), địa chỉ các chi nhánh, thông tin liên hệ và số lượng nhân sự vận hành.' : 'Brand name, workspace subdomain, location addresses, administrative contact details, and staff size.'}
                      </li>
                      <li>
                        <strong>{isVi ? 'Dữ liệu vận hành lớp học & Hội viên:' : 'Operational & Member Data:'}</strong> {isVi ? 'Danh sách hội viên, lịch đặt chỗ (bookings), trạng thái thẻ tập, lịch sử check-in điểm danh và ca dạy của huấn luyện viên.' : 'Student profiles, class reservations, credit package status, door-access check-in timestamps, and instructor payroll logs.'}
                      </li>
                      <li>
                        <strong>{isVi ? 'Dữ liệu giao dịch VietQR:' : 'Transaction Logs:'}</strong> {isVi ? 'Mã đơn hàng, số tiền, trạng thái đối soát ngân hàng. STUVIN tuyệt đối không lưu trữ thông tin thẻ ngân hàng hoặc mã PIN của khách hàng.' : 'Order references, payment amounts, and VietQR reconciliation statuses. STUVIN never stores payment card numbers or banking PINs.'}
                      </li>
                    </ul>
                  </div>
                </section>

                {/* Section 3 */}
                <section id="section-3" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>03</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '3. Mục đích & Căn cứ Xử lý Dữ liệu' : '3. Purposes of Data Processing'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Dữ liệu được xử lý trên cơ sở thực hiện thỏa thuận cung cấp dịch vụ giữa STUVIN và Studio, nhằm phục vụ các mục đích cụ thể:'
                        : 'Data processing is grounded in fulfilling our platform service contract with your studio, strictly serving the following purposes:'}
                    </p>
                    <ul style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px', margin: 0 }}>
                      <li>{isVi ? 'Khởi tạo và vận hành không gian làm việc chuyên biệt (Workspace) cho studio của bạn.' : 'Provisioning and hosting your dedicated studio multi-location workspace.'}</li>
                      <li>{isVi ? 'Điều phối lịch lớp học, đặt chỗ tự động và kiểm soát cửa ra vào thông minh.' : 'Class scheduling, automated seat allocations, and IoT access control gate synchronization.'}</li>
                      <li>{isVi ? 'Gửi thông báo nhắc lịch học, xác nhận thanh toán thành công qua Zalo ZNS hoặc SMS Brandname.' : 'Sending session reminders and payment confirmations via Zalo ZNS and automated messaging.'}</li>
                      <li>{isVi ? 'Tổng hợp báo cáo phân tích doanh thu, tỷ lệ lấp đầy phòng tập và tỷ lệ gia hạn thẻ tập.' : 'Aggregating revenue analytics, room utilization metrics, and member retention rates.'}</li>
                    </ul>
                  </div>
                </section>

                {/* Section 4 */}
                <section id="section-4" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>04</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '4. Kiến trúc Cách ly Đa người thuê (Multi-tenant Isolation)' : '4. Multi-tenant Data Isolation Architecture'}
                    </h2>
                  </div>

                  {/* Architecture Callout */}
                  <div
                    style={{
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                      borderRadius: '16px',
                      padding: '20px',
                      display: 'flex',
                      gap: '14px',
                      alignItems: 'flex-start',
                      marginBottom: '14px',
                    }}
                  >
                    <Database size={22} weight="bold" color="#0D9488" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ fontSize: '14px', color: '#334155', lineHeight: 1.6 }}>
                      <strong>{isVi ? 'Ranh giới phân tách dữ liệu tuyệt đối (Zero-leakage):' : 'Zero-leakage Architectural Isolation:'}</strong>{' '}
                      {isVi
                        ? 'Mọi bảng dữ liệu và câu truy vấn trong hệ thống PostgreSQL đều bắt buộc định danh qua mã tổ chức (organizationId). Bất kỳ yêu cầu API nào không có thẩm quyền hợp lệ đều bị chặn ngay tại tầng ứng dụng (Application Middleware) trước khi tiếp cận cơ sở dữ liệu.'
                        : 'Every record and SQL query in our PostgreSQL database enforces mandatory organizationId scoping. Unauthorized cross-tenant API requests are rejected at the application middleware layer prior to database execution.'}
                    </div>
                  </div>

                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Điều này đảm bảo Studio A không bao giờ có thể xem hoặc vô tình nhận được bất kỳ dữ liệu hội viên hay tài chính nào của Studio B, kể cả khi cả hai đều sử dụng chung hạ tầng đám mây phân tán của STUVIN.'
                        : 'This architecture guarantees that Studio A can never access or receive member, scheduling, or revenue data belonging to Studio B under any circumstances.'}
                    </p>
                  </div>
                </section>

                {/* Section 5 */}
                <section id="section-5" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>05</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '5. Tiêu chuẩn An ninh & Mã hóa Hạ tầng' : '5. Security & Infrastructure Encryption'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'STUVIN áp dụng các tiêu chuẩn an toàn thông tin nghiêm ngặt bậc nhất hiện nay:'
                        : 'STUVIN deploys top-tier enterprise security controls to protect your data:'}
                    </p>
                    <ul style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px', margin: 0 }}>
                      <li>
                        <strong>{isVi ? 'Mã hóa đường truyền (In-Transit):' : 'Encryption In-Transit:'}</strong> {isVi ? '100% lưu lượng truy cập qua giao thức HTTPS bảo mật bằng TLS 1.3 và chứng chỉ SSL cao cấp.' : 'All data transmission runs exclusively over HTTPS enforced with TLS 1.3 and modern cipher suites.'}
                      </li>
                      <li>
                        <strong>{isVi ? 'Mã hóa lưu trữ (At-Rest):' : 'Encryption At-Rest:'}</strong> {isVi ? 'Cơ sở dữ liệu và bản sao lưu được mã hóa AES-256 trên cụm máy chủ đám mây chuẩn ISO 27001.' : 'Databases and snapshots are encrypted with AES-256 across ISO 27001 certified cloud infrastructure.'}
                      </li>
                      <li>
                        <strong>{isVi ? 'Giám sát & Phòng thủ 24/7:' : 'Continuous Threat Defense:'}</strong> {isVi ? 'Hệ thống WAF (Web Application Firewall) và cơ chế Rate Limiting tự động vô hiệu hóa các cuộc tấn công DDoS, SQL Injection và Brute-force.' : 'Enterprise Web Application Firewalls and automated rate-limiting mitigate DDoS, SQL injection, and automated credential stuffing.'}
                      </li>
                    </ul>
                  </div>
                </section>

                {/* Section 6 */}
                <section id="section-6" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>06</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '6. Chia sẻ Dữ liệu với Bên Thứ ba' : '6. Third-Party Data Sharing Policy'}
                    </h2>
                  </div>

                  {/* No-Sale Callout */}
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
                    <EyeSlash size={22} weight="fill" color="#0D9488" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ fontSize: '14px', color: '#0F766E', lineHeight: 1.6 }}>
                      <strong>{isVi ? 'Tuyệt đối không thương mại hóa dữ liệu khách hàng:' : 'No Commercialization or Sale of Customer Data:'}</strong>{' '}
                      {isVi
                        ? 'STUVIN cam kết không bán, không cho thuê và không chia sẻ dữ liệu hội viên hoặc doanh thu của bạn cho bất kỳ nhà quảng cáo, môi giới dữ liệu hoặc đối thủ cạnh tranh nào.'
                        : 'STUVIN strictly never sells, leases, or trades your member lists or revenue metrics to third-party ad networks, data brokers, or competitor studios.'}
                    </div>
                  </div>

                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Dữ liệu chỉ được truyền tải có giới hạn tới các đối tác hạ tầng thiết yếu mà Studio chủ động kích hoạt cấu hình, ví dụ: Cổng thanh toán VietQR / Ngân hàng thụ hưởng để sinh mã chuyển khoản chính xác, hoặc Zalo ZNS để gửi thông báo lịch tập tới hội viên.'
                        : 'Data transmission is strictly confined to essential functional integrations explicitly enabled by your studio (e.g. VietQR banking partners for dynamic payment QR generation, or Zalo ZNS for delivery of class notifications).'}
                    </p>
                  </div>
                </section>

                {/* Section 7 */}
                <section id="section-7" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>07</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '7. Thời hạn Lưu trữ & Xóa Dữ liệu' : '7. Data Retention & Deletion'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Dữ liệu được lưu trữ trong suốt thời gian tài khoản studio hoạt động trên nền tảng. Khi bạn yêu cầu đóng tài khoản hoặc chấm dứt hợp đồng, hệ thống duy trì thời gian đệm 30 ngày để studio xuất toàn bộ dữ liệu dự phòng. Sau thời hạn 30 ngày, mọi thông tin cá nhân và dữ liệu liên quan sẽ được xóa vĩnh viễn (Hard Delete) khỏi máy chủ sản xuất và các tệp sao lưu theo chu kỳ tự động.'
                        : 'Records are retained for the duration of your active studio contract. Upon an account closure request, we maintain a 30-day grace period to allow full export. Afterwards, personal and operational data is permanently erased (hard deleted) across production servers and rotating backups.'}
                    </p>
                  </div>
                </section>

                {/* Section 8 */}
                <section id="section-8" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>08</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '8. Quyền của Chủ thể Dữ liệu theo Pháp luật' : '8. Your Data Protection Rights'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'Theo quy định tại Nghị định 13/2023/NĐ-CP, bạn và học viên của phòng tập có đầy đủ các quyền hợp pháp sau:'
                        : 'Under Decree 13/2023/ND-CP and international privacy laws, you and your registered studio members retain the following fundamental rights:'}
                    </p>
                    <ul style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px', margin: 0 }}>
                      <li>
                        <strong>{isVi ? 'Quyền được biết & tra cứu:' : 'Right to Access:'}</strong> {isVi ? 'Tra cứu toàn bộ thông tin cá nhân và lịch sử lớp học được lưu trữ trên tài khoản.' : 'Review all recorded personal profile details and booking histories stored in your portal.'}
                      </li>
                      <li>
                        <strong>{isVi ? 'Quyền chỉnh sửa:' : 'Right to Rectify:'}</strong> {isVi ? 'Yêu cầu cập nhật, chỉnh sửa thông tin chưa chính xác trực tiếp trên giao diện quản lý.' : 'Update inaccurate or outdated information directly via self-serve account settings.'}
                      </li>
                      <li>
                        <strong>{isVi ? 'Quyền kết xuất (Data Portability):' : 'Right to Data Portability:'}</strong> {isVi ? 'Trích xuất toàn bộ dữ liệu kinh doanh của studio dưới định dạng chuẩn CSV/Excel bất kỳ lúc nào.' : 'Export your complete operational records into standard CSV/Excel format without technical lock-in.'}
                      </li>
                      <li>
                        <strong>{isVi ? 'Quyền yêu cầu xóa bỏ (Right to be Forgotten):' : 'Right to Erasure:'}</strong> {isVi ? 'Yêu cầu xóa tài khoản và dữ liệu cá nhân khi không còn nhu cầu sử dụng dịch vụ.' : 'Request permanent erasure of personal records when discontinuing service.'}
                      </li>
                    </ul>
                  </div>
                </section>

                {/* Section 9 */}
                <section id="section-9" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>09</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '9. Cập nhật & Thông báo Thay đổi Chính sách' : '9. Policy Updates & Notifications'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <p>
                      {isVi
                        ? 'STUVIN có thể định kỳ cập nhật Chính sách Bảo mật này để phản ánh những cải tiến trong công nghệ hoặc các thay đổi về mặt quy định pháp luật. Khi có sửa đổi quan trọng, chúng tôi sẽ đăng thông báo nổi bật trên trang chủ và gửi email trực tiếp tới Quản trị viên của Studio ít nhất 15 ngày trước khi chính sách mới có hiệu lực.'
                        : 'We may periodically update this policy to reflect product improvements or statutory changes. Material updates will be communicated through prominent dashboard notices and direct emails to studio administrators at least 15 days prior to taking effect.'}
                    </p>
                  </div>
                </section>

                {/* Section 10 */}
                <section id="section-10" style={{ scrollMarginTop: '120px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '2px 8px', borderRadius: '6px' }}>10</span>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      {isVi ? '10. Cán bộ Phụ trách Bảo vệ Dữ liệu (DPO)' : '10. Data Protection Officer (DPO) Contact'}
                    </h2>
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', lineHeight: 1.7, color: '#334155', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <p>
                      {isVi
                        ? 'Mọi yêu cầu thực thi quyền đối với dữ liệu, phản ánh về bảo mật hoặc cần xác minh việc tuân thủ Nghị định 13, xin vui lòng gửi trực tiếp về Bộ phận Bảo vệ Dữ liệu của STUVIN:'
                        : 'For data subject rights requests, security disclosures, or compliance verification regarding personal data processing, please contact our Data Protection Team directly:'}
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
                        <strong>{isVi ? 'Bộ phận tiếp nhận:' : 'Designated Team:'}</strong> STUVIN Data Protection & Privacy Office
                      </div>
                      <div>
                        <strong>Email DPO:</strong> <a href="mailto:privacy@stuvin.com" style={{ color: '#0D9488', textDecoration: 'none', fontWeight: 600 }}>privacy@stuvin.com</a>
                      </div>
                      <div>
                        <strong>Email An ninh mạng:</strong> <a href="mailto:security@stuvin.com" style={{ color: '#0D9488', textDecoration: 'none', fontWeight: 600 }}>security@stuvin.com</a>
                      </div>
                      <div>
                        <strong>Hotline hỗ trợ:</strong> 1900 888 626 (8:30 - 18:00, Thứ 2 - Thứ 7)
                      </div>
                      <div>
                        <strong>{isVi ? 'Trụ sở chính:' : 'Corporate Office:'}</strong> {isVi ? 'Tầng 6, STUVIN Tech Tower, Ba Đình, Hà Nội, Việt Nam' : '6th Floor, STUVIN Tech Tower, Ba Dinh District, Hanoi, Vietnam'}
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
