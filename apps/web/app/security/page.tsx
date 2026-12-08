import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale } from 'next-intl/server'
import { ArrowLeft, Clock, EnvelopeSimple, LockKey, ShieldCheck, WarningCircle } from '@phosphor-icons/react/dist/ssr'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { getOpenSourceConfig } from '@/lib/open-source'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return {
    title: isVi
      ? 'Chính Sách Bảo Mật & Báo Cáo Lỗ Hổng | STUVIN'
      : 'Security Policy & Vulnerability Disclosure | STUVIN',
    description: isVi
      ? 'Chính sách bảo mật, kiến trúc PostgreSQL FORCE RLS và quy trình báo cáo lỗ hổng có trách nhiệm của STUVIN qua security@stuvin.com.'
      : 'STUVIN security architecture, PostgreSQL FORCE RLS isolation, and responsible vulnerability disclosure policy via security@stuvin.com.',
  }
}

export default async function SecurityPage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  const config = getOpenSourceConfig()

  const scopes = isVi
    ? [
        {
          title: 'Cô lập Multi-Tenant & FORCE RLS',
          desc: 'Bất kỳ khả năng nào cho phép một Studio hoặc người dùng đọc/ghi dữ liệu vượt ranh giới organizationId hoặc vượt qua PostgreSQL FORCE ROW LEVEL SECURITY.',
        },
        {
          title: 'Xác thực, Phiên đăng nhập & 2FA',
          desc: 'Lỗi chuyển giao phiên Better Auth, cưỡng chế token impersonation (OBSERVE vs ACT), rò rỉ token đặt lại mật khẩu hoặc leo thang đặc quyền RBAC.',
        },
        {
          title: 'Toàn vẹn Thanh toán & Sổ cái tài chính',
          desc: 'Vượt qua kiểm tra chữ ký Webhook (Stripe, PayPal, Polar, SePay, VNPay), giả mạo số tiền/tiền tệ hoặc race condition trong thanh toán/hoàn tiền.',
        },
        {
          title: 'XSS, CSRF & Bảo vệ Ingress',
          desc: 'Vượt qua bộ lọc làm sạch HTML (sanitize-html), header CSP hoặc xác thực proxy tin cậy (X-STUVIN-Proxy-Secret).',
        },
      ]
    : [
        {
          title: 'Multi-Tenant Isolation & FORCE RLS',
          desc: 'Any ability for one Studio or user to read or mutate another Studio’s data across organizationId boundaries or PostgreSQL FORCE ROW LEVEL SECURITY.',
        },
        {
          title: 'Authentication, Sessions & 2FA',
          desc: 'Better Auth session handoff flaws, impersonation token enforcement (OBSERVE vs ACT), password reset leakage, or RBAC privilege escalation.',
        },
        {
          title: 'Payment & Financial Ledger Integrity',
          desc: 'Webhook signature verification bypass (Stripe, PayPal, Polar, SePay, VNPay), amount/currency tampering, or checkout/refund race conditions.',
        },
        {
          title: 'XSS, CSRF & Ingress Hardening',
          desc: 'Bypassing HTML sanitizers, CSP headers, or trusted proxy header validation (X-STUVIN-Proxy-Secret).',
        },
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

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#2DD4BF', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '12px' }}>
            <ShieldCheck size={16} weight="bold" />
            <span>{isVi ? 'Bảo mật & Báo cáo có trách nhiệm' : 'Security & Responsible Disclosure'}</span>
          </div>

          <h1 style={{ fontFamily: 'var(--font-manrope)', fontSize: 'clamp(32px, 4.5vw, 48px)', fontWeight: 800, margin: '0 0 16px 0', letterSpacing: '-0.03em' }}>
            {isVi ? 'Chính sách Bảo mật STUVIN' : 'STUVIN Security Policy'}
          </h1>

          <p style={{ fontSize: '16.5px', lineHeight: 1.65, color: 'rgba(241, 245, 249, 0.78)', margin: 0 }}>
            {isVi
              ? 'Đội ngũ STUVIN và cộng đồng mã nguồn mở đặt an toàn dữ liệu Studio lên hàng đầu. Chúng tôi trân trọng mọi báo cáo lỗ hổng bảo mật có trách nhiệm.'
              : 'The STUVIN team and open-source community take studio data security seriously. We appreciate responsible disclosure of any security vulnerabilities.'}
          </p>
        </div>
      </section>

      <main style={{ backgroundColor: '#FFFFFF', color: '#0F172A', padding: '64px 24px 96px' }}>
        <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '32px' }}>
          {/* Warning Callout */}
          <div
            style={{
              padding: '24px 28px',
              borderRadius: '18px',
              backgroundColor: '#FEF2F2',
              border: '1px solid #FECACA',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '14px',
            }}
          >
            <WarningCircle size={24} weight="fill" color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 800, color: '#991B1B', marginBottom: '6px' }}>
                {isVi ? 'Không báo cáo lỗ hổng qua GitHub Issue công khai' : 'Do NOT disclose vulnerabilities in public GitHub Issues'}
              </div>
              <p style={{ fontSize: '14px', color: '#7F1D1D', lineHeight: 1.6, margin: '0 0 14px 0' }}>
                {isVi
                  ? 'Để bảo vệ các Studio đang vận hành trên STUVIN Cloud và STUVIN Community, vui lòng gửi báo cáo riêng tư trực tiếp tới nhóm bảo mật của STUVIN kèm bước tái hiện (PoC) và đường dẫn tệp/endpoint bị ảnh hưởng.'
                  : 'To protect studios running STUVIN Cloud and STUVIN Community, please send findings privately with reproduction steps and affected files/endpoints directly to our security team.'}
              </p>
              <a
                href="mailto:security@stuvin.com"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '9px 18px',
                  borderRadius: '9999px',
                  backgroundColor: '#991B1B',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                <EnvelopeSimple size={16} weight="bold" />
                <span>security@stuvin.com</span>
              </a>
            </div>
          </div>

          {/* SLA Timeline */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
            {[
              {
                label: isVi ? 'Xác nhận tiếp nhận' : 'Acknowledgment',
                value: isVi ? 'Trong 48 giờ' : 'Within 48 hours',
              },
              {
                label: isVi ? 'Phân tích & Đánh giá' : 'Triage & Assessment',
                value: isVi ? 'Trong 5 ngày làm việc' : 'Within 5 business days',
              },
              {
                label: isVi ? 'Vá lỗi & Công bố' : 'Remediation & Advisory',
                value: isVi ? 'Phối hợp công bố sau khi vá' : 'Coordinated post-patch advisory',
              },
            ].map((sla) => (
              <div key={sla.label} style={{ padding: '22px', borderRadius: '16px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                <Clock size={18} weight="bold" color="#0D9488" style={{ marginBottom: '10px' }} />
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>{sla.label}</div>
                <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>{sla.value}</div>
              </div>
            ))}
          </div>

          {/* Priority Security Scope */}
          <div>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '26px', fontWeight: 800, margin: '0 0 18px 0' }}>
              {isVi ? 'Phạm vi bảo mật ưu tiên' : 'Priority Security Scope'}
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
              {scopes.map((scope) => (
                <div key={scope.title} style={{ padding: '24px', borderRadius: '18px', border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                    <LockKey size={18} weight="bold" color="#0D9488" />
                    <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16.5px', fontWeight: 800, margin: 0 }}>
                      {scope.title}
                    </h3>
                  </div>
                  <p style={{ fontSize: '13.5px', color: '#475569', lineHeight: 1.6, margin: 0 }}>{scope.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div style={{ fontSize: '13.5px', color: '#64748B' }}>
            {isVi ? 'Xem bản đầy đủ trên GitHub: ' : 'Read the full policy on GitHub: '}
            <a href={config.securityUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#0D9488', fontWeight: 700, textDecoration: 'none' }}>
              SECURITY.md →
            </a>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  )
}
