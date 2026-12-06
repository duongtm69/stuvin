'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Gear,
  CreditCard,
  Users,
  VideoCamera,
  Percent,
  PaintBrush,
  CurrencyCircleDollar,
  MapPin,
  EnvelopeSimple,
  SlidersHorizontal,
  ShieldCheck,
  Globe,
  Check,
  CaretDown,
  CaretUp,
  FileText,
  Question,
  CheckCircle,
} from '@phosphor-icons/react'

interface OnboardingStepItem {
  id: string
  title: string
  badge?: string
  icon: React.ElementType
  iconBg: string
  iconColor: string
  steps: Array<{
    number: number
    content: React.ReactNode
  }>
  callout?: string
  helpArticle?: {
    title: string
    link?: string
  }
}

function getOnboardingCards(isVi: boolean): OnboardingStepItem[] {
  return [
    {
      id: 'general-setup',
      title: isVi ? 'Thiết lập chung' : 'General set-up',
      badge: isVi ? 'Bắt đầu tại đây' : 'Start here',
      icon: Gear,
      iconBg: '#EEF2FF',
      iconColor: '#6366F1',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Vào mục <Link href="/settings" className="text-indigo-600 hover:underline font-semibold">Cài đặt</Link> ở góc dưới bên trái thanh menu.
            </span>
          ) : (
            <span>
              Go to <Link href="/settings" className="text-indigo-600 hover:underline font-semibold">Settings</Link> in the bottom left of your menu.
            </span>
          ),
        },
        {
          number: 2,
          content: isVi ? (
            <span>
              Trong mục <Link href="/settings" className="text-indigo-600 hover:underline font-semibold">Tài khoản của bạn → Chung</Link>, hãy kiểm tra từng danh sách chọn và công tắc, bắt đầu từ đơn vị tiền tệ và múi giờ.
            </span>
          ) : (
            <span>
              Under <Link href="/settings" className="text-indigo-600 hover:underline font-semibold">Your Account → General</Link> go over each drop-down and toggle starting with your currency and timezone.
            </span>
          ),
        },
      ],
      callout: isVi
        ? 'Nếu có bất kỳ thắc mắc nào phát sinh, chúng tôi sẽ cùng bạn rà soát trong buổi hướng dẫn triển khai.'
        : 'If any questions pop up we can go over these during our onboarding call.',
      helpArticle: {
        title: isVi ? 'Hướng dẫn khởi tạo cho quản trị viên' : 'Onboarding for admins',
        link: '/settings',
      },
    },
    {
      id: 'setup-payments',
      title: isVi ? 'Thiết lập thanh toán' : 'Set up payments',
      badge: isVi ? 'Bắt đầu tại đây' : 'Start here',
      icon: CreditCard,
      iconBg: '#EFF6FF',
      iconColor: '#3B82F6',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              STUVIN sử dụng SePay, VietQR &amp; Stripe để xử lý thanh toán. Vui lòng kết nối trong bảng điều khiển STUVIN tại mục <Link href="/settings?tab=payments" className="text-indigo-600 hover:underline font-semibold">Cài đặt → Thanh toán</Link>.
            </span>
          ) : (
            <span>
              STUVIN uses SePay, VietQR &amp; Stripe for payment processing. Please connect in your STUVIN dashboard under <Link href="/settings?tab=payments" className="text-indigo-600 hover:underline font-semibold">Settings → Payments</Link>.
            </span>
          ),
        },
        {
          number: 2,
          content: isVi ? (
            <span>
              Kết nối tài khoản ngân hàng hoặc tài khoản đơn vị chấp nhận thanh toán. Bạn có thể chuyển toàn bộ dữ liệu hiện có bao gồm thẻ khách hàng sang tài khoản mới.
            </span>
          ) : (
            <span>
              Connect your bank account or merchant account. You can transfer all of your existing data including customer cards into the new account.
            </span>
          ),
        },
        {
          number: 3,
          content: isVi ? (
            <span>
              Sau khi kết nối tài khoản, bạn có thể bật chuyển khoản ngân hàng trực tiếp qua VietQR cũng như thanh toán thẻ ghi nợ/tín dụng được hỗ trợ tại quốc gia của bạn.
            </span>
          ) : (
            <span>
              Once you connect your account, you will be able to turn on VietQR direct bank transfers and debit/credit card payments supported in your country.
            </span>
          ),
        },
      ],
      helpArticle: {
        title: isVi ? 'Kết nối thanh toán SePay & VietQR' : 'Connect SePay & VietQR Payments',
        link: '/settings?tab=payments',
      },
    },
    {
      id: 'staff-accounts',
      title: isVi ? 'Tạo tài khoản nhân sự' : 'Creating staff accounts',
      icon: Users,
      iconBg: '#F5F3FF',
      iconColor: '#8B5CF6',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Bạn có thể tạo <Link href="/team" className="text-indigo-600 hover:underline font-semibold">tài khoản nhân sự</Link> với các mức phân quyền khác nhau cho quản trị viên, quản lý, huấn luyện viên, đội ngũ marketing, v.v.
            </span>
          ) : (
            <span>
              You can create <Link href="/team" className="text-indigo-600 hover:underline font-semibold">staff accounts</Link> with different levels of access for your admins, managers, instructors, marketing team, etc.
            </span>
          ),
        },
        {
          number: 2,
          content: (
            <Link href="/team" className="text-indigo-600 hover:underline font-medium">
              {isVi ? 'Tạo tài khoản nhân sự →' : 'Create staff accounts →'}
            </Link>
          ),
        },
        {
          number: 3,
          content: (
            <Link href="/settings?tab=team" className="text-indigo-600 hover:underline font-medium">
              {isVi ? 'Tạo vai trò và quyền hạn tùy chỉnh →' : 'Create customized role permissions →'}
            </Link>
          ),
        },
        {
          number: 4,
          content: (
            <Link href="/team" className="text-indigo-600 hover:underline font-medium">
              {isVi ? 'Gửi lời mời đào tạo đến nhân sự →' : 'Send training invitations to your staff →'}
            </Link>
          ),
        },
      ],
      helpArticle: {
        title: isVi ? 'Vai trò và quyền hạn tùy chỉnh' : 'Custom roles and permissions',
        link: '/settings?tab=team',
      },
    },
    {
      id: 'connecting-zoom',
      title: isVi ? 'Kết nối Zoom & Video' : 'Connecting to Zoom & Video',
      icon: VideoCamera,
      iconBg: '#F0FDFA',
      iconColor: '#0D9488',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Bước này chỉ áp dụng nếu bạn cung cấp lớp học trực tuyến qua Zoom hoặc Google Meet và muốn sử dụng tính năng tích hợp (tự động tạo đường dẫn phòng học).
            </span>
          ) : (
            <span>
              This only applies to you if you offer livestream classes via Zoom or Google Meet, and would like to use the integration (auto generating links).
            </span>
          ),
        },
        {
          number: 2,
          content: isVi ? (
            <span>
              Vui lòng truy cập <Link href="/apps" className="text-indigo-600 hover:underline font-semibold">Ứng dụng &amp; Tích hợp → Zoom</Link>.
            </span>
          ) : (
            <span>
              Please head over to <Link href="/apps" className="text-indigo-600 hover:underline font-semibold">Apps &amp; Integrations → Zoom</Link>.
            </span>
          ),
        },
      ],
      helpArticle: {
        title: isVi ? 'Kết nối lớp học trực tuyến Zoom' : 'Connect Zoom Livestream',
        link: '/apps',
      },
    },
    {
      id: 'tax-settings',
      title: isVi ? 'Cài đặt thuế' : 'Tax Settings',
      icon: Percent,
      iconBg: '#FFFBEB',
      iconColor: '#D97706',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Thiết lập các mức thuế áp dụng cho dịch vụ và/hoặc sản phẩm. Bạn có thể cấu hình thuế suất chung, thuế suất riêng theo nhóm mua hàng hoặc áp dụng cho từng gói giá cụ thể.
            </span>
          ) : (
            <span>
              Set up any taxes related to services and/or products. You can set up general tax rates or you can set up rates specific to purchase categories, or also make them specific to different pricing options.
            </span>
          ),
        },
        {
          number: 2,
          content: isVi ? (
            <span>
              Để chỉnh sửa, vui lòng mở mục <Link href="/settings?tab=taxes" className="text-indigo-600 hover:underline font-semibold">Cài đặt thuế</Link>.
            </span>
          ) : (
            <span>
              To make changes, head to <Link href="/settings?tab=taxes" className="text-indigo-600 hover:underline font-semibold">Tax Settings</Link>.
            </span>
          ),
        },
      ],
      callout: isVi
        ? 'Cài đặt này không bắt buộc với mọi doanh nghiệp, bạn có thể bỏ qua hoặc để trống nếu không áp dụng.'
        : "This is not applicable to all businesses, so please ignore or keep blank if all don't apply.",
    },
    {
      id: 'setting-branding',
      title: isVi ? 'Thiết lập nhận diện thương hiệu' : 'Setting up branding',
      icon: PaintBrush,
      iconBg: '#FAF5FF',
      iconColor: '#9333EA',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Bạn có thể thiết lập màu sắc thương hiệu và logo để tùy biến các trang mua hàng / trang lịch học trên STUVIN đồng bộ với bản sắc riêng của studio.
            </span>
          ) : (
            <span>
              You can set up your brand colors and logo to get started with customizing the purchase pages / class pages in STUVIN to match your branding for a custom feel.
            </span>
          ),
        },
        {
          number: 2,
          content: isVi ? (
            <span>
              Bạn có thể cấu hình mục này tại <Link href="/settings?tab=account" className="text-indigo-600 hover:underline font-semibold">Cài đặt → Thương hiệu &amp; Logo</Link>.
            </span>
          ) : (
            <span>
              You can find this under <Link href="/settings?tab=account" className="text-indigo-600 hover:underline font-semibold">Settings → Brand &amp; Logo</Link>.
            </span>
          ),
        },
      ],
      helpArticle: {
        title: isVi ? 'Tùy chỉnh giao diện hiển thị với khách hàng' : 'Customize what your customers see',
        link: '/settings?tab=account',
      },
    },
    {
      id: 'pay-rates',
      title: isVi ? 'Tạo định mức thù lao' : 'Creating pay rates',
      icon: CurrencyCircleDollar,
      iconBg: '#EEF2FF',
      iconColor: '#4F46E5',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Trong mục Thiết lập Studio, vui lòng chọn tab <Link href="/payroll" className="text-indigo-600 hover:underline font-semibold">Định mức thù lao</Link>.
            </span>
          ) : (
            <span>
              Under the Studio set-up tab, please click on the <Link href="/payroll" className="text-indigo-600 hover:underline font-semibold">Pay rates</Link> tab.
            </span>
          ),
        },
        {
          number: 2,
          content: isVi ? (
            <span>
              Khi tạo lớp học, hệ thống sẽ gợi ý phân công huấn luyện viên và áp dụng mức thù lao tương ứng. Hãy tạo đầy đủ các hình thức trả lương mà studio áp dụng (theo giờ, theo học viên, cố định hoặc bậc thang).
            </span>
          ) : (
            <span>
              When you create a class, you&apos;ll be prompted to add an instructor, and then add a pay rate too. Make sure you create each different pay rate that you offer (hourly, per head, flat, or tiered).
            </span>
          ),
        },
        {
          number: 3,
          content: isVi ? (
            <span>
              Khi tạo dịch vụ (trong mục Lịch hẹn), bạn có thể thiết lập mức thù lao riêng cho từng huấn luyện viên đối với dịch vụ đó.
            </span>
          ) : (
            <span>
              When you create a service (under Appointments) you can set the pay rate for each instructor for that particular service.
            </span>
          ),
        },
      ],
      callout: isVi
        ? 'Lưu ý rằng các quy tắc tính thù lao được cộng dồn với nhau.'
        : 'Remember that pay rates are cumulative so each rule adds up together.',
    },
    {
      id: 'creating-locations',
      title: isVi ? 'Tạo chi nhánh & địa điểm' : 'Creating locations',
      icon: MapPin,
      iconBg: '#F0F9FF',
      iconColor: '#0284C7',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Tạo các cơ sở tập luyện trực tiếp và phòng tập bên trong mỗi cơ sở tại mục <Link href="/settings?tab=locations" className="text-indigo-600 hover:underline font-semibold">Thiết lập Studio → Địa điểm</Link>.
            </span>
          ) : (
            <span>
              Create in-person locations and rooms within those locations under <Link href="/settings?tab=locations" className="text-indigo-600 hover:underline font-semibold">Studio set-up → Locations</Link>.
            </span>
          ),
        },
      ],
      helpArticle: {
        title: isVi ? 'Tạo địa điểm & vị trí chỗ tập' : 'Creating locations & spots',
        link: '/settings?tab=locations',
      },
    },
    {
      id: 'transactional-templates',
      title: isVi ? 'Mẫu thông báo giao dịch' : 'Transactional templates',
      icon: EnvelopeSimple,
      iconBg: '#EEF2FF',
      iconColor: '#4F46E5',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Bạn có thể tùy chỉnh các email và SMS giao dịch gửi tự động cho khách hàng (ví dụ: email xác nhận đặt lớp, nhắc lịch lớp trực tuyến, xác nhận mua gói hội viên...). Chỉnh sửa nội dung tại <Link href="/marketing/templates" className="text-indigo-600 hover:underline font-semibold">Thiết lập Studio → Mẫu thông báo giao dịch</Link>.
            </span>
          ) : (
            <span>
              You&apos;ll be able to customize the transactional emails and SMS that are sent to customers (e.g. confirmation emails for a class, reminder emails for online classes, confirmation of a membership purchase, etc). And you can customize these and edit the wording under <Link href="/marketing/templates" className="text-indigo-600 hover:underline font-semibold">Studio set-up → Transactional templates</Link>.
            </span>
          ),
        },
      ],
      callout: isVi
        ? 'Tất cả các mẫu đã được soạn sẵn, bạn không bắt buộc phải chỉnh sửa nhưng luôn có thể thay đổi câu chữ theo phong cách riêng.'
        : "These are all pre-populated already, you don't have to edit any of them if you don't want to, you can change all of the wording though if you'd like.",
    },
    {
      id: 'custom-fields',
      title: isVi ? 'Thêm trường thông tin tùy chỉnh' : 'Adding custom fields',
      icon: SlidersHorizontal,
      iconBg: '#F0FDFA',
      iconColor: '#0D9488',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Thêm các trường tùy chỉnh để thu thập thông tin đầu vào quan trọng từ học viên (chấn thương, mục tiêu tập luyện, nguồn giới thiệu) tại <Link href="/settings?tab=waivers" className="text-indigo-600 hover:underline font-semibold">Cài đặt → Trường tùy chỉnh</Link>.
            </span>
          ) : (
            <span>
              Add custom fields to collect important intake info from your students (injuries, fitness goals, referral sources) under <Link href="/settings?tab=waivers" className="text-indigo-600 hover:underline font-semibold">Settings → Custom Fields</Link>.
            </span>
          ),
        },
      ],
      helpArticle: {
        title: isVi ? 'Trường tùy chỉnh & phiếu khảo sát khách hàng' : 'Custom fields & client questionnaires',
        link: '/settings?tab=waivers',
      },
    },
    {
      id: 'digital-waivers',
      title: isVi ? 'Cam kết miễn trừ trách nhiệm & Chính sách' : 'Liability Waivers & Policies',
      icon: ShieldCheck,
      iconBg: '#ECFDF5',
      iconColor: '#059669',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Yêu cầu học viên ký bản cam kết miễn trừ trách nhiệm điện tử và khai báo sức khỏe trước buổi học đầu tiên. Thiết lập tại <Link href="/settings?tab=waivers" className="text-indigo-600 hover:underline font-semibold">Cài đặt → Cam kết miễn trừ</Link>.
            </span>
          ) : (
            <span>
              Require students to sign a digital liability waiver and health declaration before attending their first class. Set up under <Link href="/settings?tab=waivers" className="text-indigo-600 hover:underline font-semibold">Settings → Waivers</Link>.
            </span>
          ),
        },
      ],
      helpArticle: {
        title: isVi ? 'Cam kết điện tử & tuân thủ quy định' : 'Digital waivers & compliance',
        link: '/settings?tab=waivers',
      },
    },
    {
      id: 'booking-widget',
      title: isVi ? 'Nhúng Website & Cổng hội viên' : 'Website Embeds & Portal',
      icon: Globe,
      iconBg: '#FFF1F2',
      iconColor: '#E11D48',
      steps: [
        {
          number: 1,
          content: isVi ? (
            <span>
              Nhúng tiện ích lịch học trực tiếp lên WordPress, Squarespace, Wix hoặc website riêng của bạn, hoặc chia sẻ trực tiếp đường dẫn Cổng đặt lịch: <Link href="/portal" className="text-indigo-600 hover:underline font-semibold">Mở bản xem trước Cổng hội viên</Link>.
            </span>
          ) : (
            <span>
              Embed the live class schedule widget directly onto your WordPress, Squarespace, Wix or custom website, or share your direct booking portal link: <Link href="/portal" className="text-indigo-600 hover:underline font-semibold">Open Portal Preview</Link>.
            </span>
          ),
        },
      ],
      helpArticle: {
        title: isVi ? 'Nhúng lịch học lên website của bạn' : 'Embedding schedule on your website',
        link: '/portal',
      },
    },
  ]
}

