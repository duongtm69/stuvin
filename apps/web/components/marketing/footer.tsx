'use client'

import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import { getDocsLink, getOpenSourceConfig } from '@/lib/open-source'

export function PublicFooter() {
  const t = useTranslations('marketing.footer')
  const locale = useLocale()
  const osConfig = getOpenSourceConfig()
  const docsHomeHref = getDocsLink('/')
  const docsSelfHostHref = getDocsLink('/self-hosting/docker')

  const col1Links = [
    { label: locale === 'vi' ? 'Yoga & Thiền định' : 'Yoga & Wellness', href: '/studios/yoga-studio-software' },
    { label: locale === 'vi' ? 'Pilates & Reformer' : 'Pilates & Reformer', href: '/studios/pilates-studio-software' },
    { label: locale === 'vi' ? 'Dance & Múa cột' : 'Dance & Aerial Studios', href: '/studios/dance-studio-software' },
    { label: locale === 'vi' ? 'Đạp xe trong nhà' : 'Indoor Cycling', href: '/studios/spin-studio-software' },
    { label: locale === 'vi' ? 'Barre & Vận động' : 'Barre & Movement', href: '/studios/barre-studio-software' },
    { label: locale === 'vi' ? 'Boxing & Võ thuật' : 'Boxing & Martial Arts', href: '/studios/boxing-studio-software' },
    { label: locale === 'vi' ? 'Bootcamp & Thể lực HIIT' : 'Bootcamp & HIIT', href: '/studios/bootcamp-studio-software' },
    { label: locale === 'vi' ? 'Phòng tập Fitness & Gym' : 'Fitness Studios', href: '/studios/fitness-studio-software' },
    { label: locale === 'vi' ? 'Studio PT & Kèm nhóm nhỏ' : 'PT & Semi-Private Studios', href: '/studios/pt-studio-software' },
    { label: locale === 'vi' ? 'Chuỗi Studio & Nhượng quyền' : 'Multi-location & Franchise', href: '/studios/multilocations-franchises' },
  ]

  const col2Links = [
    { label: locale === 'vi' ? 'Lịch học & Đặt chỗ' : 'Scheduling & Booking', href: '/features/class-scheduling-booking' },
    { label: locale === 'vi' ? 'Điểm danh & Check-in' : 'Attendance & Check-in', href: '/features/attendance-checkin' },
    { label: locale === 'vi' ? 'Hội viên & Gói tập' : 'Memberships & Packages', href: '/features/membership-management' },
    { label: locale === 'vi' ? 'Quản lý học viên & CRM' : 'Members & CRM', href: '/features/audience-advanced-marketing' },
    { label: locale === 'vi' ? 'Thanh toán & Hóa đơn' : 'Payments & Billing', href: '/features/payments' },
    { label: locale === 'vi' ? 'Nhân sự & Tính lương' : 'Team & Payroll', href: '/features/team-payroll' },
    { label: locale === 'vi' ? 'Marketing & Tương tác' : 'Marketing & Engagement', href: '/features/marketing' },
    { label: locale === 'vi' ? 'Tự động hóa & Quy trình' : 'Automations & Workflows', href: '/features/automations' },
    { label: locale === 'vi' ? 'Báo cáo & Phân tích' : 'Reports & Analytics', href: '/features/performance-dashboard' },
    { label: locale === 'vi' ? 'Ứng dụng thương hiệu riêng' : 'Branded Member App', href: '/features/branded-app' },
    { label: locale === 'vi' ? 'Bán lẻ tại quầy' : 'Studio Sales', href: '/features/sales' },
    { label: locale === 'vi' ? 'Tích hợp hệ thống' : 'Integrations', href: '/features/integrations' },
    { label: 'STUVIN API', href: '/developers' },
  ]

  const col3Links = [
    { label: locale === 'vi' ? 'Về chúng tôi' : 'About us', href: '/about' },
    { label: locale === 'vi' ? 'Giới thiệu khách hàng' : 'Refer a customer', href: '/referral' },
    { label: locale === 'vi' ? 'Tuyển dụng' : 'Careers', href: '/careers' },
    { label: locale === 'vi' ? 'Liên hệ' : 'Contact us', href: '/contact' },
    { label: locale === 'vi' ? 'Truyền thông / Báo chí' : 'Press Room', href: '/press' },
  ]

  const col4Links: Array<{ label: string; href: string; external?: boolean }> = [
    { label: 'STUVIN Open Source', href: '/open-source' },
    { label: locale === 'vi' ? 'Tài liệu kỹ thuật (Docs)' : 'Documentation', href: docsHomeHref, external: docsHomeHref.startsWith('http') },
    { label: locale === 'vi' ? 'Hướng dẫn Self-Host' : 'Self-Hosting Guide', href: docsSelfHostHref, external: docsSelfHostHref.startsWith('http') },
    { label: locale === 'vi' ? 'Giấy phép (AGPL-3.0)' : 'Licensing (AGPL-3.0)', href: '/open-source/licensing' },
    { label: locale === 'vi' ? 'Chính sách bảo mật' : 'Security Policy', href: '/security' },
    { label: 'GitHub', href: osConfig.repoUrl, external: true },
    { label: locale === 'vi' ? 'Câu chuyện khách hàng' : 'Customer Stories', href: '/customer-stories' },
    { label: 'Blog', href: '/blog' },
    { label: locale === 'vi' ? 'Hướng dẫn & Công cụ' : 'Guides & Tools', href: '/blog/category/guides-tools' },
  ]

  return (
    <footer
      style={{
        backgroundColor: '#0F172A',
        color: 'white',
        padding: '0 24px 18px',
        fontFamily: 'var(--font-inter)',
        position: 'relative',
        zIndex: 2,
        width: '100%',
      }}
    >
      <div
        style={{
          maxWidth: '1280px',
          margin: '0 auto',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          paddingTop: '28px',
        }}
      >
        {/* Top Flex Layout: Brand on Left, 4 Columns on Right */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '32px',
            marginBottom: '20px',
          }}
        >
          {/* Left Column: Brand Info & Tagline */}
          <div style={{ maxWidth: '320px', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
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
                  boxShadow: '0 3px 10px rgba(0,0,0,0.3)',
                  flexShrink: 0,
                }}
              >
                <img
                  src="/logo-icon.png"
                  alt="STUVIN"
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                />
              </div>
              <span
                style={{
                  fontSize: '26px',
                  fontFamily: 'var(--font-manrope)',
                  fontWeight: 800,
                  color: 'white',
                  letterSpacing: '-0.02em',
                }}
              >
                STUVIN
              </span>
            </div>

            <p
              style={{
                fontSize: '16px',
                color: 'rgba(255, 255, 255, 0.72)',
                lineHeight: 1.5,
                margin: 0,
                fontFamily: 'var(--font-inter)',
                fontWeight: 450,
              }}
            >
              {t('tagline')}
            </p>
          </div>

          {/* Right Area: 4 Navigation Columns Grid */}
          <div
            className="footer-nav-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(130px, 1fr))',
              gap: '32px',
              flexGrow: 1,
              maxWidth: '860px',
            }}
          >
            {/* Column 1: Made for */}
            <div>
              <h4
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#FFFFFF',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  marginBottom: '10px',
                }}
              >
                {locale === 'vi' ? 'Giải pháp' : 'Made for'}
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12.5px' }}>
                {col1Links.map((item) => (
                  <Link
                    key={item.label}
                    href={item.href}
                    style={{
                      color: 'rgba(255, 255, 255, 0.65)',
                      textDecoration: 'none',
                      transition: 'color 150ms ease',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = '#2DD4BF')}
                    onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.65)')}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            {/* Column 2: Features */}
            <div>
              <h4
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#FFFFFF',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  marginBottom: '10px',
                }}
              >
                {locale === 'vi' ? 'Tính năng' : 'Features'}
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12.5px' }}>
                {col2Links.map((item) => (
                  <Link
                    key={item.label}
                    href={item.href}
                    style={{
                      color: 'rgba(255, 255, 255, 0.65)',
                      textDecoration: 'none',
                      transition: 'color 150ms ease',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = '#2DD4BF')}
                    onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.65)')}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            {/* Column 3: Company */}
            <div>
              <h4
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#FFFFFF',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  marginBottom: '10px',
                }}
              >
                {locale === 'vi' ? 'Công ty' : 'Company'}
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12.5px' }}>
                {col3Links.map((item) => (
                  <Link
                    key={item.label}
                    href={item.href}
                    style={{
                      color: 'rgba(255, 255, 255, 0.65)',
                      textDecoration: 'none',
                      transition: 'color 150ms ease',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = '#2DD4BF')}
                    onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.65)')}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            {/* Column 4: Resources */}
            <div>
              <h4
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#FFFFFF',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  marginBottom: '10px',
                }}
              >
                {locale === 'vi' ? 'Tài nguyên' : 'Resources'}
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12.5px' }}>
                {col4Links.map((item) =>
                  item.external ? (
                    <a
                      key={item.label}
                      href={item.href}
                      target={item.href.includes('github.com') ? '_blank' : undefined}
                      rel={item.href.includes('github.com') ? 'noopener noreferrer' : undefined}
                      style={{
                        color: 'rgba(255, 255, 255, 0.65)',
                        textDecoration: 'none',
                        transition: 'color 150ms ease',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.color = '#2DD4BF')}
                      onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.65)')}
                    >
                      {item.label}
                    </a>
                  ) : (
                    <Link
                      key={item.label}
                      href={item.href}
                      style={{
                        color: 'rgba(255, 255, 255, 0.65)',
                        textDecoration: 'none',
                        transition: 'color 150ms ease',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.color = '#2DD4BF')}
                      onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.65)')}
                    >
                      {item.label}
                    </Link>
                  ),
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div
          style={{
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            paddingTop: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '16px',
          }}
        >
          {/* Left: Copyright & Legal */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flexWrap: 'wrap', fontSize: '13px', color: 'rgba(255, 255, 255, 0.5)' }}>
            <span>{locale === 'vi' ? '© 2026 STUVIN. Tất cả các quyền được bảo lưu.' : '© 2026 STUVIN. All rights reserved.'}</span>
            <Link
              href="/privacy"
              style={{
                color: 'rgba(255, 255, 255, 0.6)',
                textDecoration: 'none',
                transition: 'color 150ms ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = '#FFFFFF')}
              onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.6)')}
            >
              {locale === 'vi' ? 'Bảo mật' : 'Privacy Policy'}
            </Link>
            <Link
              href="/terms"
              style={{
                color: 'rgba(255, 255, 255, 0.6)',
                textDecoration: 'none',
                transition: 'color 150ms ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = '#FFFFFF')}
              onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255, 255, 255, 0.6)')}
            >
              {locale === 'vi' ? 'Điều khoản dịch vụ' : 'Terms of Service'}
            </Link>
          </div>

          {/* Right: Social Media & GitHub Icons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            {/* GitHub */}
            <a
              href={osConfig.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`GitHub (${osConfig.repo})`}
              aria-label="GitHub"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                color: 'rgba(255, 255, 255, 0.75)',
                transition: 'all 150ms ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(45, 212, 191, 0.15)'
                e.currentTarget.style.color = '#2DD4BF'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                e.currentTarget.style.color = 'rgba(255, 255, 255, 0.75)'
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 0.297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
              </svg>
            </a>
            {/* Facebook */}
            <a
              href="https://www.facebook.com/stuvinapp/"
              target="_blank"
              rel="noopener noreferrer"
              title="Facebook"
              aria-label="Facebook"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                color: 'rgba(255, 255, 255, 0.75)',
                transition: 'all 150ms ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(45, 212, 191, 0.15)'
                e.currentTarget.style.color = '#2DD4BF'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                e.currentTarget.style.color = 'rgba(255, 255, 255, 0.75)'
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
              </svg>
            </a>

            {/* Instagram */}
            <a
              href="https://www.instagram.com/stuvinapp/"
              target="_blank"
              rel="noopener noreferrer"
              title="Instagram"
              aria-label="Instagram"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                color: 'rgba(255, 255, 255, 0.75)',
                transition: 'all 150ms ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(45, 212, 191, 0.15)'
                e.currentTarget.style.color = '#2DD4BF'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                e.currentTarget.style.color = 'rgba(255, 255, 255, 0.75)'
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
              </svg>
            </a>

            {/* YouTube */}
            <a
              href="https://www.youtube.com/@stuvinapp"
              target="_blank"
              rel="noopener noreferrer"
              title="YouTube"
              aria-label="YouTube"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                color: 'rgba(255, 255, 255, 0.75)',
                transition: 'all 150ms ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(45, 212, 191, 0.15)'
                e.currentTarget.style.color = '#2DD4BF'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                e.currentTarget.style.color = 'rgba(255, 255, 255, 0.75)'
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
              </svg>
            </a>

            {/* LinkedIn */}
            <a
              href="https://www.linkedin.com/company/stuvin"
              target="_blank"
              rel="noopener noreferrer"
              title="LinkedIn"
              aria-label="LinkedIn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                color: 'rgba(255, 255, 255, 0.75)',
                transition: 'all 150ms ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(45, 212, 191, 0.15)'
                e.currentTarget.style.color = '#2DD4BF'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
                e.currentTarget.style.color = 'rgba(255, 255, 255, 0.75)'
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
              </svg>
            </a>
          </div>
        </div>
      </div>

      <style jsx global>{`
        @media (max-width: 860px) {
          .footer-nav-grid {
            grid-template-columns: repeat(2, 1fr) !important;
            gap: 28px !important;
          }
        }
        @media (max-width: 500px) {
          .footer-nav-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </footer>
  )
}
