'use client'

/**
 * apps/web/app/(dashboard)/apps/apps-client.tsx
 *
 * App Store Marketplace — chuẩn STUVIN.
 * Cards, modal 3-button (Open app / App settings / Deactivate app),
 * real DB activate/deactivate, plan gating (Free/Starter/Pro/Scale)
 */

import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ShareNetwork,
  CheckCircle,
  Gear,
  ArrowSquareOut,
  MagnifyingGlass,
  X,
  LockSimple,
  ProhibitInset,
  ArrowsClockwise,
  CheckSquare,
  WarningCircle,
  Check,
  ArrowRight,
  CalendarBlank,
  Receipt,
  CalendarCheck,
  Storefront,
  QrCode,
  UsersThree,
  CreditCard,
  Tray,
  Money,
  Target,
  ClipboardText,
  Medal,
  Handshake,
  Lightning,
  Sparkle,
  ChartBar,
  PlayCircle,
  Star,
  BookOpenText,
  Robot,
  Globe,
  type Icon as PhosphorIcon,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'
import { PLAN_NAMES } from '@/lib/config/plan-display'
import { TUITION_APPLICATION_ID, TUITION_APPLICATION_METADATA } from '@/lib/config/application-catalog'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { matchesScopedPermission } from '@stuvin/auth/permission-match'
import { applicationQueryKey, changeApplication, readApplicationState, sameApplicationScope, type ApplicationScope, type ApplicationState, type ApplicationAcknowledgement } from '@/lib/application-client'

// ── Types ─────────────────────────────────────────────────────────────────

export type AppLifecycle = 'AVAILABLE' | 'TRIAL' | 'ACTIVE' | 'CONFIG_REQUIRED' | 'INACTIVE'
export type CommercialTierRequired = 'FREE' | 'STARTER' | 'PRO' | 'SCALE'

export interface AppItem {
  id: string
  name: string
  nameVi?: string
  tagline: string
  taglineVi?: string
  description: string
  descriptionVi?: string
  category: 'PAYMENTS' | 'MARKETING' | 'OPERATIONS' | 'STUDENTS' | 'ANALYTICS'
  developer: string
  version: string
  Icon: PhosphorIcon
  iconContainerClass: string
  requiredPlan: CommercialTierRequired
  deepLink?: string
  settingsLink?: string
  features: string[]
  featuresVi?: string[]
  /** If true, this app is not yet available — shown greyed-out with Coming Soon badge */
  comingSoon?: boolean
}

// ── Plan tier mapping (DB enum → display) ─────────────────────────────────

const DB_TO_DISPLAY_PLAN = {
  FREE: 'FREE',
  STARTER: 'STARTER',
  PRO: 'PRO',
  SCALE: 'SCALE',
  PROFESSIONAL: 'PRO',
  ENTERPRISE: 'SCALE',
} as const

const PLAN_RANK: Record<CommercialTierRequired, number> = {
  FREE: 0,
  STARTER: 1,
  PRO: 2,
  SCALE: 3,
}

const PLAN_COLORS: Record<CommercialTierRequired, { bg: string; text: string; border: string }> = {
  FREE: { bg: 'bg-[var(--bg-surface-muted)]', text: 'text-[var(--text-secondary)]', border: 'border-[var(--border-default)]' },
  STARTER: { bg: 'bg-[var(--state-info-bg)]', text: 'text-[var(--state-info-text)]', border: 'border-[var(--state-info-border)]' },
  PRO: { bg: 'bg-violet-500/15', text: 'text-violet-700 dark:text-violet-300', border: 'border-violet-500/30' },
  SCALE: { bg: 'bg-[var(--state-warning-bg)]', text: 'text-[var(--state-warning-text)]', border: 'border-[var(--state-warning-border)]' },
}

// ── Apps Catalog ──────────────────────────────────────────────────────────

