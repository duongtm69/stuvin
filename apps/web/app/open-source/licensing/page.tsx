import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale } from 'next-intl/server'
import { ArrowLeft, CheckCircle, EnvelopeSimple, Scales, ShieldWarning } from '@phosphor-icons/react/dist/ssr'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { getOpenSourceConfig } from '@/lib/open-source'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return {
    title: isVi
      ? 'Giấy Phép Mã Nguồn Mở (AGPL-3.0) & Commercial License | STUVIN'
      : 'Open Source (AGPL-3.0) & Commercial Licensing | STUVIN',
    description: isVi
      ? 'Tìm hiểu mô hình cấp phép kép của STUVIN: AGPL-3.0 cho STUVIN Community Edition, giấy phép thương mại STUVIN Cloud, chính sách nhãn hiệu và CLA.'
      : 'Understand STUVIN dual-licensing: AGPL-3.0 for STUVIN Community Edition, Commercial License & STUVIN Cloud terms, trademark notice, and CLA.',
  }
}

export default async function OpenSourceLicensingPage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  const config = getOpenSourceConfig()

  const agplPermissions = isVi
    ? [
        'Tải xuống, tự triển khai (Self-Host) và vận hành STUVIN Community Edition (STUVIN_EDITION=community) cho 1 Studio với 100% tính năng quản trị được mở khóa.',
        'Kiểm tra mã nguồn, tùy chỉnh cho nhu cầu nội bộ và gửi Pull Request đóng góp lại cho STUVIN.',
        'Giữ nguyên thông báo bản quyền STUVIN và nhãn hiển thị "Powered by STUVIN".',
        'Công khai toàn bộ mã nguồn đã sửa đổi dưới giấy phép AGPL-3.0 nếu bạn vận hành bản sửa đổi qua mạng cho người dùng bên thứ ba.',
      ]
    : [
        'Download, self-host, and operate STUVIN Community Edition (STUVIN_EDITION=community) for 1 Studio with 100% of Studio operational features unlocked.',
        'Inspect source code, customize for your studio, and contribute improvements back to STUVIN via Pull Requests.',
        'Preserve all STUVIN copyright notices and "Powered by STUVIN" attribution intact.',
        'Release modified source code under AGPL-3.0 whenever you run a modified version over a network for third-party users.',
      ]

  const commercialRequirements = isVi
    ? [
        'Vận hành dịch vụ Multi-Studio / Managed SaaS Hosting cho nhiều phòng tập hoặc khách hàng thương mại mà không công khai toàn bộ mã nguồn sửa đổi dưới AGPL-3.0.',
        'Gỡ bỏ, che khuất hoặc thay thế nhãn "Powered by STUVIN" và nhận diện thương hiệu STUVIN (White-label) trên trang đặt lịch, Customer Portal hoặc email.',
        'Tích hợp hoặc phân phối STUVIN bên trong phần mềm thương mại đóng mã nguồn mà không tuân thủ nghĩa vụ copyleft của AGPL-3.0.',
      ]
    : [
        'Operate Multi-Studio or Managed SaaS Hosting for multiple studios or commercial third-party clients without releasing all platform modifications under AGPL-3.0.',
        'Remove, obscure, or replace "Powered by STUVIN" branding or STUVIN trademarks in booking pages, portals, or transactional emails (White-label).',
        'Distribute or embed STUVIN inside closed-source proprietary commercial software without AGPL-3.0 copyleft obligations.',
      ]

  return (
    <div style={{ backgroundColor: '#0F172A', minHeight: '100vh', color: '#F8FAFC' }}>
      <PublicNavbar />

      <section
        style={{
          background: 'linear-gradient(180deg, #1E1B4B 0%, #0F172A 100%)',
          padding: '140px 24px 64px',
        }}
      >
        <div style={{ maxWidth: '880px', margin: '0 auto' }}>
          <Link
            href="/open-source"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              color: '#5EEAD4',
              fontSize: '13.5px',
              fontWeight: 600,
              textDecoration: 'none',
              marginBottom: '20px',
            }}
          >
            <ArrowLeft size={15} weight="bold" />
            <span>{isVi ? 'Quay lại STUVIN Open Source' : 'Back to STUVIN Open Source'}</span>
          </Link>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#2DD4BF', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '12px' }}>
            <Scales size={16} weight="bold" />
            <span>Dual-Licensing Model</span>
          </div>

          <h1 style={{ fontFamily: 'var(--font-manrope)', fontSize: 'clamp(32px, 4.5vw, 48px)', fontWeight: 800, margin: '0 0 16px 0', letterSpacing: '-0.03em' }}>
            {isVi ? 'Giấy phép STUVIN (AGPL-3.0 & Commercial)' : 'STUVIN Licensing (AGPL-3.0 & Commercial)'}
          </h1>

          <p style={{ fontSize: '16.5px', lineHeight: 1.65, color: 'rgba(241, 245, 249, 0.78)', margin: 0 }}>
            {isVi
              ? 'STUVIN áp dụng mô hình cấp phép kép minh bạch: miễn phí mã nguồn mở AGPL-3.0 cho từng Studio tự triển khai và giấy phép thương mại cho STUVIN Cloud, chuỗi đa chi nhánh & đối tác OEM.'
              : 'STUVIN uses a clear dual-licensing model: AGPL-3.0 open source for single-studio self-hosting, alongside Commercial Licensing and STUVIN Cloud for multi-studio SaaS, White-label, and enterprise OEM use.'}
          </p>
        </div>
      </section>

      <main style={{ backgroundColor: '#FFFFFF', color: '#0F172A', padding: '64px 24px 96px' }}>
        <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '36px' }}>
          {/* Section A: AGPL-3.0 */}
          <div style={{ padding: '32px', borderRadius: '20px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '24px', fontWeight: 800, margin: '0 0 12px 0' }}>
              {isVi ? '1. Mã nguồn mở — STUVIN Community Edition (AGPL-3.0)' : '1. Open Source — STUVIN Community Edition (AGPL-3.0)'}
            </h2>
            <p style={{ fontSize: '14.5px', color: '#475569', lineHeight: 1.65, margin: '0 0 18px 0' }}>
              {isVi
                ? 'Kho mã nguồn công khai của STUVIN được phát hành theo giấy phép GNU Affero General Public License v3.0 (AGPL-3.0).'
                : 'The public STUVIN repository is licensed under the GNU Affero General Public License version 3.0 (AGPL-3.0).'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '20px' }}>
              {agplPermissions.map((item) => (
                <div key={item} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', fontSize: '14.5px', color: '#1E293B', lineHeight: 1.6 }}>
                  <CheckCircle size={18} weight="fill" color="#0D9488" style={{ flexShrink: 0, marginTop: '3px' }} />
                  <span>{item}</span>
                </div>
              ))}
            </div>
            <a
              href={config.licenseUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ fontSize: '13.5px', fontWeight: 700, color: '#0D9488', textDecoration: 'none' }}
            >
              {isVi ? 'Đọc toàn văn tệp LICENSE trên GitHub →' : 'Read full LICENSE text on GitHub →'}
            </a>
          </div>

          {/* Section B: Commercial License */}
          <div style={{ padding: '32px', borderRadius: '20px', backgroundColor: '#072018', color: '#F8FAFC', border: '1px solid rgba(45, 212, 191, 0.3)' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '24px', fontWeight: 800, margin: '0 0 12px 0', color: '#FFFFFF' }}>
              {isVi ? '2. Giấy phép Thương mại & STUVIN Cloud' : '2. Commercial License & STUVIN Cloud'}
            </h2>
            <p style={{ fontSize: '14.5px', color: 'rgba(241, 245, 249, 0.8)', lineHeight: 1.65, margin: '0 0 18px 0' }}>
              {isVi
                ? 'Bạn cần gói đăng ký STUVIN Cloud hoặc Giấy phép Thương mại riêng từ STUVIN trong các trường hợp sau:'
                : 'A Commercial License from STUVIN (or an active STUVIN Cloud subscription) is required if you wish to:'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '22px' }}>
              {commercialRequirements.map((item) => (
                <div key={item} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', fontSize: '14.5px', color: '#E2E8F0', lineHeight: 1.6 }}>
                  <ShieldWarning size={18} weight="fill" color="#2DD4BF" style={{ flexShrink: 0, marginTop: '3px' }} />
                  <span>{item}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
              <a
                href="mailto:legal@stuvin.com"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '10px 18px',
                  borderRadius: '9999px',
                  backgroundColor: '#2DD4BF',
                  color: '#071813',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  textDecoration: 'none',
                }}
              >
                <EnvelopeSimple size={16} weight="bold" />
                <span>legal@stuvin.com</span>
              </a>
              <a
                href="mailto:partners@stuvin.com"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '10px 18px',
                  borderRadius: '9999px',
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                <span>partners@stuvin.com</span>
              </a>
            </div>
          </div>

          {/* Section C: Trademark & CLA */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' }}>
            <div style={{ padding: '26px', borderRadius: '18px', border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF' }}>
              <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 800, margin: '0 0 10px 0' }}>
                {isVi ? '3. Quyền nhãn hiệu STUVIN' : '3. STUVIN Trademark Notice'}
              </h3>
              <p style={{ fontSize: '14px', color: '#475569', lineHeight: 1.65, margin: 0 }}>
                {isVi
                  ? 'Tên gọi "STUVIN" và logo STUVIN là nhãn hiệu thuộc quyền sở hữu của STUVIN. AGPL-3.0 không cấp quyền sử dụng tên hoặc logo STUVIN để quảng bá dịch vụ lưu trữ cạnh tranh. Trong mọi tài liệu và tích hợp chính thức, tên thương hiệu bắt buộc viết hoa toàn bộ là STUVIN.'
                  : '"STUVIN" and the STUVIN logo are trademarks of STUVIN. AGPL-3.0 does not grant permission to use the STUVIN name or logo to market competing hosted services. In all official documentation and integrations, the brand name must be capitalized as STUVIN.'}
              </p>
            </div>

            <div style={{ padding: '26px', borderRadius: '18px', border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF' }}>
              <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 800, margin: '0 0 10px 0' }}>
                {isVi ? '4. Thỏa thuận Đóng góp (CLA)' : '4. Contributor License Agreement (CLA)'}
              </h3>
              <p style={{ fontSize: '14px', color: '#475569', lineHeight: 1.65, margin: 0 }}>
                {isVi
                  ? 'Khi gửi Pull Request hoặc bản vá vào kho mã nguồn STUVIN, người đóng góp cấp cho STUVIN quyền sử dụng và phân phối đóng góp đó dưới cả giấy phép AGPL-3.0 lẫn điều khoản STUVIN Cloud thương mại.'
                  : 'By submitting a Pull Request or patch to STUVIN, contributors grant STUVIN a perpetual, worldwide, royalty-free license to distribute the contribution under both AGPL-3.0 and STUVIN Commercial License / STUVIN Cloud terms.'}
              </p>
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  )
}
