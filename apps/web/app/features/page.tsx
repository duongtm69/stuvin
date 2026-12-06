import React from 'react'
import Link from 'next/link'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import {
  CalendarCheck,
  Receipt,
  CheckCircle,
  CurrencyDollar,
  Users,
  Megaphone,
  UsersThree,
  ChartLineUp,
  ArrowRight,
  Sparkle,
  Check,
} from '@phosphor-icons/react/dist/ssr'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'
  return {
    title: isVi
      ? 'Tính Năng Nền Tảng | STUVIN Studio Management Platform'
      : 'Platform Features | STUVIN Studio Management Platform',
    description: isVi
      ? 'Khám phá đầy đủ 8 phân hệ vận hành cốt lõi cho Studio Yoga, Pilates, Fitness và Dance: Xếp lịch, POS, Điểm danh, Tính lương, CRM, Marketing, Cộng đồng & Báo cáo.'
      : 'Explore all 8 core operational modules for Yoga, Pilates, Fitness, and Dance studios: Scheduling, POS, Attendance, Payroll, CRM, Marketing, Community & Analytics.',
  }
}

interface FeatureItem {
  id: string
  titleVi: string
  titleEn: string
  subtitleVi: string
  subtitleEn: string
  descriptionVi: string
  descriptionEn: string
  highlightsVi: string[]
  highlightsEn: string[]
  icon: React.ElementType
  color: string
  bg: string
  badgeVi: string
  badgeEn: string
}