const APPS_CATALOG: AppItem[] = [
  // ── CORE / FREE ──
  {
    id: 'app-classes',
    name: 'Classes & Scheduling',
    nameVi: 'Lớp học & Lịch biểu',
    tagline: 'Create and manage classes, workshops, semesters',
    taglineVi: 'Tạo và quản lý lớp học, hội thảo, kỳ học',
    description: 'Core class scheduling system. Create recurring class schedules, manage capacity, track attendance, and provide an online booking portal for students.',
    descriptionVi: 'Hệ thống xếp lịch lớp học cốt lõi. Tạo lịch học lặp lại, quản lý sức chứa, điểm danh và cung cấp cổng đặt lịch trực tuyến cho học viên.',
    category: 'STUDENTS',
    developer: 'STUVIN Core',
    version: '3.0.0',
    Icon: CalendarBlank,
    iconContainerClass: 'bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/20',
    requiredPlan: 'FREE',
    deepLink: '/classes',
    settingsLink: '/settings?tab=offerings',
    features: [
      'Recurring class schedules with multi-room support',
      'Online booking portal for students',
      'Attendance tracking with QR check-in',
      'Waitlist management and auto-fill',
    ],
    featuresVi: [
      'Lịch lớp định kỳ hỗ trợ nhiều phòng tập',
      'Cổng đặt lịch trực tuyến cho học viên',
      'Điểm danh lớp học bằng mã QR',
      'Quản lý danh sách chờ và tự động lấp chỗ',
    ],
  },
  {
    id: TUITION_APPLICATION_ID,
    ...TUITION_APPLICATION_METADATA,
    nameVi: 'Học phí & Trả góp',
    tagline: 'Tuition settings for courses and semesters',
    taglineVi: 'Thiết lập học phí cho khóa học và kỳ học',
    description: 'Set up tuition ledgers, installment dates, discounts and registration fees for courses and semesters. Review the configuration before applying it to a customer agreement.',
    descriptionVi: 'Thiết lập sổ học phí, lịch đóng trả góp, ưu đãi và phí ghi danh cho các khóa học, kỳ học. Kiểm tra kỹ cấu hình trước khi áp dụng cho thỏa thuận khách hàng.',
    category: 'PAYMENTS',
    developer: 'STUVIN Core',
    version: '0.1.0',
    Icon: Receipt,
    iconContainerClass: 'bg-blue-500/12 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border border-blue-500/20',
    deepLink: '/tuition-ledgers',
    settingsLink: '/tuition-ledgers',
    features: [
      'Create and edit tuition ledgers',
      'Configure exact amounts and currencies',
      'Set installment dates in the studio timezone',
      'Configure discounts and registration fees',
    ],
    featuresVi: [
      'Tạo và chỉnh sửa sổ học phí',
      'Cấu hình chính xác số tiền và đơn vị tiền tệ',
      'Cài đặt ngày đóng từng kỳ theo múi giờ studio',
      'Thiết lập chiết khấu và phí đăng ký',
    ],
  },
  {
    id: 'app-appointments',
    name: 'Appointments',
    nameVi: 'Lịch hẹn 1:1',
    tagline: 'Book private sessions with instructors',
    taglineVi: 'Đặt lịch tập riêng với huấn luyện viên',
    description: 'Allow students to book service appointments directly with instructors. Set availability windows, define service types, and sync with instructor calendars.',
    descriptionVi: 'Cho phép học viên đặt lịch hẹn dịch vụ trực tiếp với giáo viên. Thiết lập khung giờ trống, loại dịch vụ và đồng bộ lịch dạy.',
    category: 'STUDENTS',
    developer: 'STUVIN Core',
    version: '2.5.0',
    Icon: CalendarCheck,
    iconContainerClass: 'bg-sky-500/12 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400 border border-sky-500/20',
    requiredPlan: 'FREE',
    deepLink: '/appointments',
    settingsLink: '/settings?tab=offerings&sub=appointments',
    features: [
      'Student self-booking from public studio page',
      'Instructor availability windows and buffer time',
      'Automated booking confirmation via email',
      'Cancellation and rescheduling policy enforcement',
    ],
    featuresVi: [
      'Học viên tự đặt lịch trên trang công khai của studio',
      'Thiết lập khung giờ rảnh và thời gian nghỉ giữa ca cho giáo viên',
      'Tự động gửi email xác nhận đặt lịch',
      'Áp dụng chính sách hủy và đổi lịch tự động',
    ],
  },
  {
    id: 'app-pos',
    name: 'POS Counter Register',
    nameVi: 'Quầy thu ngân POS',
    tagline: 'Front desk register & in-person payments',
    taglineVi: 'Bán hàng tại quầy & thanh toán trực tiếp',
    description: 'Dedicated front desk payment register. Retail inventory, in-person package sales, and gift card issuance with automated VietQR bank reconciliation.',
    descriptionVi: 'Quầy thanh toán chuyên dụng cho lễ tân. Quản lý bán lẻ, bán gói tập trực tiếp và phát hành thẻ quà tặng kèm đối soát VietQR tự động.',
    category: 'PAYMENTS',
    developer: 'STUVIN Core',
    version: '2.4.0',
    Icon: Storefront,
    iconContainerClass: 'bg-orange-500/12 text-orange-600 dark:bg-orange-500/20 dark:text-orange-400 border border-orange-500/20',
    requiredPlan: 'FREE',
    deepLink: '/pos',
    settingsLink: '/settings?tab=payments',
    features: [
      'Multi-method payments: VietQR, Cash, Card',
      'Hardware barcode scanner support (USB/Bluetooth)',
      'Thermal receipt printing (80mm & 58mm)',
      'Retail inventory & promo code discounts',
    ],
    featuresVi: [
      'Đa phương thức thanh toán: VietQR, Tiền mặt, Thẻ',
      'Hỗ trợ máy quét mã vạch (USB/Bluetooth)',
      'In hóa đơn nhiệt khổ 80mm & 58mm',
      'Quản lý tồn kho bán lẻ & mã giảm giá',
    ],
  },
  {
    id: 'app-self-checkin',
    name: 'Self Check-in Kiosk',
    nameVi: 'Kiosk tự điểm danh',
    tagline: 'Let students check in at the front desk',
    taglineVi: 'Học viên tự điểm danh tại quầy lễ tân',
    description: 'A dedicated check-in page for a tablet or computer at your front desk. Students see upcoming classes and sign themselves in. No other dashboard pages can be accessed — safe to leave open.',
    descriptionVi: 'Màn hình điểm danh chuyên biệt cho máy tính bảng hoặc máy tính tại quầy lễ tân. Học viên xem các lớp sắp diễn ra và tự điểm danh an toàn, không thể truy cập các trang quản trị khác.',
    category: 'OPERATIONS',
    developer: 'STUVIN Core',
    version: '1.3.0',
    Icon: QrCode,
    iconContainerClass: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 border border-emerald-500/20',
    requiredPlan: 'FREE',
    deepLink: '/checkin',
    settingsLink: '/settings?tab=attendance',
    features: [
      'Dedicated full-screen kiosk page (tablet-safe)',
      'Real-time class & appointment display',
      'QR code self-scan check-in',
      'No access to any other dashboard pages',
    ],
    featuresVi: [
      'Giao diện toàn màn hình chuyên dụng cho máy tính bảng',
      'Hiển thị lớp học & lịch hẹn theo thời gian thực',
      'Tự quét mã QR để điểm danh nhanh',
      'Khóa quyền truy cập các trang quản trị khác',
    ],
  },
  {
    id: 'app-community',
    name: 'Community & Discussion Board',
    nameVi: 'Cộng đồng & Bảng tin',
    tagline: 'Private studio feed & community board',
    taglineVi: 'Mạng xã hội nội bộ & bảng tin studio',
    description: 'Private social feed for sharing workout tips, studio announcements, event schedules, and fostering student-instructor engagement through posts and comments.',
    descriptionVi: 'Không gian cộng đồng riêng tư để chia sẻ bí quyết tập luyện, thông báo của studio, lịch sự kiện và gắn kết học viên với huấn luyện viên qua bài viết, bình luận.',
    category: 'STUDENTS',
    developer: 'STUVIN Core',
    version: '1.4.0',
    Icon: UsersThree,
    iconContainerClass: 'bg-purple-500/12 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400 border border-purple-500/20',
    requiredPlan: 'STARTER',
    deepLink: '/community',
    settingsLink: '/community/tiers',
    features: [
      'Tiered access permissions based on active memberships',
      'Reactions, comments, media attachments, and pinned posts',
      'Staff moderation dashboard for community content',
    ],
    featuresVi: [
      'Phân quyền truy cập theo hạng thẻ hội viên đang hoạt động',
      'Hỗ trợ thả cảm xúc, bình luận, đính kèm ảnh/video và ghim bài viết',
      'Bảng kiểm duyệt nội dung cộng đồng cho nhân viên',
    ],
  },
  // ── STARTER ──
  {
    id: 'app-memberships',
    name: 'Memberships & Recurring Billing',
    nameVi: 'Gói hội viên & Thu phí định kỳ',
    tagline: 'Automated recurring membership packages',
    taglineVi: 'Gói hội viên tự động gia hạn định kỳ',
    description: 'Create and manage recurring membership plans with automatic billing. Track member status, apply discounts, and handle pause/cancel requests with smart dunning.',
    descriptionVi: 'Tạo và quản lý các gói hội viên gia hạn tự động. Theo dõi trạng thái hội viên, áp dụng ưu đãi, xử lý tạm dừng/hủy gói và nhắc thanh toán thông minh.',
    category: 'PAYMENTS',
    developer: 'STUVIN Core',
    version: '2.1.0',
    Icon: CreditCard,
    iconContainerClass: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 border border-emerald-500/20',
    requiredPlan: 'STARTER',
    deepLink: '/memberships',
    settingsLink: '/settings?tab=memberships',
    features: [
      'Automated monthly/weekly recurring billing',
      'Membership pause, cancel, and reinstatement flows',
      'Smart dunning for failed payment retries',
      'Member-only access gates for classes and content',
    ],
    featuresVi: [
      'Tự động lập hóa đơn định kỳ hàng tháng/hàng tuần',
      'Quy trình tạm dừng, hủy và kích hoạt lại gói hội viên',
      'Tự động nhắc và thử thu lại các giao dịch thanh toán lỗi',
      'Giới hạn quyền tham gia lớp hoặc nội dung dành riêng cho hội viên',
    ],
  },
  {
    id: 'app-inbox',
    name: 'Omnichannel Studio Inbox',
    nameVi: 'Hộp thư đa kênh Studio',
    tagline: 'Unified customer communication hub',
    taglineVi: 'Trung tâm chăm sóc & nhắn tin khách hàng tập trung',
    description: 'Unified messaging inbox aggregating Email, Zalo ZNS, and In-App notifications with internal notes and team delegation. Full conversation history in customer profiles.',
    descriptionVi: 'Hộp thư hợp nhất gom Email, Zalo ZNS và tin nhắn ứng dụng cùng ghi chú nội bộ và phân công xử lý. Lưu toàn bộ lịch sử hội thoại ngay trong hồ sơ khách hàng.',
    category: 'OPERATIONS',
    developer: 'STUVIN Core',
    version: '2.1.0',
    Icon: Tray,
    iconContainerClass: 'bg-teal-500/12 text-teal-600 dark:bg-teal-500/20 dark:text-teal-400 border border-teal-500/20',
    requiredPlan: 'STARTER',
    deepLink: '/inbox',
    settingsLink: '/settings?tab=messaging',
    features: [
      '2-way messaging with customers and prospective leads',
      'Internal team notes between instructors and staff',
      'Conversation assignment and ownership routing',
      'Complete communication logs in 360 CRM profiles',
    ],
    featuresVi: [
      'Nhắn tin 2 chiều với học viên và khách hàng tiềm năng',
      'Ghi chú nội bộ giữa huấn luyện viên và nhân viên',
      'Phân công người phụ trách từng hội thoại',
      'Lưu đầy đủ lịch sử trao đổi trong hồ sơ khách hàng 360°',
    ],
  },
  {
    id: 'app-payroll',
    name: 'Instructor Payroll & Timesheets',
    nameVi: 'Bảng lương & Chấm công giáo viên',
    tagline: 'Automated instructor compensation & pay slips',
    taglineVi: 'Tự động tính thù lao giáo viên & xuất phiếu lương',
    description: 'Aggregate verified teaching sessions, student headcount bonuses, tiered base rates, and lock monthly payrolls for bank disbursement.',
    descriptionVi: 'Tổng hợp số buổi dạy đã xác nhận, thưởng theo sĩ số học viên, bậc lương cơ bản và chốt bảng lương hàng tháng để chi trả qua ngân hàng.',
    category: 'OPERATIONS',
    developer: 'STUVIN Core',
    version: '2.0.1',
    Icon: Money,
    iconContainerClass: 'bg-green-500/12 text-green-600 dark:bg-green-500/20 dark:text-green-400 border border-green-500/20',
    requiredPlan: 'STARTER',
    deepLink: '/payroll',
    settingsLink: '/payroll?tab=pay-rates',
    features: [
      'Immutable attendance lock during payroll settlement',
      'Base pay per class, tiered hourly, or % revenue split',
      'Export bulk bank payout files in Excel/CSV formats',
    ],
    featuresVi: [
      'Khóa dữ liệu điểm danh bất biến khi chốt kỳ lương',
      'Hỗ trợ lương cố định theo buổi, bậc giờ hoặc chia % doanh thu',
      'Xuất tệp chi lương ngân hàng hàng loạt định dạng Excel/CSV',
    ],
  },
  {
    id: 'app-leads',
    name: 'Leads Management',
    nameVi: 'Quản lý khách hàng tiềm năng',
    tagline: 'Collect, nurture & convert prospective clients',
    taglineVi: 'Thu thập, chăm sóc & chuyển đổi khách tiềm năng',
    description: 'Collect leads from your website, booking page, or Facebook/Instagram ads. Nurture with automated messaging sequences and track conversion to paying customers.',
    descriptionVi: 'Thu thập thông tin khách hàng tiềm năng từ website, trang đặt lịch hoặc quảng cáo Facebook/Instagram. Tự động chăm sóc và theo dõi tỷ lệ chuyển đổi thành học viên.',
    category: 'MARKETING',
    developer: 'STUVIN Core',
    version: '1.6.0',
    Icon: Target,
    iconContainerClass: 'bg-amber-500/12 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-500/20',
    requiredPlan: 'STARTER',
    deepLink: '/marketing/leads',
    settingsLink: '/marketing/leads',
    features: [
      'Lead capture forms embeddable on your website',
      'Facebook & Instagram ad lead sync',
      'Automated follow-up sequences',
      'Lead-to-customer conversion tracking',
    ],
    featuresVi: [
      'Biểu mẫu tư vấn nhúng trực tiếp lên website studio',
      'Đồng bộ khách tiềm năng từ quảng cáo Facebook & Instagram',
      'Chuỗi tin nhắn chăm sóc tự động',
      'Theo dõi tỷ lệ chuyển đổi sang học viên chính thức',
    ],
  },
  {
    id: 'app-intake-forms',
    name: 'Intake Forms',
    nameVi: 'Biểu mẫu tiếp nhận & Cam kết',
    tagline: 'Custom forms to collect customer information',
    taglineVi: 'Biểu mẫu tùy chỉnh thu thập thông tin học viên',
    description: 'Create custom intake forms for new customers during registration or class booking. Collect health information, waivers, emergency contacts, and more.',
    descriptionVi: 'Tạo biểu mẫu tùy chỉnh cho học viên mới khi đăng ký hoặc đặt lớp. Thu thập tình trạng sức khỏe, bản cam kết miễn trừ trách nhiệm, liên hệ khẩn cấp và nhiều hơn nữa.',
    category: 'STUDENTS',
    developer: 'STUVIN Core',
    version: '1.2.0',
    Icon: ClipboardText,
    iconContainerClass: 'bg-blue-500/12 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border border-blue-500/20',
    requiredPlan: 'STARTER',
    deepLink: '/customers/intake-forms',
    settingsLink: '/customers/intake-forms',
    features: [
      'Drag-and-drop form builder with custom fields',
      'Digital waiver and signature capture',
      'Auto-attach responses to customer profiles',
      'Conditional logic and required field validation',
    ],
    featuresVi: [
      'Trình tạo biểu mẫu kéo-thả với trường thông tin tùy chỉnh',
      'Thu thập bản cam kết và chữ ký điện tử',
      'Tự động đính kèm câu trả lời vào hồ sơ học viên',
      'Hỗ trợ điều kiện hiển thị và kiểm tra trường bắt buộc',
    ],
  },
  {
    id: 'app-belt-tracking',
    name: 'Belt & Level Tracking',
    nameVi: 'Theo dõi Cấp bậc & Đai',
    tagline: 'Track student belts, levels, and promotions',
    taglineVi: 'Theo dõi trình độ, cấp đai và thăng hạng học viên',
    description: 'Keep track of student belt levels and whether they are eligible for promotions. Useful for martial arts, yoga certification, and level-based fitness programs.',
    descriptionVi: 'Theo dõi cấp độ, màu đai và điều kiện lên cấp của từng học viên. Phù hợp cho võ thuật, chứng chỉ yoga và các chương trình đào tạo phân cấp.',
    category: 'STUDENTS',
    developer: 'STUVIN Core',
    version: '1.1.0',
    Icon: Medal,
    iconContainerClass: 'bg-rose-500/12 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400 border border-rose-500/20',
    requiredPlan: 'STARTER',
    deepLink: '/customers?view=belts',
    settingsLink: '/settings?tab=offerings&sub=levels',
    comingSoon: true,
    features: [
      'Customizable belt/level hierarchies',
      'Automated promotion eligibility alerts',
      'Student progress history and promotion log',
      'Instructor-led promotion approval workflow',
    ],
    featuresVi: [
      'Tùy chỉnh hệ thống cấp bậc / màu đai',
      'Tự động cảnh báo học viên đủ điều kiện lên cấp',
      'Lưu lịch sử tiến bộ và nhật ký thăng hạng',
      'Quy trình phê duyệt lên cấp bởi huấn luyện viên',
    ],
  },
  {
    id: 'app-referrals',
    name: 'Customer Referrals',
    nameVi: 'Học viên giới thiệu bạn bè',
    tagline: 'Turn loyal members into referring partners',
    taglineVi: 'Biến hội viên trung thành thành người giới thiệu',
    description: 'Create a referral program that rewards existing customers for bringing in new clients. Track referrals with unique links and automatically apply referral credits.',
    descriptionVi: 'Tạo chương trình thưởng cho học viên hiện tại khi giới thiệu bạn mới. Theo dõi lượt giới thiệu qua liên kết riêng và tự động cộng thưởng.',
    category: 'MARKETING',
    developer: 'STUVIN Core',
    version: '1.0.5',
    Icon: Handshake,
    iconContainerClass: 'bg-orange-500/12 text-orange-600 dark:bg-orange-500/20 dark:text-orange-400 border border-orange-500/20',
    requiredPlan: 'STARTER',
    deepLink: '/customer-referrals',
    settingsLink: '/customer-referrals',
    features: [
      'Unique referral links per customer',
      'Automated reward credit on successful referral',
      'Referral tracking dashboard with conversion rates',
    ],
    featuresVi: [
      'Liên kết giới thiệu riêng cho từng học viên',
      'Tự động cộng thưởng khi giới thiệu thành công',
      'Bảng theo dõi lượt giới thiệu và tỷ lệ chuyển đổi',
    ],
  },
  // ── PRO ──
  {
    id: 'app-marketing-automations',
    name: 'Smart Marketing Automations',
    nameVi: 'Tự động hóa Marketing thông minh',
    tagline: 'Automated customer lifecycle messaging workflows',
    taglineVi: 'Chuỗi tin nhắn chăm sóc học viên tự động',
    description: 'Build automated event-based campaigns: New customer onboarding, 7-day renewal reminders, birthday greetings, and win-back campaigns for inactive clients.',
    descriptionVi: 'Xây dựng kịch bản chăm sóc tự động theo sự kiện: chào mừng học viên mới, nhắc gia hạn trước 7 ngày, chúc mừng sinh nhật và mời quay lại tập luyện.',
    category: 'MARKETING',
    developer: 'STUVIN Core',
    version: '1.8.2',
    Icon: Lightning,
    iconContainerClass: 'bg-orange-500/12 text-orange-600 dark:bg-orange-500/20 dark:text-orange-400 border border-orange-500/20',
    requiredPlan: 'PRO',
    deepLink: '/marketing/automations',
    settingsLink: '/settings?tab=messaging',
    features: [
      'Visual Canvas workflow automation builder',
      'Trigger by check-in events & package renewal dates',
      'Content personalization with dynamic merge tags',
      'Open rates & renewal conversion tracking',
    ],
    featuresVi: [
      'Trình thiết kế quy trình tự động trực quan',
      'Kích hoạt theo lượt điểm danh & ngày hết hạn gói tập',
      'Cá nhân hóa nội dung bằng thẻ trộn dữ liệu động',
      'Đo lường tỷ lệ mở tin và chuyển đổi gia hạn',
    ],
  },
  {
    id: 'app-spotfiller',
    name: 'Spotfiller — Last-Minute Promotions',
    nameVi: 'Lấp chỗ trống giờ chót (Spotfiller)',
    tagline: 'Automated empty-spot flash discount alerts',
    taglineVi: 'Tự động gửi ưu đãi nhanh khi lớp còn nhiều chỗ trống',
    description: 'Trigger flash discounts and push notifications to prospective clients when class capacity is under 50% three hours before start time.',
    descriptionVi: 'Tự động phát động ưu đãi giờ chót và gửi thông báo tới khách hàng khi sĩ số lớp dưới 50% trước giờ học 3 tiếng.',
    category: 'MARKETING',
    developer: 'STUVIN Core',
    version: '1.2.0',
    Icon: Sparkle,
    iconContainerClass: 'bg-amber-500/12 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-500/20',
    requiredPlan: 'PRO',
    deepLink: '/marketing/spotfiller',
    settingsLink: '/settings?tab=offerings&sub=price-rules',
    features: [
      'Customizable occupancy thresholds by class type',
      'Automated push notifications & Zalo ZNS alerts',
      'Protect marginal revenue with limited flash spots',
    ],
    featuresVi: [
      'Tùy chỉnh ngưỡng lấp đầy theo từng loại lớp',
      'Tự động gửi thông báo đẩy & tin nhắn Zalo ZNS',
      'Tối ưu doanh thu biên với số lượng suất ưu đãi giới hạn',
    ],
  },
  {
    id: 'app-analytics-pro',
    name: 'Advanced Analytics & Heatmaps',
    nameVi: 'Phân tích nâng cao & Bản đồ nhiệt',
    tagline: 'Revenue intelligence & cohort retention matrix',
    taglineVi: 'Phân tích doanh thu chuyên sâu & ma trận giữ chân học viên',
    description: 'Weekly occupancy heatmaps, cohort retention matrix, top instructor breakdown, and AI smart insights for studio growth decisions.',
    descriptionVi: 'Bản đồ nhiệt công suất phòng tập theo tuần, ma trận giữ chân học viên theo nhóm, hiệu suất giáo viên và gợi ý tăng trưởng từ AI.',
    category: 'ANALYTICS',
    developer: 'STUVIN Analytics',
    version: '2.2.0',
    Icon: ChartBar,
    iconContainerClass: 'bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/20',
    requiredPlan: 'PRO',
    deepLink: '/analytics',
    settingsLink: '/analytics',
    features: [
      '7-day room capacity & booking density heatmaps',
      'Monthly client cohort retention rate matrix',
      'Top 5 revenue-generating instructors and class formats',
      'AI-generated growth insights and recommendations',
    ],
    featuresVi: [
      'Bản đồ nhiệt mật độ đặt chỗ 7 ngày trong tuần',
      'Ma trận tỷ lệ giữ chân học viên theo tháng',
      'Top 5 giáo viên và bộ môn mang lại doanh thu cao nhất',
      'Phân tích và khuyến nghị tăng trưởng thông minh bằng AI',
    ],
  },
  {
    id: 'app-on-demand',
    name: 'On-Demand Video Library',
    nameVi: 'Thư viện video học theo yêu cầu',
    tagline: 'Sell evergreen video content & drip courses',
    taglineVi: 'Kinh doanh kho video bài tập & khóa học trực tuyến',
    description: 'Upload and sell on-demand workout videos, lecture series, and multi-week drip courses. Students access content via the member portal at their own pace.',
    descriptionVi: 'Tải lên và kinh doanh video hướng dẫn tập luyện, chuỗi bài giảng và khóa học mở dần theo tuần. Học viên học mọi lúc trên cổng hội viên.',
    category: 'STUDENTS',
    developer: 'STUVIN Core',
    version: '1.5.0',
    Icon: PlayCircle,
    iconContainerClass: 'bg-fuchsia-500/12 text-fuchsia-600 dark:bg-fuchsia-500/20 dark:text-fuchsia-400 border border-fuchsia-500/20',
    requiredPlan: 'PRO',
    deepLink: '/media',
    settingsLink: '/settings?tab=media',
    features: [
      'Video hosting with adaptive bitrate streaming',
      'Drip course scheduling — unlock by date or progress',
      'Membership-gated content tiers',
      'Student completion tracking and certificates',
    ],
    featuresVi: [
      'Lưu trữ và phát video mượt mà tự điều chỉnh chất lượng',
      'Lập lịch mở bài học dần theo ngày hoặc tiến độ',
      'Phân quyền xem nội dung theo hạng gói hội viên',
      'Theo dõi tiến độ hoàn thành và cấp chứng nhận',
    ],
  },
  {
    id: 'app-reviews',
    name: 'Customer Reviews',
    nameVi: 'Thu thập đánh giá khách hàng',
    tagline: 'Collect and promote customer testimonials',
    taglineVi: 'Thu thập và hiển thị phản hồi tích cực của học viên',
    description: 'Automatically request reviews from students after completed classes or sessions. Display top reviews on your public booking page to attract new clients.',
    descriptionVi: 'Tự động gửi lời mời đánh giá sau khi học viên hoàn thành buổi tập. Hiển thị các đánh giá nổi bật lên trang đặt lịch công khai để tăng độ tin cậy.',
    category: 'MARKETING',
    developer: 'STUVIN Core',
    version: '1.1.0',
    Icon: Star,
    iconContainerClass: 'bg-amber-500/12 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-500/20',
    requiredPlan: 'PRO',
    deepLink: '/marketing/reviews',
    settingsLink: '/settings?tab=reviews',
    features: [
      'Automated post-class review request via SMS or email',
      'Review moderation and response workflow',
      'Publish top reviews to public studio page',
      'Google Business review redirect prompts',
    ],
    featuresVi: [
      'Tự động mời đánh giá qua SMS hoặc email sau buổi học',
      'Quy trình kiểm duyệt và phản hồi đánh giá',
      'Đăng tải đánh giá nổi bật lên trang công khai của studio',
      'Điều hướng đánh giá 5 sao lên Google Business',
    ],
  },
  {
    id: 'app-automated-bookkeeping',
    name: 'Automated Bookkeeping',
    nameVi: 'Kế toán & Đối soát tự động',
    tagline: 'Reconcile and categorize revenue automatically',
    taglineVi: 'Tự động đối soát và phân loại doanh thu',
    description: 'Automatically reconcile and categorize revenue with bank deposits. Generate income statements, tax-ready reports, and integrate with accounting software.',
    descriptionVi: 'Tự động đối soát và phân loại doanh thu với dòng tiền ngân hàng. Tạo báo cáo kết quả kinh doanh, báo cáo sẵn sàng kê khai thuế và xuất dữ liệu kế toán.',
    category: 'PAYMENTS',
    developer: 'STUVIN Core',
    version: '1.0.2',
    Icon: BookOpenText,
    iconContainerClass: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 border border-emerald-500/20',
    requiredPlan: 'PRO',
    deepLink: '/finance',
    settingsLink: '/finance',
    features: [
      'Automated revenue categorization by class/package type',
      'Bank deposit reconciliation with VietQR',
      'Monthly P&L and revenue breakdown reports',
      'CSV/Excel export for tax filing',
    ],
    featuresVi: [
      'Tự động phân loại doanh thu theo lớp học và gói tập',
      'Đối soát tiền về ngân hàng qua VietQR',
      'Báo cáo lãi lỗ (P&L) và cơ cấu doanh thu hàng tháng',
      'Xuất tệp CSV/Excel phục vụ kê khai thuế',
    ],
  },
  {
    id: 'app-ai-support',
    name: 'AI Support Agent',
    nameVi: 'Trợ lý AI chăm sóc khách hàng',
    tagline: 'Automate customer support with AI',
    taglineVi: 'Tự động giải đáp khách hàng 24/7 bằng AI',
    description: 'An AI-powered chatbot that handles common customer questions about schedules, pricing, and policies — automatically in your Inbox, 24/7.',
    descriptionVi: 'Trợ lý AI tự động trả lời các câu hỏi thường gặp về lịch lớp, bảng giá và chính sách ngay trong Hộp thư của bạn suốt 24/7.',
    category: 'OPERATIONS',
    developer: 'STUVIN AI',
    version: '1.0.0',
    Icon: Robot,
    iconContainerClass: 'bg-sky-500/12 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400 border border-sky-500/20',
    requiredPlan: 'PRO',
    deepLink: '/settings?tab=ai-agent',
    settingsLink: '/settings?tab=ai-agent',
    features: [
      'AI trained on your studio FAQ and policies',
      'Handles schedule queries, pricing, cancellations',
      'Human handoff when AI confidence is low',
      'Response quality dashboard and feedback loop',
    ],
    featuresVi: [
      'Huấn luyện AI từ câu hỏi thường gặp và chính sách của studio',
      'Tự giải đáp lịch học, học phí và quy định hủy lớp',
      'Tự động chuyển cho nhân viên khi câu hỏi phức tạp',
      'Bảng theo dõi chất lượng phản hồi và cải tiến liên tục',
    ],
  },
  // ── SCALE ──
  {
    id: 'app-custom-domain',
    name: 'Custom Domain & White-Label Portal',
    nameVi: 'Tên miền riêng & Cổng thương hiệu độc lập',
    tagline: 'Custom branded domain & member portal',
    taglineVi: 'Tên miền riêng & giao diện mang trọn thương hiệu studio',
    description: 'Host your booking portal and client app on your own custom domain (e.g. portal.mystudio.com) with automated SSL encryption and full white-label branding.',
    descriptionVi: 'Vận hành cổng đặt lịch và ứng dụng học viên trên tên miền riêng của studio (VD: portal.mystudio.vn) với chứng chỉ SSL tự động và nhận diện thương hiệu toàn diện.',
    category: 'STUDENTS',
    developer: 'STUVIN Platform',
    version: '1.5.0',
    Icon: Globe,
    iconContainerClass: 'bg-sky-500/12 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400 border border-sky-500/20',
    requiredPlan: 'SCALE',
    deepLink: '/settings/custom-domain',
    settingsLink: '/settings/custom-domain',
    features: [
      'CNAME & automated Let\'s Encrypt SSL provisioning',
      'Full white-label branding without STUVIN badges',
      'Custom favicon, OpenGraph metadata, and studio colors',
    ],
    featuresVi: [
      'Cấu hình CNAME & tự động cấp chứng chỉ bảo mật SSL',
      'Gỡ bỏ nhãn STUVIN để đồng bộ hoàn toàn thương hiệu riêng',
      'Tùy chỉnh biểu tượng, thẻ chia sẻ mạng xã hội và màu sắc studio',
    ],
  },
]