interface OnboardingClientProps {
  initialCompletedSteps?: string[]
  autoDetected?: Record<string, boolean>
}

export function OnboardingClient({
  initialCompletedSteps = [],
  autoDetected = {},
}: OnboardingClientProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const onboardingCards = getOnboardingCards(isVi)

  const [completedCards, setCompletedCards] = useState<string[]>(initialCompletedSteps)
  const [collapsedCards, setCollapsedCards] = useState<Record<string, boolean>>({})

  const toggleComplete = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    const updated = completedCards.includes(id)
      ? completedCards.filter((x) => x !== id)
      : [...completedCards, id]
    setCompletedCards(updated)

    // Save to PostgreSQL via real production API
    try {
      await fetch('/api/organization/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completedStepIds: updated }),
      })
    } catch (err) {
      console.error('Failed to save onboarding progress:', err)
    }
  }

  const toggleCollapse = (id: string) => {
    setCollapsedCards((prev) => ({
      ...prev,
      [id]: !prev[id],
    }))
  }

  const totalSteps = onboardingCards.length
  const completedCount = completedCards.length
  const progressPercent = Math.round((completedCount / totalSteps) * 100)

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '28px' }}>
      {/* ── Page Header ── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <h1
              style={{
                fontFamily: 'var(--font-manrope, "Manrope", sans-serif)',
                fontSize: '28px',
                fontWeight: 800,
                color: 'var(--color-text-primary, #0F172A)',
                letterSpacing: '-0.02em',
                margin: 0,
              }}
            >
              {isVi ? 'Các bước khởi tạo' : 'Onboarding steps'}
            </h1>

            <span
              style={{
                backgroundColor: progressPercent === 100 ? '#DCFCE7' : 'var(--color-primary-light, #EEF2FF)',
                color: progressPercent === 100 ? '#15803D' : 'var(--color-primary, #4F46E5)',
                fontSize: '12.5px',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '999px',
              }}
            >
              {isVi
                ? `${completedCount} / ${totalSteps} hoàn thành (${progressPercent}%)`
                : `${completedCount} / ${totalSteps} completed (${progressPercent}%)`}
            </span>
          </div>

          <div style={{ marginTop: '16px', maxWidth: '900px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <p style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--color-text-primary, #0F172A)', margin: 0 }}>
              {isVi ? 'Chào mừng đến với STUVIN!' : 'Welcome to STUVIN!'}
            </p>
            <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary, #475569)', lineHeight: '1.6', margin: 0 }}>
              {isVi
                ? 'Dưới đây là các bước giúp bạn bắt đầu thiết lập tài khoản. Dù không phải mọi mục đều áp dụng cho mô hình kinh doanh của bạn, chúng tôi khuyến nghị thực hiện từng bước theo đúng thứ tự bên dưới.'
                : "Below you'll find steps to help you get started with setting up your account. While all of them may not apply to your business, we'd recommend going through each task in the order you see below."}
            </p>
            <p style={{ fontSize: '13.5px', color: 'var(--color-text-secondary, #475569)', lineHeight: '1.6', margin: 0 }}>
              {isVi
                ? 'Đừng ngần ngại liên hệ đội ngũ Hỗ trợ STUVIN nếu bạn cần giải đáp trong quá trình thiết lập.'
                : 'Feel free to reach out to our Support team with any questions if you get stuck.'}
            </p>
          </div>
        </div>
      </div>

      {/* ── 3-Column Bento Grid of Onboarding Cards ── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
          gap: '20px',
          alignItems: 'start',
        }}
      >
        {onboardingCards.map((card) => {
          const isDone = completedCards.includes(card.id)
          const isAutoVerified = Boolean(autoDetected[card.id])
          const isCollapsed = Boolean(collapsedCards[card.id])
          const Icon = card.icon

          return (
            <div
              key={card.id}
              style={{
                backgroundColor: 'var(--color-surface, #FFFFFF)',
                border: isDone
                  ? '1px solid var(--color-border, #E2E8F0)'
                  : '1px solid var(--color-border, #E2E8F0)',
                borderRadius: '16px',
                padding: '20px',
                boxShadow: isDone ? 'none' : '0 2px 8px rgba(0, 0, 0, 0.04)',
                opacity: isDone ? 0.75 : 1,
                transition: 'all 200ms ease',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
              }}
            >
              {/* Card Header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
                onClick={() => toggleCollapse(card.id)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '10px',
                      backgroundColor: card.iconBg,
                      color: card.iconColor,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Icon size={20} weight="bold" />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h2
                      style={{
                        fontFamily: 'var(--font-manrope, "Manrope", sans-serif)',
                        fontSize: '15.5px',
                        fontWeight: 700,
                        color: isDone ? 'var(--color-text-muted, #64748B)' : 'var(--color-text-primary, #0F172A)',
                        textDecoration: isDone ? 'line-through' : 'none',
                        margin: 0,
                      }}
                    >
                      {card.title}
                    </h2>

                    {card.badge && !isDone && (
                      <span
                        style={{
                          backgroundColor: 'var(--brand-surface)',
                          color: 'var(--brand-text)',
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '999px',
                        }}
                      >
                        {card.badge}
                      </span>
                    )}

                    {isAutoVerified && isDone && (
                      <span
                        title={
                          isVi
                            ? 'Đã xác thực tự động từ cơ sở dữ liệu'
                            : 'Automatically verified from live database'
                        }
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                          backgroundColor: '#DCFCE7',
                          color: '#15803D',
                          fontSize: '10.5px',
                          fontWeight: 600,
                          padding: '1px 6px',
                          borderRadius: '999px',
                        }}
                      >
                        <CheckCircle size={12} weight="fill" />
                        <span>{isVi ? 'Đã xác thực tự động' : 'Live verified'}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {/* Custom Checkbox */}
                  <button
                    type="button"
                    onClick={(e) => toggleComplete(card.id, e)}
                    aria-label={
                      isDone
                        ? isVi
                          ? 'Bỏ đánh dấu hoàn thành'
                          : 'Mark as incomplete'
                        : isVi
                          ? 'Đánh dấu hoàn thành'
                          : 'Mark as complete'
                    }
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '6px',
                      border: isDone ? 'none' : '2px solid var(--color-border, #CBD5E1)',
                      backgroundColor: isDone ? 'var(--color-primary, #4F46E5)' : 'var(--color-surface, #FFFFFF)',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      padding: 0,
                      transition: 'all 150ms ease',
                    }}
                  >
                    {isDone && <Check size={14} weight="bold" />}
                  </button>

                  {/* Collapse Chevron */}
                  <button
                    type="button"
                    aria-label={
                      isCollapsed
                        ? isVi
                          ? 'Mở rộng bước'
                          : 'Expand step'
                        : isVi
                          ? 'Thu gọn bước'
                          : 'Collapse step'
                    }
                    aria-expanded={!isCollapsed}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleCollapse(card.id)
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--color-text-muted, #94A3B8)',
                      cursor: 'pointer',
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    {isCollapsed ? <CaretDown size={16} weight="bold" /> : <CaretUp size={16} weight="bold" />}
                  </button>
                </div>
              </div>

              {/* Card Body */}
              {!isCollapsed && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingTop: '4px' }}>
                  {/* Numbered Steps */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {card.steps.map((step) => (
                      <div key={step.number} style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                        <div
                          style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '50%',
                            backgroundColor: 'var(--color-surface-raised, #F1F5F9)',
                            color: 'var(--color-text-secondary, #475569)',
                            fontSize: '12px',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            marginTop: '1px',
                          }}
                        >
                          {step.number}
                        </div>
                        <div
                          style={{
                            fontSize: '13px',
                            color: 'var(--color-text-secondary, #475569)',
                            lineHeight: '1.5',
                            flex: 1,
                          }}
                        >
                          {step.content}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Optional Callout / Note */}
                  {card.callout && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '10px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        backgroundColor: 'var(--color-surface-raised, #F8FAFC)',
                        fontSize: '12.5px',
                        color: 'var(--color-text-muted, #64748B)',
                        lineHeight: '1.45',
                      }}
                    >
                      <Question size={16} weight="bold" color="#64748B" style={{ flexShrink: 0, marginTop: '2px' }} />
                      <span>{card.callout}</span>
                    </div>
                  )}

                  {/* Help Article Footer */}
                  {card.helpArticle && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        backgroundColor: 'var(--color-surface-raised, #F8FAFC)',
                        fontSize: '12px',
                        color: 'var(--color-text-muted, #64748B)',
                        marginTop: '2px',
                      }}
                    >
                      <FileText size={16} weight="regular" color="#64748B" />
                      <span>{isVi ? 'Bài viết hướng dẫn:' : 'Help article:'}</span>
                      <Link
                        href={card.helpArticle.link || '#'}
                        className="text-indigo-600 hover:underline font-semibold"
                      >
                        {card.helpArticle.title}
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
