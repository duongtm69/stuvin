import React from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cookies } from 'next/headers'
import {
  CalendarCheck,
  CreditCard,
  DeviceMobile,
  Calculator,
  QrCode,
  Desktop,
  UserCheck,
  Sparkle,
  ArrowRight,
  CheckCircle,
  Star,
  Check,
  Clock,
  ChartLineUp,
  ChatCircleDots,
} from '@phosphor-icons/react/dist/ssr'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { STUDIO_SOLUTIONS } from '@/lib/marketing-data'
import { FaqAccordion } from '@/components/marketing/faq-accordion'

export function generateStaticParams() {
  return Object.keys(STUDIO_SOLUTIONS).map((slug) => ({ slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'
  const rawStudio = STUDIO_SOLUTIONS[slug]
  if (!rawStudio) {
    return {
      title: isVi ? 'Giải Pháp Studio | STUVIN Platform' : 'Studio Solutions | STUVIN Platform',
      description: isVi ? 'Phần mềm quản trị studio boutique hàng đầu Việt Nam.' : 'Leading boutique studio management platform.',
    }
  }
  const studio = isVi ? rawStudio.vi : rawStudio.en
  return {
    title: `${studio.name} - ${studio.tagline} | STUVIN`,
    description: studio.description,
  }
}

// Map each studio modality to its specific curtain background image
const STUDIO_CURTAIN_IMAGES: Record<string, string> = {
  'yoga-studio-software': '/images/yoga-curtain-bg.jpg',
  'pilates-studio-software': '/images/pilates-curtain-bg.jpg',
  'dance-studio-software': '/images/dance-curtain-bg.jpg',
  'spin-studio-software': '/images/indoor-cycling-curtain-bg.jpg',
  'barre-studio-software': '/images/barre-curtain-bg.jpg',
  'boxing-studio-software': '/images/boxing-curtain-bg.jpg',
  'bootcamp-studio-software': '/images/bootcamp-curtain-bg.jpg',
  'fitness-studio-software': '/images/fitness-curtain-bg.jpg',
  'pt-studio-software': '/images/pt-curtain-bg.jpg',
  'multilocations-franchises': '/images/multi-location-curtain-bg.jpg',
}

const DEFAULT_CURTAIN_IMAGE = '/images/reformer-curtain-bg.jpg'

// Spotlight real studio photography for Section 6
const STUDIO_SPOTLIGHT_IMAGES: Record<string, string> = {
  'yoga-studio-software': '/images/1-yoga.jpg',
  'pilates-studio-software': '/images/6-cadillac-stretch.jpg',
  'dance-studio-software': '/images/3-dance.jpg',
  'spin-studio-software': '/images/4-spinning.jpg',
  'barre-studio-software': '/images/5-barre.jpg',
  'boxing-studio-software': '/images/6-boxing.jpg',
  'bootcamp-studio-software': '/images/7-HIIt.jpg',
  'fitness-studio-software': '/images/10-fitness.jpg',
  'pt-studio-software': '/images/4-reformer-coach.jpg',
  'multilocations-franchises': '/images/7-reception-desk.jpg',
}

export default async function StudioDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'
  const rawStudio = STUDIO_SOLUTIONS[slug]

  if (!rawStudio) {
    notFound()
  }

  const studio = isVi ? rawStudio.vi : rawStudio.en
  const allStudios = Object.values(STUDIO_SOLUTIONS).map((s) => ({
    slug: s.slug,
    name: isVi ? s.vi.name : s.en.name,
  }))
  const curtainBg = STUDIO_CURTAIN_IMAGES[slug] || DEFAULT_CURTAIN_IMAGE
  const spotlightImage = STUDIO_SPOTLIGHT_IMAGES[slug] || '/images/7-reception-desk.jpg'

  // Curated studio owner reviews
  const reviews = isVi
    ? [
        {
          stars: 5,
          quote:
            'Chuyển từ phần mềm cũ sang STUVIN giúp chúng tôi tiết kiệm hơn 60% chi phí mỗi tháng, trong khi tính năng VietQR và ứng dụng học viên hoạt động mượt mà hơn hẳn.',
          author: 'Lê Thu Thảo',
          studio: 'The Flow Yoga Hanoi',
          avatar: 'TT',
        },
        {
          stars: 5,
          quote:
            'Học viên khen ứng dụng đặt lịch mới rất đẹp và trực quan. Tính năng Hàng chờ tự động lấp đầy gần như 100% các lớp giờ cao điểm của chúng tôi.',
          author: 'Trần Hoàng Long',
          studio: 'Core Reformer Pilates',
          avatar: 'HL',
        },
        {
          stars: 5,
          quote:
            'Báo cáo doanh thu và tính lương giáo viên tự động hoàn toàn. Cứ cuối tháng là chỉ cần 1 cú nhấp chuột xuất bảng lương, không còn phải đối chiếu bảng tính nhức đầu.',
          author: 'Minh Anh',
          studio: 'Urban Movement Sài Gòn',
          avatar: 'MA',
        },
        {
          stars: 5,
          quote:
            'Khâu chăm sóc khách hàng của STUVIN rất nhiệt tình. Ngày đầu mở studio được hỗ trợ cấu hình bảng giá và in ấn mã QR điểm danh tận nơi.',
          author: 'Đặng Vũ Hải',
          studio: 'Apex Club & Fitness',
          avatar: 'VH',
        },
      ]
    : [
        {
          stars: 5,
          quote:
            'Switching to STUVIN saved us over 60% in software fees monthly, while automated VietQR and the member mobile app perform exceptionally well.',
          author: 'Le Thu Thao',
          studio: 'The Flow Yoga Hanoi',
          avatar: 'TT',
        },
        {
          stars: 5,
          quote:
            'Students love the new booking app. The automated waitlist consistently fills nearly 100% of our peak-hour reformer classes.',
          author: 'Tran Hoang Long',
          studio: 'Core Reformer Pilates',
          avatar: 'HL',
        },
        {
          stars: 5,
          quote:
            'Automated revenue reports and teacher payroll save us countless hours. Month-end payroll is ready in 1 click without manual spreadsheet audits.',
          author: 'Minh Anh',
          studio: 'Urban Movement Saigon',
          avatar: 'MA',
        },
        {
          stars: 5,
          quote:
            'The STUVIN onboarding team went above and beyond. On day one of launching our studio, they configured our pricing tiers and delivered printed QR check-in displays.',
          author: 'Dang Vu Hai',
          studio: 'Apex Club & Fitness',
          avatar: 'VH',
        },
      ]

  // Standardized capability grid
  const standardCapabilities = isVi
    ? [
        {
          icon: CalendarCheck,
          title: 'Lịch học & Đặt chỗ trực tuyến 24/7',
          desc: 'Học viên tự đặt chỗ 1 chạm trên web hoặc ứng dụng di động, hiển thị vị trí máy và thảm trống theo thời gian thực.',
        },
        {
          icon: QrCode,
          title: 'Điểm danh QR & Màn hình tự phục vụ',
          desc: 'Quét mã QR điểm danh trong 2 giây tại quầy tiếp đón hoặc trên máy tính bảng, giảm tải quầy lễ tân.',
        },
        {
          icon: CreditCard,
          title: 'Thẻ hội viên & Gói tập linh hoạt',
          desc: 'Thiết lập thẻ tháng, gói 10/20 buổi, vé lẻ hoặc đăng ký định kỳ. Tự động kiểm soát hạn dùng và trừ lượt tập.',
        },
        {
          icon: Clock,
          title: 'Hàng chờ thông minh tự động lấp chỗ',
          desc: 'Tự động đôn học viên từ hàng đợi vào lớp ngay khi có người hủy sát giờ, tối đa hóa doanh thu từng ca dạy.',
        },
        {
          icon: CheckCircle,
          title: 'Thanh toán VietQR động trong 3 giây',
          desc: 'Mã QR hiển thị chính xác số tiền và cú pháp. Hệ thống tự động khớp lệnh và kích hoạt thẻ tập tức thì.',
        },
        {
          icon: Desktop,
          title: 'Bán lẻ tại quầy & Đồ uống phụ kiện',
          desc: 'Quản lý kho nước uống, thảm tập, trang phục và đồ ăn nhẹ. Bán hàng và xuất hóa đơn nhanh chóng.',
        },
        {
          icon: ChartLineUp,
          title: 'Báo cáo doanh thu & Dòng tiền',
          desc: 'Biểu đồ phân tích doanh thu ca học, tỷ lệ học viên đi tập đều đặn và dự báo tài chính chuẩn xác.',
        },
        {
          icon: Calculator,
          title: 'Phân quyền & Bảng tính lương HLV',
          desc: 'Công thức tính thù lao theo ca dạy, theo lượt học viên hoặc hoa hồng bán thẻ. Xuất phiếu lương minh bạch 1 click.',
        },
        {
          icon: ChatCircleDots,
          title: 'Chăm sóc tự động qua tin nhắn Zalo',
          desc: 'Tự động gửi thông báo xác nhận đặt chỗ, nhắc lịch học trước 2 giờ và kích hoạt lại học viên lâu ngày không đến.',
        },
      ]
    : [
        {
          icon: CalendarCheck,
          title: '24/7 Online Class Scheduling & Booking',
          desc: 'Clients reserve spots with 1 tap on web or custom mobile apps, viewing live spot and machine availability.',
        },
        {
          icon: QrCode,
          title: 'QR Attendance & Self-Service Kiosks',
          desc: 'Swift 2-second QR check-in at reception or on entrance tablets, eliminating front-desk queues.',
        },
        {
          icon: CreditCard,
          title: 'Flexible Memberships & Multi-Class Passes',
          desc: 'Set up monthly memberships, 10/20-session packs, drop-ins, and recurring tiers with automated balance tracking.',
        },
        {
          icon: Clock,
          title: 'Smart Automated Class Waitlists',
          desc: 'Automatically fill empty spots by instantly notifying and promoting waitlisted clients when cancellations occur.',
        },
        {
          icon: CheckCircle,
          title: 'Dynamic VietQR & 3-Second Checkout',
          desc: 'Exact-amount QR codes with automated bank matching and instant pass activation.',
        },
        {
          icon: Desktop,
          title: 'Front-Desk POS & Retail Merch',
          desc: 'Manage retail inventory for drinks, apparel, mats, and snacks with rapid touch-register checkout.',
        },
        {
          icon: ChartLineUp,
          title: 'Revenue & Financial Cash Flow Analytics',
          desc: 'Deep performance analytics tracking attendance consistency, class fill rates, and cash flow trends.',
        },
        {
          icon: Calculator,
          title: 'Automated Instructor Payroll & Splits',
          desc: 'Calculate shift wages, headcount bonuses, and sales commissions with 1-click transparent payslips.',
        },
        {
          icon: ChatCircleDots,
          title: 'Automated Messaging & Reminders',
          desc: 'Deliver instant reservation confirmations, 2-hour class reminders, and automated win-back retention sequences.',
        },
      ]

  return (
    <div style={{ backgroundColor: '#0F172A', minHeight: '100vh', color: '#0F172A' }}>
      <PublicNavbar />

      {/* ========================================================================= */}
      {/* UPPER CURTAIN SHEET (Lifts off to reveal sticky pre-footer CTA below) */}
      {/* ========================================================================= */}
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
        {/* ========================================================================= */}
        {/* 1. HERO SECTION (TOP CURTAIN BACKGROUND WITH ROUNDED BOTTOM CORNERS) */}
        {/* ========================================================================= */}
        <section
          style={{
            position: 'relative',
            width: '100%',
            minHeight: '700px',
            paddingTop: '150px',
            paddingBottom: '32px',
            paddingLeft: '24px',
            paddingRight: '24px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            overflow: 'hidden',
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
            borderBottomLeftRadius: '44px',
            borderBottomRightRadius: '44px',
            boxShadow: '0 20px 40px -15px rgba(15, 23, 42, 0.25)',
          }}
        >
          {/* Dynamic Studio Curtain Background Photo */}
          <img
            src={curtainBg}
            alt={`STUVIN - ${studio.name}`}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: '50% 20%',
              zIndex: 0,
            }}
          />

        {/* Left Vignette: Deep contrast for headline typography */}
        <div
          className="studio-hero-vignette"
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 1,
            background:
              'linear-gradient(90deg, rgba(15, 23, 42, 0.96) 0%, rgba(15, 23, 42, 0.88) 42%, rgba(15, 23, 42, 0.3) 72%, transparent 100%)',
            pointerEvents: 'none',
          }}
        />

        {/* Bottom Fade into Social Proof Bar */}
        <div
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: '120px',
            zIndex: 1,
            background: 'linear-gradient(to bottom, transparent 0%, rgba(15, 23, 42, 0.8) 70%, #0F172A 100%)',
            pointerEvents: 'none',
          }}
        />

        {/* Content Container */}
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            maxWidth: '1280px',
            margin: '0 auto',
            width: '100%',
          }}
        >
          <div style={{ maxWidth: '680px' }}>
            {/* Kicker Badge */}
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 14px',
                borderRadius: '999px',
                backgroundColor: 'rgba(45, 212, 191, 0.15)',
                border: '1px solid rgba(45, 212, 191, 0.35)',
                color: '#2DD4BF',
                fontSize: '12.5px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                marginBottom: '20px',
                fontFamily: 'var(--font-inter)',
              }}
            >
              <Sparkle size={14} weight="fill" />
              <span>{isVi ? `GIẢI PHÁP · ${studio.name.toUpperCase()}` : `SOLUTION · ${studio.name.toUpperCase()}`}</span>
            </div>

            {/* Main Headline */}
            <h1
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(32px, 4.4vw, 54px)',
                fontWeight: 800,
                lineHeight: 1.15,
                letterSpacing: '-0.03em',
                marginBottom: '20px',
                color: '#FFFFFF',
              }}
            >
              {studio.headline}
            </h1>

            {/* Description */}
            <p
              style={{
                fontFamily: 'var(--font-inter)',
                fontSize: 'clamp(15px, 1.8vw, 18px)',
                lineHeight: 1.6,
                color: 'rgba(255, 255, 255, 0.85)',
                marginBottom: '34px',
                maxWidth: '620px',
              }}
            >
              {studio.description}
            </p>

            {/* CTAs */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'center' }}>
              <Link
                href="/register"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  backgroundColor: '#2DD4BF',
                  color: '#090D16',
                  fontSize: '15px',
                  fontWeight: 700,
                  padding: '13px 30px',
                  borderRadius: '9999px',
                  textDecoration: 'none',
                  boxShadow: '0 8px 24px rgba(45, 212, 191, 0.35)',
                  transition: 'all 200ms ease',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <span>{isVi ? 'Tạo Studio Miễn Phí' : 'Get Started Free'}</span>
                <ArrowRight size={16} weight="bold" />
              </Link>
              <Link
                href="/register?type=demo"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  color: '#FFFFFF',
                  fontSize: '15px',
                  fontWeight: 600,
                  padding: '13px 24px',
                  borderRadius: '9999px',
                  textDecoration: 'none',
                  transition: 'all 200ms ease',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <span>{isVi ? 'Đặt lịch demo 1:1' : 'Book a 1-on-1 Demo'}</span>
              </Link>
            </div>
          </div>
        </div>

        {/* Hero Social Proof / Trust Bar - Inside Hero above the rounded bottom curve */}
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            maxWidth: '1280px',
            margin: '56px auto 0',
            width: '100%',
            paddingTop: '20px',
            borderTop: '1px solid rgba(255, 255, 255, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '16px',
            fontSize: '13.5px',
            fontFamily: 'var(--font-inter)',
            color: 'rgba(255, 255, 255, 0.75)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ color: '#FBBF24', fontSize: '15px' }}>★★★★★</span>
            <span style={{ fontWeight: 600, color: '#FFFFFF' }}>
              {isVi ? '4.9/5 Đánh giá hài lòng' : '4.9/5 Satisfaction Rating'}
            </span>
            <span>{isVi ? '(500+ studio tin cậy)' : '(500+ studios trust STUVIN)'}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Check size={16} weight="bold" color="#2DD4BF" /> {isVi ? '0đ Phí khởi tạo' : '0đ Setup Fee'}
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Check size={16} weight="bold" color="#2DD4BF" /> {isVi ? 'VietQR khớp lệnh 3 giây' : 'Sub-second QR payments'}
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Check size={16} weight="bold" color="#2DD4BF" /> {isVi ? 'Chuyển đổi dữ liệu 1-1 miễn phí' : 'Free 1-on-1 data migration'}
            </span>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 2. REVIEWS / TESTIMONIAL STRIP */}
      {/* ========================================================================= */}
      <section style={{ backgroundColor: '#FFFFFF', padding: '64px 24px', borderBottom: '1px solid #E2E8F0' }}>
        <div style={{ maxWidth: '1280px', margin: '0 auto' }}>
          <div style={{ textAlign: 'center', maxWidth: '640px', margin: '0 auto 40px' }}>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(22px, 2.8vw, 32px)',
                fontWeight: 800,
                color: '#0F172A',
                letterSpacing: '-0.02em',
                marginBottom: '8px',
              }}
            >
              {isVi ? 'Được tin chọn bởi hơn 500+ studio thể thao & nghệ thuật' : 'Trusted by 500+ Boutique & Movement Studios'}
            </h2>
            <p style={{ fontSize: '15px', color: '#64748B', fontFamily: 'var(--font-inter)', margin: 0 }}>
              {isVi
                ? 'Lắng nghe câu chuyện từ các chủ studio đã nâng tầm trải nghiệm hội viên cùng STUVIN'
                : 'Hear from studio founders who scaled their operations and hospitality with STUVIN'}
            </p>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '20px',
            }}
          >
            {reviews.map((rev, idx) => (
              <div
                key={idx}
                style={{
                  backgroundColor: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: '16px',
                  padding: '24px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.02)',
                }}
              >
                <div>
                  <div style={{ display: 'flex', gap: '3px', color: '#0D9488', marginBottom: '14px' }}>
                    {[...Array(rev.stars)].map((_, i) => (
                      <Star key={i} size={16} weight="fill" />
                    ))}
                  </div>
                  <p
                    style={{
                      fontFamily: 'var(--font-inter)',
                      fontSize: '14px',
                      lineHeight: 1.6,
                      color: '#334155',
                      marginBottom: '20px',
                    }}
                  >
                    “{rev.quote}”
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      backgroundColor: '#CCFBF1',
                      color: '#0F766E',
                      fontWeight: 700,
                      fontSize: '13px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontFamily: 'var(--font-inter)',
                    }}
                  >
                    {rev.avatar}
                  </div>
                  <div>
                    <div style={{ fontFamily: 'var(--font-manrope)', fontWeight: 700, fontSize: '14px', color: '#0F172A' }}>
                      {rev.author}
                    </div>
                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', color: '#64748B' }}>
                      {rev.studio}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 3. BENTO GRID SECTION */}
      {/* ========================================================================= */}
      <section style={{ backgroundColor: '#F8FAFC', padding: '90px 24px', borderBottom: '1px solid #E2E8F0' }}>
        <div style={{ maxWidth: '1280px', margin: '0 auto' }}>
          <div style={{ textAlign: 'center', maxWidth: '720px', margin: '0 auto 56px' }}>
            <div
              style={{
                fontSize: '13px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: '#0D9488',
                marginBottom: '10px',
                fontFamily: 'var(--font-inter)',
              }}
            >
              {isVi ? 'MỘT NỀN TẢNG THỐNG NHẤT' : 'UNIFIED PLATFORM'}
            </div>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(28px, 3.8vw, 42px)',
                fontWeight: 800,
                color: '#0F172A',
                letterSpacing: '-0.02em',
                lineHeight: 1.22,
                marginBottom: '14px',
              }}
            >
              {isVi ? `Một nền tảng, đáp ứng mọi nhu cầu vận hành của ${studio.name}` : `One unified platform for all operational needs of your ${studio.name}`}
            </h2>
            <p style={{ fontSize: '16px', color: '#64748B', fontFamily: 'var(--font-inter)', margin: 0, lineHeight: 1.6 }}>
              {isVi
                ? 'STUVIN kết nối mọi quy trình rời rạc vào một hệ sinh thái duy nhất — từ đặt chỗ, điểm danh, thanh toán đến giữ chân khách hàng.'
                : 'STUVIN unifies fragmented tools into a single ecosystem — from spot booking and check-in to payments and member retention.'}
            </p>
          </div>

          {/* Bento Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(12, 1fr)',
              gap: '24px',
            }}
          >
            {/* Card 1: Scheduling (col-span 6) */}
            <div
              className="bento-card-half"
              style={{
                gridColumn: 'span 6',
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 4px 20px rgba(0, 0, 0, 0.03)',
              }}
            >
              <div>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    backgroundColor: '#F0FDFA',
                    color: '#0D9488',
                    fontSize: '12px',
                    fontWeight: 700,
                    marginBottom: '14px',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <CalendarCheck size={14} weight="bold" />
                  <span>{isVi ? 'XẾP LỊCH TỰ ĐỘNG' : 'AUTOMATED SCHEDULING'}</span>
                </div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '10px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Lịch học & Đặt chỗ thông minh 24/7' : '24/7 Smart Scheduling & Spot Booking'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.6, marginBottom: '24px' }}>
                  {isVi
                    ? 'Học viên tự xem lịch ca, thông tin HLV và đặt chỗ 1 chạm. Tự động đôn khách từ danh sách chờ khi có người hủy sát giờ để lớp luôn kín chỗ.'
                    : 'Students view timetables, coach bios, and book in 1 tap. Waitlists automatically backfill cancellations to keep classes full.'}
                </p>
              </div>

              {/* UI Widget Preview */}
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: '16px',
                  border: '1px solid #E2E8F0',
                  padding: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      backgroundColor: '#0D9488',
                      color: 'white',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    7h
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '14px', color: '#0F172A' }}>{studio.name} Flow</div>
                    <div style={{ fontSize: '12.5px', color: '#64748B' }}>07:30 - 08:30 • {isVi ? 'Còn 2/12 chỗ' : '2/12 spots left'}</div>
                  </div>
                </div>
                <span
                  style={{
                    backgroundColor: '#2DD4BF',
                    color: '#090D16',
                    fontSize: '12px',
                    fontWeight: 700,
                    padding: '6px 14px',
                    borderRadius: '999px',
                  }}
                >
                  {isVi ? 'Đã đặt chỗ' : 'Booked'}
                </span>
              </div>
            </div>

            {/* Card 2: Memberships (col-span 6) */}
            <div
              className="bento-card-half"
              style={{
                gridColumn: 'span 6',
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 4px 20px rgba(0, 0, 0, 0.03)',
              }}
            >
              <div>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    backgroundColor: '#F0FDFA',
                    color: '#0D9488',
                    fontSize: '12px',
                    fontWeight: 700,
                    marginBottom: '14px',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <CreditCard size={14} weight="bold" />
                  <span>{isVi ? 'HỘI VIÊN & THANH TOÁN' : 'MEMBERSHIPS & PAYMENTS'}</span>
                </div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '10px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Gói tập linh hoạt & Thanh toán VietQR' : 'Flexible Passes & Automated Payments'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.6, marginBottom: '24px' }}>
                  {isVi
                    ? 'Hỗ trợ đa dạng thẻ tháng, gói lượt, vé lẻ hoặc đăng ký định kỳ. Khớp lệnh thanh toán VietQR động trong 3 giây và tự động mở thẻ.'
                    : 'Support monthly tiers, class packs, drop-ins, and recurring subscriptions with automated sub-second payment matching.'}
                </p>
              </div>

              {/* UI Widget Preview */}
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: '16px',
                  border: '1px solid #E2E8F0',
                  padding: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>{isVi ? 'Thẻ Hội Viên 3 Tháng' : '3-Month Membership Pass'}</div>
                  <div style={{ fontWeight: 800, fontSize: '16px', color: '#0F172A' }}>Unlimited Pass</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ color: '#0D9488', fontWeight: 700, fontSize: '12.5px' }}>● {isVi ? 'Đang kích hoạt' : 'Active'}</div>
                  <div style={{ fontSize: '12px', color: '#64748B' }}>{isVi ? 'Còn 48 ngày' : '48 days left'}</div>
                </div>
              </div>
            </div>

            {/* Card 3: Wide Split Card (col-span 12) */}
            <div
              className="bento-card-full"
              style={{
                gridColumn: 'span 12',
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '40px',
                display: 'grid',
                gridTemplateColumns: 'repeat(12, 1fr)',
                gap: '32px',
                alignItems: 'center',
                boxShadow: '0 4px 20px rgba(0, 0, 0, 0.03)',
                overflow: 'hidden',
              }}
            >
              <div style={{ gridColumn: 'span 7' }} className="bento-split-left">
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    backgroundColor: '#F0FDFA',
                    color: '#0D9488',
                    fontSize: '12px',
                    fontWeight: 700,
                    marginBottom: '14px',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <UserCheck size={14} weight="bold" />
                  <span>{isVi ? 'TRẢI NGHIỆM LIỀN MẠCH' : 'SEAMLESS HOSPITALITY'}</span>
                </div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: 'clamp(22px, 2.5vw, 30px)',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '12px',
                    letterSpacing: '-0.02em',
                    lineHeight: 1.25,
                  }}
                >
                  {isVi ? 'Đồng bộ chuẩn mực từ App đặt chỗ đến Studio thực tế' : 'Flawless Sync from Mobile App to Front Desk'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.6, marginBottom: '24px' }}>
                  {isVi
                    ? 'Tạo cảm giác chào đón chuyên nghiệp ngay khi học viên bước vào cửa. Điểm danh mã QR trong 2 giây tại quầy tiếp đón, tự động nhắc nhở lịch học và chăm sóc sau buổi tập.'
                    : 'Deliver an elevated welcome the moment students arrive. 2-second QR check-in at reception, automated reminders, and post-class engagement.'}
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '16px' }}>
                  <div style={{ backgroundColor: '#F8FAFC', padding: '14px 18px', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                    <div style={{ fontSize: '12px', color: '#64748B' }}>{isVi ? 'Tỷ lệ điểm danh' : 'Check-in Rate'}</div>
                    <div style={{ fontWeight: 800, fontSize: '20px', color: '#0F172A' }}>98.4%</div>
                  </div>
                  <div style={{ backgroundColor: '#F8FAFC', padding: '14px 18px', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                    <div style={{ fontSize: '12px', color: '#64748B' }}>{isVi ? 'Tốc độ điểm danh' : 'Check-in Speed'}</div>
                    <div style={{ fontWeight: 800, fontSize: '20px', color: '#0D9488' }}>&lt; 3 {isVi ? 'giây' : 'sec'}</div>
                  </div>
                </div>
              </div>

              {/* Photo split on the right */}
              <div
                style={{
                  gridColumn: 'span 5',
                  height: '280px',
                  borderRadius: '16px',
                  overflow: 'hidden',
                  position: 'relative',
                }}
                className="bento-split-right"
              >
                <img
                  src={spotlightImage}
                  alt={`${studio.name} Atmosphere`}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </div>
            </div>

            {/* Card 4: Team & Payroll (col-span 6) */}
            <div
              className="bento-card-half"
              style={{
                gridColumn: 'span 6',
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 4px 20px rgba(0, 0, 0, 0.03)',
              }}
            >
              <div>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    backgroundColor: '#F0FDFA',
                    color: '#0D9488',
                    fontSize: '12px',
                    fontWeight: 700,
                    marginBottom: '14px',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <Calculator size={14} weight="bold" />
                  <span>{isVi ? 'NHÂN SỰ & TÍNH LƯƠNG' : 'TEAM & PAYROLL'}</span>
                </div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '10px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Tính lương HLV minh bạch & tự động' : 'Transparent & Automated Coach Payroll'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.6, marginBottom: '24px' }}>
                  {isVi
                    ? 'Tự động ghi nhận số ca dạy thực tế và hoa hồng theo số học viên. 1 cú nhấp chuột xuất bảng lương chi tiết, không lo sai sót đối chiếu cuối tháng.'
                    : 'Automatically track verified teaching shifts and commission headcounts. 1-click monthly payroll export with zero audit headaches.'}
                </p>
              </div>

              {/* UI Widget Preview */}
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: '16px',
                  border: '1px solid #E2E8F0',
                  padding: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      backgroundColor: '#2DD4BF',
                      color: '#090D16',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {isVi ? 'HLV' : 'PT'}
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#0F172A' }}>{isVi ? 'Hoàng Oanh (HLV Trưởng)' : 'Hoang Oanh (Lead Coach)'}</div>
                    <div style={{ fontSize: '12px', color: '#64748B' }}>{isVi ? '32 ca dạy • 384 lượt học viên' : '32 sessions • 384 attendees'}</div>
                  </div>
                </div>
                <div style={{ fontWeight: 800, fontSize: '15px', color: '#0D9488' }}>18.400.000đ</div>
              </div>
            </div>

            {/* Card 5: Branded Member App (col-span 6) */}
            <div
              className="bento-card-half"
              style={{
                gridColumn: 'span 6',
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                border: '1px solid #E2E8F0',
                padding: '36px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 4px 20px rgba(0, 0, 0, 0.03)',
              }}
            >
              <div>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    backgroundColor: '#F0FDFA',
                    color: '#0D9488',
                    fontSize: '12px',
                    fontWeight: 700,
                    marginBottom: '14px',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <DeviceMobile size={14} weight="bold" />
                  <span>{isVi ? 'ỨNG DỤNG THƯƠNG HIỆU RIÊNG' : 'BRANDED MEMBER APP'}</span>
                </div>
                <h3
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: '10px',
                    letterSpacing: '-0.02em',
                  }}
                >
                  {isVi ? 'Ứng dụng mang tên & màu sắc studio của bạn' : 'App tailored to your studio name & colors'}
                </h3>
                <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', color: '#64748B', lineHeight: 1.6, marginBottom: '24px' }}>
                  {isVi
                    ? 'Học viên cài ứng dụng mang nhận diện thương hiệu riêng của bạn trên App Store & Google Play. Nâng tầm chuyên nghiệp và gắn kết cộng đồng học viên trung thành.'
                    : 'Students download a custom app on App Store & Google Play featuring your colors and logo, elevating boutique prestige and retention.'}
                </p>
              </div>

              {/* UI Widget Preview */}
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: '16px',
                  border: '1px solid #E2E8F0',
                  padding: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <DeviceMobile size={28} color="#0D9488" weight="duotone" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#0F172A' }}>{studio.name} App</div>
                    <div style={{ fontSize: '12px', color: '#64748B' }}>{isVi ? 'iOS & Android • Ứng dụng thành viên' : 'iOS & Android • Branded Member App'}</div>
                  </div>
                </div>
                <span style={{ fontSize: '12px', color: '#0D9488', fontWeight: 700 }}>{isVi ? 'Trải nghiệm ngay →' : 'Explore now →'}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 4. DARK STATS & IMPACT SECTION */}
      {/* ========================================================================= */}
      <div style={{ backgroundColor: '#FFFFFF' }}>
        <section
          style={{
            backgroundColor: '#041C16',
            padding: '96px 24px 104px',
            color: '#FFFFFF',
            position: 'relative',
            overflow: 'hidden',
            borderTopLeftRadius: '44px',
            borderTopRightRadius: '44px',
            borderBottomLeftRadius: '44px',
            borderBottomRightRadius: '44px',
            boxShadow: '0 24px 48px -12px rgba(4, 28, 22, 0.4)',
          }}
        >
        {/* Subtle background glow */}
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: '600px',
            height: '300px',
            background: 'radial-gradient(ellipse, rgba(45, 212, 191, 0.15) 0%, transparent 70%)',
            pointerEvents: 'none',
          }}
        />

        <div style={{ maxWidth: '1280px', margin: '0 auto', position: 'relative', zIndex: 1 }}>
          <div style={{ textAlign: 'center', maxWidth: '720px', margin: '0 auto 56px' }}>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(28px, 3.8vw, 42px)',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                lineHeight: 1.2,
                marginBottom: '14px',
                color: '#FFFFFF',
              }}
            >
              {isVi ? `Studio ${studio.name} tăng trưởng bứt phá cùng STUVIN` : `Accelerate Your ${studio.name} Growth with STUVIN`}
            </h2>
            <p style={{ fontFamily: 'var(--font-inter)', fontSize: '16px', color: 'rgba(255, 255, 255, 0.78)', margin: 0 }}>
              {isVi
                ? 'Thống kê trung bình thực tế từ các studio đối tác sau 6 tháng chuyển đổi sang nền tảng STUVIN'
                : 'Average benchmarks verified across partner studios 6 months after onboarding STUVIN'}
            </p>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '20px',
            }}
          >
            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '20px',
                padding: '28px 24px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '42px', fontWeight: 800, color: '#2DD4BF', marginBottom: '6px' }}>
                {studio.stats.growth}
              </div>
              <div style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'rgba(255, 255, 255, 0.8)' }}>
                {studio.stats.growthLabel}
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '20px',
                padding: '28px 24px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '42px', fontWeight: 800, color: '#FFFFFF', marginBottom: '6px' }}>
                {studio.stats.retention}
              </div>
              <div style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'rgba(255, 255, 255, 0.8)' }}>
                {studio.stats.retentionLabel}
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '20px',
                padding: '28px 24px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '42px', fontWeight: 800, color: '#2DD4BF', marginBottom: '6px' }}>
                98%
              </div>
              <div style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'rgba(255, 255, 255, 0.8)' }}>
                {isVi ? 'Lớp học kín chỗ nhờ Hàng chờ tự động' : 'Peak class capacity filled via Waitlist'}
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '20px',
                padding: '28px 24px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '42px', fontWeight: 800, color: '#FFFFFF', marginBottom: '6px' }}>
                &lt; 2 {isVi ? 'phút' : 'min'}
              </div>
              <div style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'rgba(255, 255, 255, 0.8)' }}>
                {isVi ? 'Thời gian điểm danh & thanh toán' : 'Average check-in & payment time'}
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '20px',
                padding: '28px 24px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '42px', fontWeight: 800, color: '#2DD4BF', marginBottom: '6px' }}>
                {studio.stats.timeSaved}
              </div>
              <div style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'rgba(255, 255, 255, 0.8)' }}>
                {studio.stats.timeSavedLabel}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>

      {/* ========================================================================= */}
      {/* 5. CAPABILITIES & FEATURE CHECKLIST */}
      {/* ========================================================================= */}
      <section style={{ backgroundColor: '#FFFFFF', padding: '90px 24px', borderBottom: '1px solid #E2E8F0' }}>
        <div style={{ maxWidth: '1280px', margin: '0 auto' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              flexWrap: 'wrap',
              gap: '20px',
              marginBottom: '50px',
            }}
          >
            <div style={{ maxWidth: '640px' }}>
              <div
                style={{
                  fontSize: '13px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: '#0D9488',
                  marginBottom: '10px',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                {isVi ? 'TÍNH NĂNG CỐT LÕI' : 'CORE CAPABILITIES'}
              </div>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(26px, 3.5vw, 38px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '-0.02em',
                  lineHeight: 1.25,
                  margin: 0,
                }}
              >
                {isVi ? `Mọi công cụ bạn cần để dẫn đầu phân khúc ${studio.name}` : `Every Tool Needed to Lead in ${studio.name}`}
              </h2>
            </div>

            <Link
              href="/features"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 20px',
                borderRadius: '999px',
                backgroundColor: '#F0FDFA',
                border: '1px solid #CCFBF1',
                color: '#0D9488',
                fontSize: '14px',
                fontWeight: 700,
                textDecoration: 'none',
                fontFamily: 'var(--font-inter)',
                transition: 'all 150ms ease',
              }}
            >
              <span>{isVi ? 'Khám phá 13 phân hệ tính năng' : 'Explore all 13 feature modules'}</span>
              <ArrowRight size={14} weight="bold" />
            </Link>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '28px',
            }}
          >
            {standardCapabilities.map((cap, idx) => {
              const IconComponent = cap.icon
              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    gap: '16px',
                    alignItems: 'flex-start',
                  }}
                >
                  <div
                    style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '12px',
                      backgroundColor: '#F0FDFA',
                      border: '1px solid #CCFBF1',
                      color: '#0D9488',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: '2px',
                    }}
                  >
                    <IconComponent size={22} weight="bold" />
                  </div>
                  <div>
                    <h3
                      style={{
                        fontFamily: 'var(--font-manrope)',
                        fontSize: '17px',
                        fontWeight: 700,
                        color: '#0F172A',
                        marginBottom: '6px',
                      }}
                    >
                      {cap.title}
                    </h3>
                    <p
                      style={{
                        fontFamily: 'var(--font-inter)',
                        fontSize: '14px',
                        color: '#64748B',
                        lineHeight: 1.6,
                        margin: 0,
                      }}
                    >
                      {cap.desc}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 6. SPOTLIGHT CASE STUDY / SUCCESS STORY */}
      {/* ========================================================================= */}
      <section style={{ backgroundColor: '#F8FAFC', padding: '90px 24px', borderBottom: '1px solid #E2E8F0' }}>
        <div style={{ maxWidth: '1160px', margin: '0 auto' }}>
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '28px',
              border: '1px solid #E2E8F0',
              padding: '48px',
              boxShadow: '0 8px 30px rgba(0, 0, 0, 0.04)',
              display: 'grid',
              gridTemplateColumns: 'repeat(12, 1fr)',
              gap: '40px',
              alignItems: 'center',
            }}
            className="spotlight-card"
          >
            {/* Left Story Column */}
            <div style={{ gridColumn: 'span 7' }} className="spotlight-left">
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '4px 12px',
                  borderRadius: '999px',
                  backgroundColor: '#F0FDFA',
                  border: '1px solid #CCFBF1',
                  color: '#0D9488',
                  fontSize: '12px',
                  fontWeight: 700,
                  marginBottom: '20px',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <Sparkle size={14} weight="fill" />
                <span>{isVi ? 'CÂU CHUYỆN KHÁCH HÀNG TIÊU BIỂU' : 'FEATURED CASE STUDY'}</span>
              </div>

              <blockquote
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(18px, 2.2vw, 24px)',
                  fontWeight: 700,
                  color: '#0F172A',
                  lineHeight: 1.45,
                  letterSpacing: '-0.02em',
                  marginBottom: '28px',
                  marginInline: 0,
                }}
              >
                “{studio.testimonial.quote}”
              </blockquote>

              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '32px' }}>
                <div
                  style={{
                    width: '48px',
                    height: '48px',
                    borderRadius: '50%',
                    backgroundColor: '#2DD4BF',
                    color: '#090D16',
                    fontFamily: 'var(--font-manrope)',
                    fontWeight: 800,
                    fontSize: '18px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {studio.testimonial.author.slice(0, 1)}
                </div>
                <div>
                  <div style={{ fontFamily: 'var(--font-manrope)', fontWeight: 700, fontSize: '16px', color: '#0F172A' }}>
                    {studio.testimonial.author}
                  </div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13.5px', color: '#64748B' }}>
                    {studio.testimonial.role} • {studio.testimonial.studioName} ({studio.testimonial.location})
                  </div>
                </div>
              </div>

              {/* 2 Big Stat Badges */}
              <div style={{ display: 'flex', gap: '28px', borderTop: '1px solid #F1F5F9', paddingTop: '24px' }}>
                <div>
                  <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '28px', fontWeight: 800, color: '#0D9488' }}>
                    {studio.stats.growth}
                  </div>
                  <div style={{ fontSize: '13px', color: '#64748B', fontFamily: 'var(--font-inter)' }}>
                    {studio.stats.growthLabel}
                  </div>
                </div>
                <div>
                  <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '28px', fontWeight: 800, color: '#0F172A' }}>
                    {studio.stats.retention}
                  </div>
                  <div style={{ fontSize: '13px', color: '#64748B', fontFamily: 'var(--font-inter)' }}>
                    {studio.stats.retentionLabel}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Photo Column */}
            <div
              style={{
                gridColumn: 'span 5',
                height: '360px',
                borderRadius: '20px',
                overflow: 'hidden',
                position: 'relative',
              }}
              className="spotlight-right"
            >
              <img
                src={spotlightImage}
                alt={`${studio.name} Space`}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 7. SWITCH STUDIO CATEGORY PILL BAR */}
      {/* ========================================================================= */}
      <section style={{ padding: '36px 24px', backgroundColor: '#FFFFFF', borderBottom: '1px solid #E2E8F0' }}>
        <div style={{ maxWidth: '1160px', margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: '16px' }}>
            <span style={{ fontSize: '13px', color: '#64748B', fontFamily: 'var(--font-inter)', fontWeight: 600 }}>
              {isVi ? 'Khám phá giải pháp chuyên sâu cho các bộ môn khác:' : 'Explore purpose-built solutions for other disciplines:'}
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
              justifyContent: 'center',
            }}
          >
            {allStudios.map((s) => (
              <Link
                key={s.slug}
                href={`/studios/${s.slug}`}
                style={{
                  display: 'inline-block',
                  padding: '7px 16px',
                  borderRadius: '999px',
                  fontSize: '13px',
                  fontWeight: 600,
                  textDecoration: 'none',
                  fontFamily: 'var(--font-inter)',
                  border: s.slug === studio.slug ? '1px solid #0D9488' : '1px solid #E2E8F0',
                  backgroundColor: s.slug === studio.slug ? '#F0FDFA' : '#FFFFFF',
                  color: s.slug === studio.slug ? '#0D9488' : '#475569',
                  transition: 'all 150ms ease',
                }}
              >
                {s.name}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 8. FAQ SECTION */}
      {/* ========================================================================= */}
      {studio.faqs && studio.faqs.length > 0 && (
        <section
          style={{
            backgroundColor: '#FFFFFF',
            padding: '96px 24px 108px',
            borderTop: '1px solid #E2E8F0',
            borderBottomLeftRadius: '44px',
            borderBottomRightRadius: '44px',
          }}
        >
          <div style={{ maxWidth: '800px', margin: '0 auto' }}>
            <div style={{ textAlign: 'center', marginBottom: '44px' }}>
              <div
                style={{
                  fontSize: '12.5px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: '#0D9488',
                  marginBottom: '10px',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                {isVi ? 'HỎI ĐÁP PHỔ BIẾN' : 'FREQUENTLY ASKED QUESTIONS'}
              </div>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(24px, 3vw, 34px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '-0.02em',
                }}
              >
                {isVi ? 'Những điều bạn cần biết khi bắt đầu cùng STUVIN' : 'Everything you need to know before getting started'}
              </h2>
              <p style={{ fontSize: '15px', color: '#64748B', fontFamily: 'var(--font-inter)', marginTop: '8px' }}>
                {isVi ? `Giải đáp các câu hỏi thường gặp của các chủ studio ${studio.name}` : `Frequently asked questions from ${studio.name} studio owners`}
              </p>
            </div>

            <FaqAccordion items={studio.faqs} />
          </div>
        </section>
      )}
      </div>

      {/* ========================================================================= */}
      {/* 9. PRE-FOOTER CTA (STICKY REVEAL CURTAIN LIKE HOMEPAGE) */}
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
          bgImage={curtainBg}
          altText={`STUVIN - ${studio.name}`}
          eyebrow={isVi ? `THIẾT KẾ CHO ${studio.name.toUpperCase()}` : `PURPOSE-BUILT FOR ${studio.name.toUpperCase()}`}
          title={isVi ? `Sẵn sàng phát triển ${studio.name} cùng STUVIN?` : `Ready to scale your ${studio.name} with STUVIN?`}
          subtitle={isVi ? `Gia nhập cộng đồng hơn 500+ studio ${studio.name} hàng đầu Việt Nam đang tối ưu vận hành và bứt phá doanh thu mỗi ngày.` : `Join 500+ leading boutique fitness studios optimizing operations and growing recurring revenue daily.`}
          ctaText={isVi ? 'Tạo Studio Miễn Phí' : 'Get Started Free'}
          ctaHref="/register"
          secondaryCtaText={isVi ? 'Xem Bảng Giá' : 'View Pricing'}
          secondaryCtaHref="/pricing"
          minHeight="880px"
          paddingTop="280px"
          paddingBottom="160px"
          objectPosition="50% 15%"
          isHomepage={true}
        />
      </div>

      {/* ========================================================================= */}
      {/* 10. PUBLIC FOOTER (Attached in flow below reveal) */}
      {/* ========================================================================= */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media (max-width: 900px) {
              .bento-card-half {
                grid-column: span 12 !important;
              }
              .bento-split-left {
                grid-column: span 12 !important;
              }
              .bento-split-right {
                grid-column: span 12 !important;
                height: 220px !important;
              }
              .spotlight-left {
                grid-column: span 12 !important;
              }
              .spotlight-right {
                grid-column: span 12 !important;
                height: 240px !important;
              }
              .spotlight-card {
                padding: 28px !important;
              }
            }
            @media (max-width: 640px) {
              .studio-hero-vignette {
                background: linear-gradient(180deg, rgba(15, 23, 42, 0.94) 0%, rgba(15, 23, 42, 0.82) 100%) !important;
              }
            }
          `,
        }}
      />
    </div>
  )
}