// ── Components ────────────────────────────────────────────────────────────

function PlanBadge({ plan }: { plan: CommercialTierRequired }) {
  const c = PLAN_COLORS[plan]
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${c.bg} ${c.text} ${c.border}`}>
      {PLAN_NAMES[plan]}
    </span>
  )
}

/** App detail modal — 3 buttons when active: Open app / App settings / Deactivate app */
function AppDetailModal({
  app,
  isActive,
  isEligible,
  currentPlan,
  isEn = true,
  onClose,
  onActivate,
  onDeactivate,
  isPending,
  canManageApps,
}: {
  app: AppItem
  isActive: boolean
  isEligible: boolean
  currentPlan: CommercialTierRequired
  isEn?: boolean
  onClose: () => void
  onActivate: () => void
  onDeactivate: () => void
  isPending: boolean
  canManageApps: boolean
}) {
  const dialog = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const previous = document.activeElement
    const controls = () => [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]:not([aria-disabled="true"]), input:not(:disabled), [tabindex="0"]') ?? [])]
      .filter(element => element.getClientRects().length > 0)
    controls()[0]?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); return }
      if (event.key !== 'Tab') return
      const items = controls(), first = items[0], last = items[items.length - 1]
      if (!dialog.current?.contains(document.activeElement)) { event.preventDefault(); first?.focus(); return }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
      else document.querySelector<HTMLElement>(`[data-app-id="${CSS.escape(app.id)}"] button, [data-app-id="${CSS.escape(app.id)}"] a[href]`)?.focus()
    }
  }, [app.id])
  const displayName = isEn ? app.name : (app.nameVi ?? app.name)
  const displayDescription = isEn ? app.description : (app.descriptionVi ?? app.description)
  const displayFeatures = isEn ? app.features : (app.featuresVi ?? app.features)

  if (app.id === 'app-customer-referrals') {
    return (
      <div
        className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <div ref={dialog} role="dialog" aria-modal="true" aria-label={displayName} className="bg-[var(--bg-surface)] rounded-3xl overflow-hidden max-w-4xl w-full shadow-2xl border border-[var(--border-default)] grid grid-cols-1 md:grid-cols-2 relative my-auto animate-in fade-in zoom-in-95">
          <button
            onClick={onClose}
            type="button"
            aria-label={isEn ? 'Close app details' : 'Đóng chi tiết ứng dụng'}
            className="absolute top-4 right-4 z-10 text-[var(--text-muted)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)]/80 hover:bg-[var(--bg-surface)] p-1.5 rounded-full backdrop-blur-sm transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>

          {/* LEFT COLUMN: Gradient Mobile Chat Mockup (STUVIN Image Parity) */}
          <div className="bg-gradient-to-br from-[#6366F1] via-[#8B5CF6] to-[#F59E0B] p-6 sm:p-8 flex flex-col justify-center space-y-4 text-xs font-sans relative overflow-hidden">
            <div className="absolute -top-12 -left-12 w-48 h-48 bg-white/10 rounded-full blur-2xl pointer-events-none" />

            {/* Bubble 1: Member message */}
            <div className="flex items-end gap-2 max-w-[85%] self-start">
              <div className="bg-[var(--bg-surface)] rounded-2xl rounded-bl-xs p-3.5 shadow-md text-[var(--text-secondary)] space-y-1">
                <p className="font-semibold text-[var(--text-primary)]">{isEn ? 'Hey!' : 'Chào bạn!'}</p>
                <p>{isEn ? 'I just joined this new studio!' : 'Mình mới tham gia phòng tập này thích lắm!'}</p>
              </div>
              <div className="w-8 h-8 rounded-full bg-white/90 dark:bg-slate-900/90 border border-white/60 text-indigo-600 dark:text-indigo-300 font-bold flex items-center justify-center text-xs shrink-0 shadow-sm">
                M
              </div>
            </div>

            {/* Bubble 2: Referral link with credits */}
            <div className="flex items-end gap-2 max-w-[90%] self-start">
              <div className="bg-[var(--bg-surface)] rounded-2xl rounded-bl-xs p-3.5 shadow-md text-[var(--text-secondary)] space-y-2">
                <p>
                  {isEn ? 'You can sign up with my link, ' : 'Đăng ký qua liên kết của mình, '}
                  <strong className="text-[var(--brand-text)] font-bold">
                    {isEn ? 'you get 100.000 ₫ in credits!' : 'bạn nhận ngay 100.000 ₫ ưu đãi!'}
                  </strong>
                </p>
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--bg-surface-muted)] rounded-lg text-[11px] font-bold text-[var(--text-primary)] transition-colors">
                  <span>{isEn ? 'Sign up' : 'Đăng ký ngay'}</span>
                  <ArrowRight size={11} weight="bold" />
                </div>
              </div>
              <div className="w-8 h-8 rounded-full bg-white/90 dark:bg-slate-900/90 border border-white/60 text-indigo-600 dark:text-indigo-300 font-bold flex items-center justify-center text-xs shrink-0 shadow-sm">
                M
              </div>
            </div>

            {/* Bubble 3: Friend responds */}
            <div className="flex items-end gap-2 max-w-[85%] self-end">
              <div className="w-8 h-8 rounded-full bg-white/90 dark:bg-slate-900/90 border border-white/60 text-amber-600 dark:text-amber-300 font-bold flex items-center justify-center text-xs shrink-0 shadow-sm order-2">
                A
              </div>
              <div className="bg-black/40 backdrop-blur-md rounded-2xl rounded-br-xs p-3.5 shadow-md text-white space-y-1 order-1">
                <p className="font-semibold">{isEn ? "That's awesome!" : 'Tuyệt vời quá!'}</p>
                <p className="text-white/90">
                  {isEn
                    ? "I've been meaning to get back into a routine. Thanks for the invite!"
                    : 'Mình cũng đang muốn quay lại tập luyện đều đặn. Cảm ơn lời mời của bạn nhé!'}
                </p>
              </div>
            </div>

            {/* Bubble 4: Member enthusiastic */}
            <div className="flex items-end gap-2 max-w-[85%] self-start">
              <div className="bg-[var(--bg-surface)] rounded-2xl rounded-bl-xs px-4 py-2.5 shadow-md text-[var(--text-primary)]">
                <p className="font-medium">{isEn ? 'See you there!' : 'Hẹn gặp bạn ở phòng tập nhé!'}</p>
              </div>
              <div className="w-8 h-8 rounded-full bg-white/90 dark:bg-slate-900/90 border border-white/60 text-indigo-600 dark:text-indigo-300 font-bold flex items-center justify-center text-xs shrink-0 shadow-sm">
                M
              </div>
            </div>

            {/* Bubble 5: Friend agreed */}
            <div className="flex items-end gap-2 max-w-[85%] self-end">
              <div className="w-8 h-8 rounded-full bg-white/90 dark:bg-slate-900/90 border border-white/60 text-amber-600 dark:text-amber-300 font-bold flex items-center justify-center text-xs shrink-0 shadow-sm order-2">
                A
              </div>
              <div className="bg-[#B45309]/80 backdrop-blur-md rounded-2xl rounded-br-xs px-4 py-2.5 shadow-md text-white order-1">
                <p className="font-medium">{isEn ? 'Agreed!' : 'Nhất trí luôn!'}</p>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: STUVIN Presentation Copy & Features */}
          <div className="p-6 sm:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div>
                <span className="text-[10px] font-bold tracking-wider text-[var(--brand-text)] bg-[var(--brand-surface)] px-2.5 py-1 rounded-full uppercase">
                  {isEn ? 'ORGANIC GROWTH' : 'TĂNG TRƯỞNG TỰ NHIÊN'}
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] mt-2 font-manrope">
                  {isEn
                    ? 'Your Existing Members with Customer Referrals!'
                    : 'Bứt phá hội viên mới nhờ chương trình Học viên giới thiệu bạn bè!'}
                </h2>
              </div>

              <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] leading-relaxed">
                {isEn
                  ? 'With the STUVIN Customer Referrals app, you can easily automate an effective customer referral program that grows your revenue and generates positive word of mouth for your business. With a couple of taps in the app, your customers can share their referral link with family, friends, colleagues and community and be rewarded for bringing new, life long members to your business. Referrals create the best customers as they are introduced to your business by those they trust and like.'
                  : 'Với ứng dụng Học viên giới thiệu bạn bè của STUVIN, bạn dễ dàng tự động hóa chương trình giới thiệu hiệu quả giúp tăng doanh thu và lan tỏa uy tín tự nhiên. Chỉ với vài thao tác, học viên có thể chia sẻ liên kết giới thiệu cho gia đình, bạn bè, đồng nghiệp và nhận phần thưởng khi mang lại hội viên gắn bó mới cho studio.'}
              </p>

              {/* The 4 STUVIN Key Features */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                  <div className="w-4 h-4 rounded-full bg-[var(--state-success-bg)] text-[var(--state-success-text)] flex items-center justify-center shrink-0 mt-0.5">
                    <Check size={11} weight="bold" />
                  </div>
                  <span>
                    {isEn
                      ? 'Quick and easy set-up, allowing you to attract and convert new customers right away'
                      : 'Thiết lập nhanh chóng, dễ dàng giúp bạn thu hút và chuyển đổi khách hàng mới ngay lập tức'}
                  </span>
                </div>

                <div className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                  <div className="w-4 h-4 rounded-full bg-[var(--state-success-bg)] text-[var(--state-success-text)] flex items-center justify-center shrink-0 mt-0.5">
                    <Check size={11} weight="bold" />
                  </div>
                  <span>
                    {isEn
                      ? 'Complete flexibility to choose how to entice referrals (i.e. money credits, class credits or custom memberships) and what to reward your customers'
                      : 'Linh hoạt lựa chọn ưu đãi cho người được giới thiệu (tiền thưởng, lượt tập hoặc gói hội viên) và phần thưởng cho người giới thiệu'}
                  </span>
                </div>

                <div className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                  <div className="w-4 h-4 rounded-full bg-[var(--state-success-bg)] text-[var(--state-success-text)] flex items-center justify-center shrink-0 mt-0.5">
                    <Check size={11} weight="bold" />
                  </div>
                  <span>
                    {isEn
                      ? 'Option to automatically deduct customer reward from upcoming renewal if they have a subscription'
                      : 'Tùy chọn tự động khấu trừ phần thưởng vào kỳ gia hạn kế tiếp nếu học viên đang dùng gói định kỳ'}
                  </span>
                </div>

                <div className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                  <div className="w-4 h-4 rounded-full bg-[var(--state-success-bg)] text-[var(--state-success-text)] flex items-center justify-center shrink-0 mt-0.5">
                    <Check size={11} weight="bold" />
                  </div>
                  <span>
                    {isEn
                      ? 'Sequence template ready to edit and activate to nurture referral to membership conversion'
                      : 'Có sẵn mẫu chuỗi chăm sóc tự động dễ dàng chỉnh sửa và kích hoạt để chuyển đổi người được giới thiệu thành hội viên'}
                  </span>
                </div>
              </div>
            </div>

            {/* Action Row */}
            <div className="pt-4 border-t border-[var(--border-subtle)] flex items-center justify-between gap-4">
              <div className="text-xs text-[var(--text-muted)]">
                {isEn ? (
                  <>
                    <span className="font-semibold text-[var(--text-primary)]">Included</span> on Starter &amp; Pro
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-[var(--text-primary)]">Bao gồm</span> trong gói Starter &amp; Pro
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Link
                  href="/customer-referrals"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl bg-[#5B52D6] hover:bg-[#4d44c7] text-white text-xs font-bold transition-all shadow-sm no-underline inline-flex items-center gap-1.5"
                >
                  <span>{isEn ? 'Open app configuration' : 'Mở cấu hình ứng dụng'}</span>
                  <ArrowSquareOut size={14} weight="bold" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const ModalIcon = app.Icon

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={displayName} className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-lg w-full max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div
              className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-xs shrink-0 ${app.iconContainerClass}`}
            >
              <ModalIcon size={28} weight="duotone" />
            </div>
            <div>
              {isActive && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)] mb-1">
                  <CheckCircle size={11} weight="fill" />
                  {isEn ? 'Active' : 'Đang kích hoạt'}
                </span>
              )}
              <h3 className="text-base font-bold text-[var(--text-primary)]">{displayName}</h3>
              <p className="text-xs text-[var(--text-muted)]">
                v{app.version} · {app.developer}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            aria-label={isEn ? 'Close app details' : 'Đóng chi tiết ứng dụng'}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-lg transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Action buttons — 3-button row for active apps (STUVIN standard) */}
        {isActive && (
          <div className="flex items-center gap-2.5 flex-wrap pt-1">
            <Link
              href={app.deepLink || '/dashboard'}
              onClick={event => { if (isPending) event.preventDefault(); else onClose() }}
              aria-disabled={isPending}
              tabIndex={isPending ? -1 : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl !bg-[var(--brand-primary)] !text-white hover:!bg-[var(--brand-primary-hover)] text-xs font-bold shadow-sm no-underline transition-colors"
            >
              <ArrowSquareOut size={14} weight="bold" />
              {isEn ? 'Open app' : 'Mở ứng dụng'}
            </Link>
            <Link
              href={app.settingsLink || '/settings'}
              onClick={event => { if (isPending) event.preventDefault(); else onClose() }}
              aria-disabled={isPending}
              tabIndex={isPending ? -1 : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] text-xs font-semibold no-underline transition-colors shadow-xs"
            >
              <Gear size={14} weight="bold" />
              {isEn ? 'App settings' : 'Cài đặt'}
            </Link>
            <button
              type="button"
              onClick={onDeactivate}
              disabled={!canManageApps || isPending}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--state-danger-border)] bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] hover:opacity-90 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
            >
              <ProhibitInset size={14} weight="bold" />
              {isPending ? (isEn ? 'Deactivating...' : 'Đang huỷ kích hoạt...') : (isEn ? 'Deactivate app' : 'Huỷ kích hoạt')}
            </button>
          </div>
        )}

        {/* Description */}
        <div>
          <h4 className="text-xs font-bold text-[var(--text-primary)] mb-2">{isEn ? 'Description' : 'Mô tả'}</h4>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{displayDescription}</p>
        </div>

        {/* Features */}
        <div className="p-3.5 rounded-xl bg-[var(--bg-surface-muted)] space-y-2">
          <h4 className="text-xs font-bold text-[var(--text-primary)]">{isEn ? 'Key features' : 'Tính năng chính'}</h4>
          <ul className="text-xs text-[var(--text-secondary)] space-y-1.5 list-disc pl-4">
            {displayFeatures.map((feat, idx) => (
              <li key={idx}>{feat}</li>
            ))}
          </ul>
        </div>

        {/* Plan requirement */}
        <div className="flex items-center justify-between text-xs p-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
          <span className="text-[var(--text-muted)]">{isEn ? 'Required plan:' : 'Gói yêu cầu:'}</span>
          <div className="flex items-center gap-2">
            <PlanBadge plan={app.requiredPlan} />
            <span className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-muted)]">
              {isEn ? 'Your plan:' : 'Gói hiện tại:'} <strong className="text-[var(--text-primary)]">{PLAN_NAMES[currentPlan]}</strong>
            </span>
          </div>
        </div>

        {/* Activate button (when not active) */}
        {!isActive && (
          <div className="flex items-center justify-end gap-3 pt-1 border-t border-[var(--border-default)]">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
            >
              {isEn ? 'Close' : 'Đóng'}
            </button>
            <button
              onClick={onActivate}
              disabled={!canManageApps || !isEligible || isPending}
              className={`px-5 py-2 text-xs font-bold rounded-xl transition-colors shadow-sm cursor-pointer ${
                isEligible
                  ? 'bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)] cursor-not-allowed'
              } disabled:opacity-60`}
            >
              {isPending
                ? (isEn ? 'Activating...' : 'Đang kích hoạt...')
                : isEligible
                ? (isEn ? 'Activate' : 'Kích hoạt')
                : `${isEn ? 'Requires' : 'Yêu cầu gói'} ${PLAN_NAMES[app.requiredPlan]}`}
            </button>
          </div>
        )}
        {!canManageApps && <p className="text-xs text-[var(--text-muted)]">{isEn ? 'Your studio administrator can activate or deactivate apps.' : 'Quản trị viên studio có thể bật hoặc tắt ứng dụng.'}</p>}
      </div>
    </div>
  )
}