const CORE_FEATURES: FeatureItem[] = [
  {
    id: 'schedule',
    titleVi: 'Lịch học & Đặt chỗ thông minh',
    titleEn: 'Smart Class Scheduling & Booking',
    subtitleVi: 'Tối ưu công suất phòng tập & quản lý danh sách chờ tự động',
    subtitleEn: 'Maximize studio capacity with automated waitlist backfills',
    descriptionVi:
      'Thiết lập lịch lớp định kỳ, ca học cá nhân 1:1, quản lý danh sách chờ tự động đôn học viên khi có người hủy sát giờ.',
    descriptionEn:
      'Configure recurring group classes, 1-on-1 private appointments, and automated waitlist backfills when last-minute cancellations occur.',
    highlightsVi: [
      'Xếp lịch ca học theo tuần, phân công HLV và phòng tập',
      'Tự động kích hoạt hàng chờ và gửi thông báo khi có chỗ trống',
      'Đồng bộ lịch theo thời gian thực tới Cổng học viên và Ứng dụng di động',
    ],
    highlightsEn: [
      'Weekly timetable matrix by instructor, room, and discipline',
      'Automated waitlist notifications and instant spot promotions',
      'Real-time timetable synchronization with student portals and mobile apps',
    ],
    icon: CalendarCheck,
    color: '#4F46E5',
    bg: '#EEF2FF',
    badgeVi: 'Xếp lịch & Đặt chỗ',
    badgeEn: 'Scheduling & Booking',
  },
  {
    id: 'pos',
    titleVi: 'Bán Lẻ & Thu Ngân Tại Quầy',
    titleEn: 'Front-Desk POS & Retail Sales',
    subtitleVi: 'Thanh toán tức thì với đối soát tự động VietQR',
    subtitleEn: 'Instant touch register checkout with automated VietQR reconciliation',
    descriptionVi:
      'Giao diện bán hàng tối ưu cho màn hình cảm ứng tại quầy tiếp đón. Bán thẻ buổi, gói hội viên, dịch vụ và sản phẩm bán lẻ chỉ trong 5 giây.',
    descriptionEn:
      'Touch-optimized register for front desks. Sell punch passes, membership tiers, water, and accessories in under 5 seconds.',
    highlightsVi: [
      'Tạo mã VietQR động theo đơn hàng, tự động nhận diện thanh toán',
      'Áp dụng mã giảm giá, voucher khuyến mãi và chia nhỏ đợt thanh toán',
      'In hóa đơn nhiệt và gửi biên lai điện tử qua tin nhắn/Email',
    ],
    highlightsEn: [
      'Dynamic VietQR generation per order with instant automated reconciliation',
      'Apply promotional discounts, gift vouchers, and split payment methods',
      'Thermal receipt printing and paperless digital receipts via SMS/Email',
    ],
    icon: Receipt,
    color: '#16A34A',
    bg: '#DCFCE7',
    badgeVi: 'Bán hàng tại quầy',
    badgeEn: 'Front-Desk POS',
  },
  {
    id: 'attendance',
    titleVi: 'Điểm Danh 1-Chạm & Check-in QR',
    titleEn: '1-Tap Attendance & QR Check-in',
    subtitleVi: 'Kiểm soát ra vào chính xác & tự động trừ buổi tập',
    subtitleEn: 'Flawless access control and automated credit balance deduction',
    descriptionVi:
      'Điểm danh học viên nhanh chóng bằng mã QR hoặc danh sách ca học. Tự động kiểm tra điều kiện gói tập và hạn sử dụng trước khi cho phép vào lớp.',
    descriptionEn:
      'Fast member verification via dynamic QR codes or class rosters. Automatically checks pass eligibility and active balance before admitting.',
    highlightsVi: [
      'Điểm danh 1 chạm tại quầy hoặc máy tính bảng đặt tại cửa',
      'Tự động trừ số buổi trong thẻ hoặc ghi nhận trạng thái vắng mặt',
      'Thông báo tức thì cho học viên khi ca học được điểm danh',
    ],
    highlightsEn: [
      '1-tap check-in at front desk or on entrance self-service kiosks',
      'Automatically deducts pass credits or flags no-show status',
      'Instant mobile push confirmation when member is checked in',
    ],
    icon: CheckCircle,
    color: '#0284C7',
    bg: '#E0F2FE',
    badgeVi: 'Điểm danh & Thẻ tập',
    badgeEn: 'Attendance & Access',
  },
  {
    id: 'payroll',
    titleVi: 'Bảng Lương & Thù Lao Giáo Viên',
    titleEn: 'Instructor Compensation & Payroll',
    subtitleVi: 'Tự động tính lương ca dạy, hoa hồng và phụ cấp',
    subtitleEn: 'Automated shift wages, headcount splits, and sales commissions',
    descriptionVi:
      'Hệ thống tự động tính toán thù lao theo từng ca dạy hoàn thành, mức lương cơ bản, thưởng số lượng học viên và các khoản phụ cấp đặc biệt.',
    descriptionEn:
      'Automatically tallies instructor compensation based on completed teaching shifts, base rates, student attendance bonuses, and private splits.',
    highlightsVi: [
      'Cấu hình công thức lương linh hoạt cho từng giáo viên / HLV',
      'Tổng hợp số ca dạy thực tế và các buổi dạy thay chính xác 100%',
      'Quy trình phê duyệt bảng lương chặt chẽ và xuất file báo cáo ngân hàng',
    ],
    highlightsEn: [
      'Flexible wage calculation formulas tailored per coach and discipline',
      '100% verified attendance rosters and automated substitution credits',
      'Structured approval workflow and 1-click bank transfer file export',
    ],
    icon: CurrencyDollar,
    color: '#D97706',
    bg: '#FEF3C7',
    badgeVi: 'Lương & Thưởng',
    badgeEn: 'Payroll & Splits',
  },
  {
    id: 'crm',
    titleVi: 'CRM & Phễu Chuyển Đổi Khách Hàng',
    titleEn: 'Member CRM & Conversion Funnels',
    subtitleVi: 'Theo dõi khách tiềm năng từ buổi tập thử đến hội viên',
    subtitleEn: 'Track prospective clients from initial trial booking to active pass holder',
    descriptionVi:
      'Quản lý toàn diện hành trình tư vấn khách hàng qua bảng phân cấp trực quan. Ghi nhận lịch sử tương tác, cuộc gọi, ghi chú và tỷ lệ chuyển đổi.',
    descriptionEn:
      'Full lifecycle lead management on visual stages. Log interaction touchpoints, calls, fitness notes, and trial-to-paid conversion metrics.',
    highlightsVi: [
      'Phễu tư vấn tùy chỉnh theo từng mô hình studio',
      'Theo dõi sát sao học viên đăng ký tập thử',
      'Chuyển đổi 1-click từ khách tiềm năng sang Hồ sơ hội viên chính thức',
    ],
    highlightsEn: [
      'Customizable sales stages adapted to your studio modality',
      'Detailed tracking of trial workout bookings and feedback notes',
      '1-click conversion from lead inquiry to official active member profile',
    ],
    icon: Users,
    color: '#7C3AED',
    bg: '#F5F3FF',
    badgeVi: 'CRM & Chăm sóc',
    badgeEn: 'CRM & Retention',
  },
  {
    id: 'marketing',
    titleVi: 'Tiếp Thị & Tự Động Hóa Quy Trình',
    titleEn: 'Marketing & Automated Workflows',
    subtitleVi: 'Gửi tin nhắn Zalo, SMS, Email tự động đúng thời điểm',
    subtitleEn: 'Automated Zalo, SMS, and Email messaging delivered at the perfect moment',
    descriptionVi:
      'Tự động hóa các chiến dịch tiếp thị: nhắc lịch học, chúc mừng sinh nhật, thông báo gia hạn gói tập và chăm sóc khách hàng có nguy cơ rời bỏ.',
    descriptionEn:
      'Automate communication campaigns: schedule reminders, birthday blessings, pass expiry warnings, and at-risk win-back sequences.',
    highlightsVi: [
      'Trình tạo kịch bản tự động hóa trực quan',
      'Thư viện mẫu thông báo chuẩn cho Email, SMS và Zalo ZNS',
      'Phân khúc học viên theo mức độ hoạt động và hạn thẻ tập',
    ],
    highlightsEn: [
      'Visual automated workflow builder with customizable delay triggers',
      'Curated message templates for verified Zalo ZNS, SMS, and Email',
      'Smart member segmentation based on attendance frequency and pass expiry',
    ],
    icon: Megaphone,
    color: '#EA580C',
    bg: '#FFEDD5',
    badgeVi: 'Tiếp thị tự động',
    badgeEn: 'Lifecycle Marketing',
  },
  {
    id: 'community',
    titleVi: 'Cộng Đồng & Bảng Tin Gắn Kết',
    titleEn: 'Community & Member Engagement Feed',
    subtitleVi: 'Không gian chia sẻ và xây dựng cộng đồng học viên trung thành',
    subtitleEn: 'Private social space for inspiring student connection and loyalty',
    descriptionVi:
      'Kênh tương tác nội bộ dành riêng cho học viên của Studio. Đăng tải thông báo, bài viết hướng dẫn luyện tập, thử thách hàng tháng và sự kiện.',
    descriptionEn:
      'Dedicated social feed inside your studio branded app. Post schedule updates, pose technique breakdowns, monthly challenges, and social events.',
    highlightsVi: [
      'Bảng tin thảo luận, chia sẻ hình ảnh và tương tác giữa các học viên',
      'Phân quyền xem bài viết theo từng hạng thẻ hội viên',
      'Tạo thử thách tập luyện để gia tăng tỷ lệ tái tục gói',
    ],
    highlightsEn: [
      'Social feed for photo sharing, workout achievements, and community chatter',
      'Audience scoping by membership tier or workshop registration',
      'Community challenges designed to drive workout frequency and pass renewals',
    ],
    icon: UsersThree,
    color: '#059669',
    bg: '#D1FAE5',
    badgeVi: 'Cộng đồng học viên',
    badgeEn: 'Member Community',
  },
  {
    id: 'analytics',
    titleVi: 'Báo Cáo & Phân Tích Chuyên Sâu',
    titleEn: 'Executive Reports & Deep Analytics',
    subtitleVi: 'Nắm bắt sức khỏe tài chính và tỷ lệ lấp đầy phòng tập',
    subtitleEn: 'Live visibility into cash flow, revenue health, and class fill rates',
    descriptionVi:
      'Báo cáo doanh thu theo thời gian thực, tỷ lệ duy trì học viên, hiệu suất giáo viên và các khung giờ học được yêu thích nhất.',
    descriptionEn:
      'Real-time gross turnover metrics, cohort retention rates, teacher utilization benchmarks, and prime-time heatmaps.',
    highlightsVi: [
      'Bảng điều khiển chỉ số trực quan cập nhật tức thời',
      'Phân tích chi tiết doanh thu theo gói tập, chi nhánh và giáo viên',
      'Dự báo doanh thu định kỳ và cảnh báo học viên ngừng tập',
    ],
    highlightsEn: [
      'Live KPI dashboards updated with every completed transaction',
      'Granular revenue breakdowns by package type, branch, and coach',
      'Recurring revenue forecasts and early warning churn indicators',
    ],
    icon: ChartLineUp,
    color: '#2563EB',
    bg: '#DBEAFE',
    badgeVi: 'Báo cáo & Dữ liệu',
    badgeEn: 'Reports & Analytics',
  },
]