/** Individual app card */
function AppCard({
  app,
  isActive,
  isEligible,
  onOpen,
  canManageApps,
  isEn,
}: {
  app: AppItem
  isActive: boolean
  isEligible: boolean
  onOpen: () => void
  canManageApps: boolean
  isEn: boolean
}) {
  const isComingSoon = app.comingSoon === true
  const CardIcon = app.Icon
  const displayName = isEn ? app.name : (app.nameVi ?? app.name)
  const displayTagline = isEn ? app.tagline : (app.taglineVi ?? app.tagline)
  const displayDescription = isEn ? app.description : (app.descriptionVi ?? app.description)

  return (
    <div
      data-app-id={app.id}
      className={`p-5 rounded-2xl bg-[var(--bg-surface)] border transition-all flex flex-col justify-between space-y-4 ${
        isComingSoon
          ? 'border-[var(--border-default)] opacity-50 cursor-default select-none'
          : isActive
          ? 'border-[var(--state-success-border)] hover:shadow-md cursor-pointer'
          : isEligible
          ? 'border-[var(--border-default)] hover:border-[var(--brand-primary)]/40 hover:shadow-md cursor-pointer'
          : 'border-[var(--border-default)] opacity-75 hover:opacity-90 cursor-pointer'
      }`}
      onClick={isComingSoon ? undefined : onOpen}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${app.iconContainerClass}`}
          >
            <CardIcon size={22} weight="duotone" />
          </div>

          <div className="flex flex-col items-end gap-1">
            {isComingSoon ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--bg-surface-muted)] text-[var(--text-muted)] border border-[var(--border-default)]">
                {isEn ? 'Coming soon' : 'Sắp ra mắt'}
              </span>
            ) : isActive ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                {isEn ? 'Active' : 'Đang bật'}
              </span>
            ) : isEligible ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                {isEn ? 'Available' : 'Khả dụng'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
                <LockSimple size={10} weight="bold" />
                {isEn ? 'Requires' : 'Cần gói'} {PLAN_NAMES[app.requiredPlan]}
              </span>
            )}
            <PlanBadge plan={app.requiredPlan} />
          </div>
        </div>

        <div>
          <h3 className="font-bold text-[var(--text-primary)] text-sm leading-snug">{displayName}</h3>
          <p className="text-xs font-medium text-[var(--brand-text)] mt-0.5">{displayTagline}</p>
          <p className="text-xs text-[var(--text-secondary)] mt-2 line-clamp-2 leading-relaxed">
            {displayDescription}
          </p>
        </div>
      </div>

      {/* Card footer */}
      <div className="pt-3 border-t border-[var(--border-default)] flex items-center justify-between gap-2">
        <span className="text-[10px] text-[var(--text-muted)]">
          {app.developer}
        </span>

        {isComingSoon ? (
          <span className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--bg-surface-muted)] text-[var(--text-muted)] cursor-default">
            {isEn ? 'Coming soon' : 'Sắp ra mắt'}
          </span>
        ) : isActive ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpen()
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              title={isEn ? 'App settings & options' : 'Cài đặt & tùy chọn ứng dụng'}
            >
              <Gear size={13} weight="bold" />
            </button>
            {app.deepLink && (
              <Link
                href={app.deepLink}
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl !bg-[var(--brand-primary)] !text-white hover:!bg-[var(--brand-primary-hover)] text-xs font-bold shadow-sm no-underline transition-colors"
              >
                {isEn ? 'Open app' : 'Mở ứng dụng'}
                <ArrowSquareOut size={12} weight="bold" />
              </Link>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpen()
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer ${
              isEligible
                ? 'bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)] cursor-not-allowed'
            }`}
          >
            {!canManageApps ? (isEn ? 'View app' : 'Xem ứng dụng') : isEligible ? (isEn ? 'Activate' : 'Kích hoạt') : `${isEn ? 'Upgrade to' : 'Nâng cấp lên'} ${PLAN_NAMES[app.requiredPlan]}`}
          </button>
        )}
      </div>
    </div>
  )
}

// ── Main content ──────────────────────────────────────────────────────────

function AppsClientContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'
  const identity = useStudioIdentity()
  const currentIdentity = useRef(identity)
  currentIdentity.current = identity
  const permissions = useStudioPermissions()
  const canManageApps = permissions.some(grant => matchesScopedPermission(grant, 'org.settings.write'))

  // Redirect legacy query ?tab=integrations to dedicated /apps/integrations route
  useEffect(() => {
    if (searchParams.get('tab') === 'integrations') {
      router.replace('/apps/integrations')
    }
  }, [searchParams, router])

  const [activeCategory, setActiveCategory] = useState<string>('ALL')
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedApp, setSelectedApp] = useState<AppItem | null>(null)

  // Load activation status + plan tier from real DB API
  const { data: appsData, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['apps-activations', identity?.organizationId, identity?.viewerUserId],
    enabled: identity !== null,
    queryFn: async () => {
      if (!identity) throw new Error(isEn ? 'Unable to identify studio. Please reload.' : 'Chưa xác định được studio. Vui lòng tải lại.')
      const res = await fetch('/api/apps')
      if (!res.ok) {
        if (res.status === 401) {
          if (typeof window !== 'undefined') {
            window.location.href = `/login?returnUrl=${encodeURIComponent(window.location.pathname)}`
          }
          throw new Error(isEn ? 'Session expired. Redirecting to login...' : 'Phiên đăng nhập đã hết hạn. Đang chuyển hướng đến trang đăng nhập...')
        }
        if (res.status === 403) {
          throw new Error(isEn ? 'Access denied. Your account is not authorized for this studio.' : 'Từ chối truy cập: Tài khoản không có quyền truy cập studio này.')
        }
        const err = await res.json().catch(() => ({}))
        throw new Error(err?.error ?? `API error ${res.status}`)
      }
      return readApplicationState(await res.json(), identity)
    },
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  })

  const activeApps = useMemo<Record<string, boolean>>(() => appsData?.activeApps ?? {}, [appsData?.activeApps])
  const currentPlan: CommercialTierRequired | null = appsData ? DB_TO_DISPLAY_PLAN[appsData.planTier] : null

  const isPlanEligible = useCallback(
    (requiredPlan: CommercialTierRequired): boolean =>
      currentPlan !== null && PLAN_RANK[currentPlan] >= PLAN_RANK[requiredPlan],
    [currentPlan],
  )

  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  useEffect(() => {
    if (!toastMessage) return
    const timer = setTimeout(() => setToastMessage(null), 4000)
    return () => clearTimeout(timer)
  }, [toastMessage])

  type AppChange = { appId: string; scope: ApplicationScope }
  const acceptAppChange = (acknowledgement: ApplicationAcknowledgement) => {
    const active = acknowledgement.status === 'ACTIVE'
    queryClient.setQueryData<ApplicationState>(applicationQueryKey(acknowledgement), previous => {
      if (!previous) return previous
      const confirmed = { ...previous.activeApps, [acknowledgement.appId]: active }
      return { ...previous, activeApps: confirmed, totalActive: Object.values(confirmed).filter(Boolean).length }
    })
    if (!sameApplicationScope(currentIdentity.current, acknowledgement)) return
    const matchedApp = APPS_CATALOG.find(app => app.id === acknowledgement.appId)
    const appName = (isEn ? matchedApp?.name : (matchedApp?.nameVi ?? matchedApp?.name)) ?? (isEn ? 'App' : 'Ứng dụng')
    setToastMessage({
      type: 'success',
      message: active
        ? (isEn ? `${appName} activated successfully` : `Đã kích hoạt ${appName} thành công`)
        : (isEn ? `${appName} deactivated successfully` : `Đã huỷ kích hoạt ${appName} thành công`),
    })
    router.refresh()
  }
  const reportAppChangeFailure = (error: Error, variables: AppChange) => {
    if (!sameApplicationScope(currentIdentity.current, variables.scope)) return
    setToastMessage({ type: 'error', message: error.message || (isEn ? 'Could not confirm the app change. Reload its status.' : 'Chưa xác nhận được thay đổi. Tải lại trạng thái ứng dụng để đối chiếu.') })
  }
  const refreshAppState = (_data: ApplicationAcknowledgement | undefined, _error: Error | null, variables: AppChange) =>
    queryClient.invalidateQueries({ queryKey: applicationQueryKey(variables.scope) })

  const activateMutation = useMutation({
    mutationFn: ({ appId, scope }: AppChange) => changeApplication(scope, appId, true),
    onSuccess: acceptAppChange,
    onError: reportAppChangeFailure,
    onSettled: refreshAppState,
  })
  const deactivateMutation = useMutation({
    mutationFn: ({ appId, scope }: AppChange) => changeApplication(scope, appId, false),
    onSuccess: acknowledgement => {
      acceptAppChange(acknowledgement)
      if (sameApplicationScope(currentIdentity.current, acknowledgement)) setSelectedApp(null)
    },
    onError: reportAppChangeFailure,
    onSettled: refreshAppState,
  })

  const activeCount = useMemo(() => {
    return APPS_CATALOG.filter((app) => !app.comingSoon && Boolean(activeApps[app.id])).length
  }, [activeApps])

  const filteredApps = useMemo(() => {
    return APPS_CATALOG.filter((app) => {
      const matchesCat =
        activeCategory === 'ALL'
          ? true
          : activeCategory === 'ACTIVE'
          ? !app.comingSoon && Boolean(activeApps[app.id])
          : app.category === activeCategory
      const q = searchTerm.trim().toLowerCase()
      const matchesSearch =
        !q ||
        app.name.toLowerCase().includes(q) ||
        (app.nameVi ?? '').toLowerCase().includes(q) ||
        app.tagline.toLowerCase().includes(q) ||
        (app.taglineVi ?? '').toLowerCase().includes(q) ||
        app.description.toLowerCase().includes(q) ||
        (app.descriptionVi ?? '').toLowerCase().includes(q)
      return matchesCat && matchesSearch
    })
  }, [activeCategory, searchTerm, activeApps])

  const isPending =
    activateMutation.isPending || deactivateMutation.isPending

  const CATEGORIES = [
    { key: 'ALL', label: isEn ? 'All apps' : 'Tất cả ứng dụng' },
    { key: 'PAYMENTS', label: isEn ? 'Payments & POS' : 'Thanh toán & POS' },
    { key: 'MARKETING', label: isEn ? 'Marketing' : 'Marketing' },
    { key: 'OPERATIONS', label: isEn ? 'Operations' : 'Vận hành' },
    { key: 'STUDENTS', label: isEn ? 'Customers & Community' : 'Khách hàng & Cộng đồng' },
    { key: 'ANALYTICS', label: isEn ? 'Analytics' : 'Báo cáo & Phân tích' },
    { key: 'ACTIVE', label: isEn ? 'My active apps' : 'Ứng dụng đã kích hoạt', count: activeCount },
  ]

  if (!identity) return <p role="status" className="p-6">{isEn ? 'Reload to identify your studio and session.' : 'Tải lại trang để xác định studio và phiên đăng nhập.'}</p>

  return (
    <div className="space-y-6 max-w-full relative">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-[70] animate-in fade-in slide-in-from-bottom-3 duration-200">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-xl text-white text-xs font-semibold ${
              toastMessage.type === 'success'
                ? 'bg-emerald-600 border border-emerald-500'
                : 'bg-rose-600 border border-rose-500'
            }`}
          >
            {toastMessage.type === 'success' ? (
              <CheckCircle size={17} weight="bold" />
            ) : (
              <WarningCircle size={17} weight="bold" />
            )}
            <span>{toastMessage.message}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="ml-2 p-0.5 rounded-lg hover:bg-white/20 transition-colors"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}
      {/* Header */}
      <PageHeader
        title={isEn ? 'App Store' : 'Kho ứng dụng'}
        subtitle={
          isEn
            ? 'Extend your studio with marketplace apps for payments, marketing, and operations'
            : 'Mở rộng chức năng studio với các ứng dụng thanh toán, marketing và vận hành'
        }
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => refetch()}
              disabled={isRefetching}
              className="p-2 rounded-lg border border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors disabled:opacity-50"
              title={isEn ? 'Refresh' : 'Làm mới'}
            >
              <ArrowsClockwise size={15} className={isRefetching ? 'animate-spin' : ''} />
            </button>
            <Link
              href="/apps/integrations"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold shadow-xs transition-colors no-underline"
            >
              <ShareNetwork size={15} weight="bold" />
              <span>{isEn ? 'Integrations' : 'Tích hợp'}</span>
              <ArrowRight size={13} weight="bold" className="text-[var(--text-muted)]" />
            </Link>
          </div>
        }
      />

      <div className="space-y-5">
          {/* Plan banner / Error state */}
          {isError ? (
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)]">
              <div className="flex items-center gap-2 text-xs text-[var(--state-danger-text)]">
                <WarningCircle size={16} className="text-[var(--state-danger-text)] shrink-0" weight="bold" />
                <span>
                  {error instanceof Error
                    ? error.message
                    : (isEn ? 'Unable to load apps status. Please try again.' : 'Không tải được trạng thái apps. Vui lòng thử lại.')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (error instanceof Error && (error.message.includes('đăng nhập') || error.message.includes('login') || error.message.includes('Session expired'))) {
                    window.location.href = `/login?returnUrl=${encodeURIComponent(window.location.pathname)}`
                  } else {
                    refetch()
                  }
                }}
                className="text-xs font-semibold text-[var(--state-danger-text)] hover:underline cursor-pointer"
              >
                {error instanceof Error && (error.message.includes('đăng nhập') || error.message.includes('login') || error.message.includes('Session expired'))
                  ? (isEn ? 'Log in' : 'Đăng nhập lại')
                  : (isEn ? 'Retry' : 'Thử lại')}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)]">
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <CheckSquare size={16} className="text-[var(--brand-primary)]" weight="fill" />
                <span>
                  {isEn ? 'Your plan:' : 'Gói hiện tại:'}{' '}
                  <strong className="text-[var(--text-primary)]">{currentPlan ? PLAN_NAMES[currentPlan] : '—'}</strong>
                  {' · '}
                  <span>
                    {appsData ? activeCount : '—'} {isEn ? 'apps active' : 'ứng dụng đang bật'}
                  </span>
                </span>
              </div>
              <Link
                href="/billing"
                className="text-xs font-semibold text-[var(--brand-primary)] hover:underline no-underline"
              >
                {currentPlan === 'SCALE'
                  ? (isEn ? 'Manage billing →' : 'Quản lý thanh toán →')
                  : (isEn ? 'Upgrade plan →' : 'Nâng cấp gói →')}
              </Link>
            </div>
          )}

          {/* Filter + Search */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((cat) => {
                const isSelected = activeCategory === cat.key
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setActiveCategory(cat.key)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--border-default)]/40'
                    }`}
                  >
                    <span>{cat.label}</span>
                    {cat.count !== undefined && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                          isSelected
                            ? 'bg-white/25 text-white'
                            : 'bg-[var(--border-default)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {cat.count}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            <div className="relative w-full sm:w-64">
              <MagnifyingGlass size={14} className="absolute left-3 top-2.5 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={isEn ? 'Search apps...' : 'Tìm kiếm ứng dụng...'}
                className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
              />
            </div>
          </div>

          {/* Loading state */}
          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-52 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredApps.map((app) => (
                <AppCard
                  canManageApps={canManageApps}
                  isEn={isEn}
                  key={app.id}
                  app={app}
                  isActive={!app.comingSoon && Boolean(activeApps[app.id])}
                  isEligible={isPlanEligible(app.requiredPlan)}
                  onOpen={() => setSelectedApp(app)}
                />
              ))}
              {filteredApps.length === 0 && (
                <div className="col-span-3 py-16 text-center text-sm text-[var(--text-muted)] space-y-1.5">
                  {activeCategory === 'ACTIVE' ? (
                    <>
                      <p className="font-bold text-[var(--text-primary)]">
                        {isEn ? 'No active apps yet' : 'Chưa có ứng dụng nào đang kích hoạt'}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {isEn
                          ? 'Browse the categories above and activate apps to extend your studio.'
                          : 'Khám phá các danh mục ở trên và kích hoạt ứng dụng để mở rộng tính năng studio của bạn.'}
                      </p>
                    </>
                  ) : (
                    <p>{isEn ? 'No apps found matching your search.' : 'Không tìm thấy ứng dụng phù hợp với tìm kiếm.'}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

      {/* App Detail Modal */}
      {selectedApp && currentPlan !== null && (
        <AppDetailModal
          app={selectedApp}
          isActive={!selectedApp.comingSoon && Boolean(activeApps[selectedApp.id])}
          isEligible={isPlanEligible(selectedApp.requiredPlan)}
          currentPlan={currentPlan}
          isEn={isEn}
          onClose={() => setSelectedApp(null)}
          onActivate={() => { if (canManageApps) activateMutation.mutate({ appId: selectedApp.id, scope: identity }) }}
          onDeactivate={() => { if (canManageApps) deactivateMutation.mutate({ appId: selectedApp.id, scope: identity }) }}
          isPending={isPending}
          canManageApps={canManageApps}
        />
      )}
    </div>
  )
}

export function AppsClient() {
  const locale = useLocale()
  const identity = useStudioIdentity()
  const isEn = locale === 'en'
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-xs text-[var(--text-muted)]">
          {isEn ? 'Loading App Marketplace...' : 'Đang tải Chợ ứng dụng...'}
        </div>
      }
    >
      <AppsClientContent key={JSON.stringify([identity?.organizationId, identity?.viewerUserId])} />
    </Suspense>
  )
}