export default async function FeaturesPage() {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  return (
    <div style={{ backgroundColor: '#0F172A', color: '#F8FAFC', minHeight: '100dvh', fontFamily: 'var(--font-inter)' }}>
      <PublicNavbar />

      <main
        id="curtain-upper"
        style={{
          paddingTop: '120px',
          paddingBottom: '96px',
          position: 'relative',
          zIndex: 10,
          backgroundColor: '#0F172A',
          borderBottomLeftRadius: '44px',
          borderBottomRightRadius: '44px',
          boxShadow: '0 32px 64px -16px rgba(0, 0, 0, 0.45)',
        }}
      >
        {/* Header Hero */}
        <section style={{ maxWidth: '1200px', margin: '0 auto', padding: '0 24px', textAlign: 'center', marginBottom: '64px' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 14px',
              borderRadius: '999px',
              backgroundColor: 'rgba(79, 70, 229, 0.15)',
              color: '#818CF8',
              fontSize: '13px',
              fontWeight: 700,
              marginBottom: '16px',
              border: '1px solid rgba(99, 102, 241, 0.3)',
            }}
          >
            <Sparkle size={15} weight="fill" />
            <span>{isVi ? 'NỀN TẢNG QUẢN LÝ STUDIO TOÀN DIỆN THẾ HỆ MỚI' : 'NEXT-GENERATION UNIFIED STUDIO PLATFORM'}</span>
          </div>

          <h1
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: 'clamp(32px, 5vw, 54px)',
              fontWeight: 800,
              color: '#FFFFFF',
              lineHeight: 1.15,
              marginBottom: '20px',
              letterSpacing: '-0.02em',
            }}
          >
            {isVi ? 'Mọi Công Cụ Vận Hành Studio Trong Một Nền Tảng' : 'Every Studio Operating Tool on One Unified Platform'}
          </h1>

          <p
            style={{
              fontSize: '18px',
              color: '#94A3B8',
              maxWidth: '740px',
              margin: '0 auto 32px',
              lineHeight: 1.6,
            }}
          >
            {isVi
              ? 'STUVIN tích hợp trọn vẹn 8 phân hệ cốt lõi giúp các Studio Yoga, Pilates, Fitness và Dance tối ưu hóa năng suất, tăng doanh thu và mang lại trải nghiệm xuất sắc cho học viên.'
              : 'STUVIN unifies core modules empowering Yoga, Pilates, Fitness, and Dance studios to maximize utilization, grow recurring revenue, and deliver seamless member hospitality.'}
          </p>

          <div style={{ display: 'flex', justifyContent: 'center', gap: '14px', flexWrap: 'wrap' }}>
            <Link
              href="/pricing"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '12px 26px',
                borderRadius: '10px',
                backgroundColor: '#4F46E5',
                color: '#FFFFFF',
                fontSize: '15px',
                fontWeight: 700,
                textDecoration: 'none',
                boxShadow: '0 4px 14px rgba(79, 70, 229, 0.4)',
              }}
            >
              <span>{isVi ? 'Xem Bảng Giá & Đăng Ký' : 'View Pricing & Get Started'}</span>
              <ArrowRight size={16} weight="bold" />
            </Link>
            <Link
              href="/register?type=demo"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '12px 24px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                color: '#FFFFFF',
                fontSize: '15px',
                fontWeight: 600,
                textDecoration: 'none',
                border: '1px solid rgba(255, 255, 255, 0.15)',
              }}
            >
              <span>{isVi ? 'Đặt Lịch Trải Nghiệm Demo' : 'Book a Live 1-on-1 Demo'}</span>
            </Link>
          </div>

          {/* Quick Stats Bar */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: '20px',
              maxWidth: '900px',
              margin: '48px auto 0',
              padding: '24px',
              backgroundColor: 'rgba(255, 255, 255, 0.03)',
              borderRadius: '16px',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#818CF8', fontFamily: 'var(--font-manrope)' }}>8+</div>
              <div style={{ fontSize: '13px', color: '#94A3B8' }}>{isVi ? 'Phân hệ vận hành' : 'Operating Modules'}</div>
            </div>
            <div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#34D399', fontFamily: 'var(--font-manrope)' }}>100%</div>
              <div style={{ fontSize: '13px', color: '#94A3B8' }}>{isVi ? 'Tự động hóa' : 'Automated Workflows'}</div>
            </div>
            <div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#F472B6', fontFamily: 'var(--font-manrope)' }}>0đ</div>
              <div style={{ fontSize: '13px', color: '#94A3B8' }}>{isVi ? 'Chi phí cài đặt' : 'Setup Cost'}</div>
            </div>
            <div>
              <div style={{ fontSize: '28px', fontWeight: 800, color: '#FBBF24', fontFamily: 'var(--font-manrope)' }}>24/7</div>
              <div style={{ fontSize: '13px', color: '#94A3B8' }}>{isVi ? 'Hỗ trợ kỹ thuật' : 'Dedicated Support'}</div>
            </div>
          </div>
        </section>

        {/* Features List Cards */}
        <section style={{ maxWidth: '1200px', margin: '0 auto', padding: '0 24px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>
            {CORE_FEATURES.map((feature, idx) => {
              const IconComponent = feature.icon
              const isEven = idx % 2 === 0
              return (
                <div
                  key={feature.id}
                  id={feature.id}
                  style={{
                    backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    borderRadius: '24px',
                    padding: '40px',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                    gap: '40px',
                    alignItems: 'center',
                    direction: isEven ? 'ltr' : 'ltr',
                  }}
                >
                  {/* Left Column: Info */}
                  <div>
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '4px 12px',
                        borderRadius: '999px',
                        backgroundColor: `${feature.color}22`,
                        color: feature.color,
                        fontSize: '12px',
                        fontWeight: 700,
                        marginBottom: '14px',
                        border: `1px solid ${feature.color}44`,
                      }}
                    >
                      <span>{isVi ? feature.badgeVi : feature.badgeEn}</span>
                    </div>

                    <h2
                      style={{
                        fontFamily: 'var(--font-manrope)',
                        fontSize: 'clamp(24px, 3vw, 32px)',
                        fontWeight: 800,
                        color: '#FFFFFF',
                        lineHeight: 1.25,
                        marginBottom: '8px',
                      }}
                    >
                      {isVi ? feature.titleVi : feature.titleEn}
                    </h2>

                    <div
                      style={{
                        fontSize: '15px',
                        color: feature.color,
                        fontWeight: 600,
                        marginBottom: '16px',
                      }}
                    >
                      {isVi ? feature.subtitleVi : feature.subtitleEn}
                    </div>

                    <p
                      style={{
                        fontSize: '15px',
                        color: '#94A3B8',
                        lineHeight: 1.6,
                        marginBottom: '24px',
                      }}
                    >
                      {isVi ? feature.descriptionVi : feature.descriptionEn}
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {(isVi ? feature.highlightsVi : feature.highlightsEn).map((h, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', color: '#CBD5E1' }}>
                          <div
                            style={{
                              width: '20px',
                              height: '20px',
                              borderRadius: '50%',
                              backgroundColor: `${feature.color}22`,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <Check size={12} weight="bold" color={feature.color} />
                          </div>
                          <span>{h}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Right Column: Visual Accent */}
                  <div
                    style={{
                      backgroundColor: 'rgba(255, 255, 255, 0.02)',
                      border: '1px solid rgba(255, 255, 255, 0.06)',
                      borderRadius: '16px',
                      padding: '48px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minHeight: '260px',
                      textAlign: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: '80px',
                        height: '80px',
                        borderRadius: '24px',
                        backgroundColor: feature.bg,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginBottom: '20px',
                      }}
                    >
                      <IconComponent size={42} weight="duotone" color={feature.color} />
                    </div>
                    <div style={{ fontFamily: 'var(--font-manrope)', fontWeight: 800, fontSize: '18px', color: '#FFFFFF', marginBottom: '6px' }}>
                      {isVi ? feature.titleVi : feature.titleEn}
                    </div>
                    <div style={{ fontSize: '13px', color: '#64748B', maxWidth: '280px' }}>
                      {isVi ? 'Đồng bộ hóa theo thời gian thực trên Cổng Web và Ứng dụng Di động' : 'Real-time synchronization across Web Portal & Mobile Apps'}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </main>

      {/* Pre-Footer CTA */}
      <div id="wrap-footer-reveal" style={{ position: 'sticky', bottom: 0, zIndex: 1 }}>
        <PublicPreFooterCTA
          variant="centered-dark"
          bgImage={null}
          title={isVi ? 'Sẵn sàng số hóa toàn diện Studio của bạn?' : 'Ready to Elevate Your Studio Operations?'}
          subtitle={isVi ? 'Bắt đầu sử dụng STUVIN miễn phí ngay hôm nay. Không yêu cầu thẻ tín dụng, sẵn sàng sau 5 phút.' : 'Get started with STUVIN free today. No credit card required, ready in 5 minutes.'}
          ctaText={isVi ? 'Tạo Tài Khoản Miễn Phí' : 'Get Started Free'}
          ctaHref="/register"
          secondaryCtaText={isVi ? 'Liên Hệ Tư Vấn' : 'Contact Sales'}
          secondaryCtaHref="/contact"
          isHomepage={false}
        />
      </div>

      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>
    </div>
  )
}
