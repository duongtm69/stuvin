'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Check,
  ArrowRight,
  X,
  Plus,
  Minus,
  Heart,
  Storefront,
  RocketLaunch,
  Crown,
  Buildings,
  CheckCircle,
  Sparkle,
  ChatCircleDots,
  MapPin,
  GitBranch,
  TerminalWindow,
  BookOpen,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { GitHubStarPill } from '@/components/marketing/github-star-pill'
import { getDocsLink } from '@/lib/open-source'

// ============================================================================
// DATA DEFINITIONS: 4 OFFICIAL STUVIN PRICING TIERS
// ============================================================================

export interface OfficialPricingTier {
  id: 'free' | 'starter' | 'pro' | 'scale'
  dbTier: 'FREE' | 'STARTER' | 'PRO' | 'SCALE' | 'PROFESSIONAL' | 'ENTERPRISE'
  name: string
  taglineVi: string
  taglineEn: string
  descriptionVi: string
  descriptionEn: string
  targetVi: string
  targetEn: string
  icon: React.ElementType
  isPopular?: boolean
  popularBadgeVi?: string
  popularBadgeEn?: string
  priceMonthly: number
  priceAnnualMonthly: number
  annualBilled: number
  priceMonthlyUSD: number
  priceAnnualMonthlyUSD: number
  annualBilledUSD: number
  annualSavingsVi: string
  annualSavingsEn: string
  locations: string
  locationsEn?: string
  activeMembers: string
  staffLimit: string
  transactionFee: string
  featuresVi: string[]
  featuresEn: string[]
  ctaHref: string
}

const OFFICIAL_TIERS: OfficialPricingTier[] = [
  {
    id: 'free',
    dbTier: 'FREE',
    name: 'FREE',
    taglineVi: 'STUVIN Cloud Miễn phí · HLV cá nhân & nhóm nhỏ',
    taglineEn: 'Free Cloud · Solo instructors & small teams',
    descriptionVi: 'Dành cho HLV cá nhân, CLB nhỏ, lớp yoga/dance tự do và dùng thử toàn bộ quy trình đặt lịch.',
    descriptionEn: 'For solo instructors, clubs, and trying out STUVIN Cloud booking & check-in workflows.',
    targetVi: '≤ 50 học viên • 1 cơ sở • Miễn phí mãi mãi',
    targetEn: '≤ 50 active members • 1 location • Free forever',
    icon: Storefront,
    isPopular: false,
    priceMonthly: 0,
    priceAnnualMonthly: 0,
    annualBilled: 0,
    priceMonthlyUSD: 0,
    priceAnnualMonthlyUSD: 0,
    annualBilledUSD: 0,
    annualSavingsVi: '0đ',
    annualSavingsEn: '$0',
    locations: '1 cơ sở',
    locationsEn: '1 location',
    activeMembers: '≤ 50 học viên',
    staffLimit: '≤ 2 GV & nhân sự',
    transactionFee: '0% phí giao dịch',
    featuresVi: [
      'Hội viên hoạt động: ≤ 50 người',
      'Lớp học: ≤ 30 lớp / tháng (đủ dạy mỗi ngày)',
      '1 cơ sở · ≤ 2 giáo viên / nhân sự',
      'Gói thẻ tập: ≤ 3 loại thẻ',
      'Trang đặt lịch: yourstudio.stuvin.com',
      'Hồ sơ học viên cơ bản & Điểm danh QR',
      'Ghi nhận thanh toán thủ công',
      'Phí giao dịch nền tảng: 0%',
      'Hiển thị nhãn Powered by STUVIN',
    ],
    featuresEn: [
      'Active members: ≤ 50',
      'Class sessions: ≤ 30 / month',
      '1 location · ≤ 2 instructors / staff',
      'Memberships: ≤ 3 plan types',
      'Booking page: yourstudio.stuvin.com',
      'Basic member CRM & QR check-in',
      'Manual payment recording',
      'Platform transaction fee: 0%',
      'Includes Powered by STUVIN badge',
    ],
    ctaHref: '/register?plan=free',
  },
  {
    id: 'starter',
    dbTier: 'STARTER',
    name: 'STARTER',
    taglineVi: 'Dành cho studio 1 cơ sở chuyên nghiệp',
    taglineEn: 'For single-location boutique studios',
    descriptionVi: 'Dành cho studio 1 cơ sở muốn tự động hóa đặt lịch, hàng chờ và thu phí 0% phí nền tảng.',
    descriptionEn: 'For boutique studios automating bookings, waitlists, and 0%-fee direct payments.',
    targetVi: '1 cơ sở • Không giới hạn học viên',
    targetEn: '1 location • Unlimited members',
    icon: RocketLaunch,
    isPopular: false,
    priceMonthly: 249000,
    priceAnnualMonthly: 199000,
    annualBilled: 2388000,
    priceMonthlyUSD: 19,
    priceAnnualMonthlyUSD: 15,
    annualBilledUSD: 180,
    annualSavingsVi: 'Tiết kiệm 600,000đ/năm (-20%)',
    annualSavingsEn: 'Save $48/year (-20%)',
    locations: '1 cơ sở',
    locationsEn: '1 location',
    activeMembers: 'Không giới hạn',
    staffLimit: '≤ 5 GV & nhân sự',
    transactionFee: '0% phí giao dịch',
    featuresVi: [
      'Tất cả tính năng Free, cộng thêm:',
      'Không giới hạn học viên, lớp học & gói thẻ tập',
      '1 cơ sở (mua thêm cơ sở chỉ 149,000đ/tháng)',
      'Tài khoản nhân sự & giáo viên: ≤ 5 người',
      'Hàng chờ thông minh tự động (Waitlist)',
      'Thanh toán tự động qua Stripe / SePay & VietQR',
      'Kết nối tên miền riêng của studio',
      'Quy trình tự động hóa — 3 quy trình',
      'Nhắc lịch qua Email / Zalo ZNS',
      'Báo cáo doanh thu cơ bản (tuần/tháng)',
      'Tùy chọn Add-on Gỡ thương hiệu STUVIN (99k/th)',
    ],
    featuresEn: [
      'Everything in Free, plus:',
      'Unlimited members, classes & memberships',
      '1 location (add extra locations at $10/mo)',
      'Instructors & staff accounts: up to 5',
      'Smart automated waitlists',
      'Automated Stripe / VietQR direct payments',
      'Custom studio domain connection',
      'Automation workflows — up to 3',
      'Email / Zalo ZNS reminders',
      'Weekly & monthly revenue reports',
      'Optional White-label Add-on ($9/mo)',
    ],
    ctaHref: '/register?plan=starter',
  },
  {
    id: 'pro',
    dbTier: 'PRO',
    name: 'PRO',
    taglineVi: 'Dành cho studio tăng trưởng & vận hành toàn diện',
    taglineEn: 'For growing studios (≤ 3 locations)',
    descriptionVi: 'Dành cho studio cần POS bán lẻ, Marketing, Leads CRM, Lương HLV và gỡ bỏ thương hiệu STUVIN.',
    descriptionEn: 'For studios needing front-desk POS, Marketing, CRM, Payroll & full White-label.',
    targetVi: '≤ 3 cơ sở • White-label miễn phí',
    targetEn: '≤ 3 locations • White-label included',
    icon: Crown,
    isPopular: true,
    popularBadgeVi: 'Phổ biến nhất',
    popularBadgeEn: 'Most Popular',
    priceMonthly: 599000,
    priceAnnualMonthly: 479000,
    annualBilled: 5748000,
    priceMonthlyUSD: 49,
    priceAnnualMonthlyUSD: 39,
    annualBilledUSD: 468,
    annualSavingsVi: 'Tiết kiệm 1,440,000đ/năm (-20%)',
    annualSavingsEn: 'Save $120/year (-20%)',
    locations: '≤ 3 cơ sở',
    locationsEn: '≤ 3 locations',
    activeMembers: 'Không giới hạn',
    staffLimit: '≤ 15 nhân sự · GV không giới hạn',
    transactionFee: '0% phí giao dịch',
    featuresVi: [
      'Tất cả tính năng Starter, cộng thêm:',
      'Hoạt động đến 3 cơ sở (thêm cơ sở 149,000đ/th)',
      'Gỡ hoàn toàn thương hiệu STUVIN (White-label)',
      'Bán lẻ tại quầy lễ tân (POS sản phẩm & tồn kho)',
      'Công cụ tiếp thị: Mã giảm giá, Thẻ quà tặng, Giới thiệu, Tích điểm',
      'Leads CRM, Hộp thư hợp nhất & Đánh giá 5 sao tự động',
      'Quy trình tự động hóa không giới hạn',
      'Tính lương & hoa hồng HLV không giới hạn số giáo viên',
      'Phân tích giữ chân học viên & hiệu suất nâng cao',
      'Tích hợp Meta Pixel & Google Analytics',
      'Hỗ trợ ưu tiên (phản hồi trong 4 giờ)',
    ],
    featuresEn: [
      'Everything in Starter, plus:',
      'Up to 3 locations (add extra at $10/mo)',
      'Remove STUVIN branding (White-label included)',
      'Front-desk retail POS & inventory checkout',
      'Marketing suite: Promos, Gift cards, Referrals, Loyalty',
      'Leads CRM, Unified Inbox & automated Google Reviews',
      'Unlimited email & lifecycle automations',
      'Unlimited instructor payroll & commissions',
      'Advanced retention & coach revenue analytics',
      'Meta Pixel & Google Analytics integration',
      'Priority support (4-hour SLA)',
    ],
    ctaHref: '/register?plan=pro',
  },
  {
    id: 'scale',
    dbTier: 'SCALE',
    name: 'SCALE',
    taglineVi: 'Dành cho chuỗi studio & hệ thống franchise',
    taglineEn: 'For multi-location chains & franchises',
    descriptionVi: 'Dành cho chuỗi đa cơ sở cần quản trị tập trung, thẻ liên chi nhánh, Open API và hỗ trợ riêng.',
    descriptionEn: 'For multi-branch chains needing All-Access passes, consolidated reports, Open API & 1h SLA.',
    targetVi: '≤ 10 cơ sở • Open API & SLA 1h',
    targetEn: '≤ 10 locations • Open API & 1h SLA',
    icon: Buildings,
    isPopular: false,
    priceMonthly: 1199000,
    priceAnnualMonthly: 959000,
    annualBilled: 11508000,
    priceMonthlyUSD: 99,
    priceAnnualMonthlyUSD: 79,
    annualBilledUSD: 948,
    annualSavingsVi: 'Tiết kiệm 2,880,000đ/năm (-20%)',
    annualSavingsEn: 'Save $240/year (-20%)',
    locations: '≤ 10 cơ sở',
    locationsEn: '≤ 10 locations',
    activeMembers: 'Không giới hạn',
    staffLimit: 'Không giới hạn',
    transactionFee: '0% phí giao dịch',
    featuresVi: [
      'Tất cả tính năng Pro, cộng thêm:',
      'Vận hành đa chi nhánh (10 cơ sở bao gồm)',
      'Không giới hạn tài khoản nhân sự & giáo viên',
      'Thẻ tập liên chi nhánh (All-Access Pass)',
      'Báo cáo so sánh doanh thu & hiệu suất giữa các cơ sở',
      'Cổng kết nối Open API & Webhooks tích hợp kế toán',
      'Nhật ký kiểm toán (Audit Log) & phân quyền nâng cao',
      'Đào tạo hướng dẫn 1-1 & Chuyên viên hỗ trợ riêng',
      'Cam kết phản hồi trong 1 giờ hành chính (SLA 1h)',
      'Mở rộng thêm cơ sở linh hoạt chỉ 149,000đ/cơ sở/tháng',
    ],
    featuresEn: [
      'Everything in Pro, plus:',
      'Multi-branch operations (10 locations included)',
      'Unlimited staff & instructor accounts',
      'Cross-location All-Access membership passes',
      'Consolidated multi-branch comparison reports',
      'Full Open API & Webhooks integration access',
      'Advanced audit logs & enterprise permissions',
      '1-on-1 onboarding & Dedicated Account Manager',
      '1-hour business hours SLA response guarantee',
      'Add extra locations flexibly at $10/location/mo',
    ],
    ctaHref: '/register?plan=scale',
  },
]

// ============================================================================
// ADD-ON STORE DATA
// ============================================================================

const ADD_ONS = [
  {
    id: 'extra-location',
    name: '+1 Cơ sở bổ sung',
    nameEn: '+1 Extra Location',
    price: '149,000đ',
    priceEn: '$10',
    period: '/cơ sở/tháng',
    periodEn: '/location/mo',
    description: 'Mở rộng thêm chi nhánh linh hoạt cho các gói Starter, Pro hoặc Scale (trả năm chỉ 119,000đ / $8 mỗi cơ sở/tháng).',
    descriptionEn: 'Add extra branches flexibly to Starter, Pro, or Scale plans (only $8/location/mo billed annually).',
    icon: MapPin,
  },
  {
    id: 'ai-assistant',
    name: 'Trợ lý AI & Chatbot Studio',
    nameEn: 'AI Studio Assistant & Chatbot',
    price: '149,000đ',
    priceEn: '$12',
    period: '/tháng',
    periodEn: '/mo',
    description: 'Trợ lý AI tư vấn 24/7 trên khung chat website, Zalo OA (VN) hoặc WhatsApp (Quốc tế) và tự động đặt lịch học thử.',
    descriptionEn: '24/7 AI assistant on your website chat, Zalo OA, or WhatsApp that answers FAQs and books trial classes automatically.',
    icon: ChatCircleDots,
  },
  {
    id: 'white-label',
    name: 'Gỡ thương hiệu STUVIN (White-label)',
    nameEn: 'Remove STUVIN Branding (White-label)',
    price: '99,000đ',
    priceEn: '$9',
    period: '/tháng',
    periodEn: '/mo',
    description: 'Tùy chọn ẩn hoàn toàn nhãn STUVIN trên trang đặt lịch & email cho gói Starter (đã bao gồm miễn phí từ gói Pro trở lên).',
    descriptionEn: 'Optional branding removal on booking pages & emails for Starter studios (already included free on Pro & Scale).',
    icon: Sparkle,
  },
]

// ============================================================================
// DETAILED COMPARISON MATRIX DATA
// ============================================================================

interface ComparisonRow {
  featureVi: string
  featureEn: string
  free: string | boolean
  starter: string | boolean
  pro: string | boolean
  scale: string | boolean
}

interface ComparisonCategory {
  categoryVi: string
  categoryEn: string
  rows: ComparisonRow[]
}

const COMPARISON_DATA: ComparisonCategory[] = [
  {
    categoryVi: '1. Giới hạn Quy mô & Nhân sự',
    categoryEn: '1. Scale & Account Limits',
    rows: [
      { featureVi: 'Cơ sở hoạt động (không áp dụng Unlimited)', featureEn: 'Studio locations (fixed caps)', free: '1', starter: '1 (+ Add-on)', pro: '≤ 3 (+ Add-on)', scale: '≤ 10 (+ Add-on)' },
      { featureVi: 'Hội viên hoạt động', featureEn: 'Active members', free: '≤ 50', starter: 'Không giới hạn', pro: 'Không giới hạn', scale: 'Không giới hạn' },
      { featureVi: 'Giáo viên / HLV', featureEn: 'Instructors / Coaches', free: '≤ 2', starter: '≤ 5', pro: 'Không giới hạn', scale: 'Không giới hạn' },
      { featureVi: 'Tài khoản nhân sự quản trị', featureEn: 'Admin & staff accounts', free: '≤ 2', starter: '≤ 5', pro: '≤ 15', scale: 'Không giới hạn' },
      { featureVi: 'Số lượng lớp học', featureEn: 'Class sessions', free: '≤ 30 lớp/tháng', starter: 'Không giới hạn', pro: 'Không giới hạn', scale: 'Không giới hạn' },
      { featureVi: 'Gói thẻ hội viên', featureEn: 'Membership types', free: '≤ 3 loại', starter: 'Không giới hạn', pro: 'Không giới hạn', scale: 'Không giới hạn' },
      { featureVi: 'Phí giao dịch nền tảng', featureEn: 'Platform transaction fee', free: '0%', starter: '0%', pro: '0%', scale: '0%' },
    ],
  },
  {
    categoryVi: '2. Đặt lịch & Trải nghiệm Học viên',
    categoryEn: '2. Booking & Member Experience',
    rows: [
      { featureVi: 'Cổng đặt lịch & Điểm danh QR', featureEn: 'Booking portal & QR check-in', free: true, starter: true, pro: true, scale: true },
      { featureVi: 'Hàng chờ thông minh tự động', featureEn: 'Smart automated waitlists', free: false, starter: true, pro: true, scale: true },
      { featureVi: 'Thanh toán trực tiếp Stripe / SePay & VietQR', featureEn: 'Direct Stripe / SePay & VietQR payments', free: false, starter: true, pro: true, scale: true },
      { featureVi: 'Tên miền riêng của studio', featureEn: 'Custom studio domain', free: false, starter: true, pro: true, scale: true },
      { featureVi: 'Gỡ bỏ thương hiệu STUVIN (White-label)', featureEn: 'Remove STUVIN branding (White-label)', free: false, starter: 'Add-on 99k / $9', pro: true, scale: true },
    ],
  },
  {
    categoryVi: '3. Tiếp thị, Tự động hóa & Bán hàng',
    categoryEn: '3. Marketing, Automation & Sales',
    rows: [
      { featureVi: 'Nhắc lịch Email / Zalo ZNS', featureEn: 'Email / Zalo ZNS reminders', free: false, starter: true, pro: true, scale: true },
      { featureVi: 'Quy trình tự động hóa', featureEn: 'Automation workflows', free: false, starter: '3 workflows', pro: 'Không giới hạn', scale: 'Không giới hạn' },
      { featureVi: 'Công cụ tiếp thị (Ưu đãi, Thẻ quà, Giới thiệu, Tích điểm)', featureEn: 'Marketing suite (Promos, Gift cards, Referrals, Loyalty)', free: false, starter: false, pro: true, scale: true },
      { featureVi: 'Leads CRM, Hộp thư hợp nhất & Đánh giá 5 sao', featureEn: 'Leads CRM, Unified Inbox & Google Reviews', free: false, starter: false, pro: true, scale: true },
      { featureVi: 'Bán lẻ tại quầy lễ tân (POS)', featureEn: 'Front-desk retail POS', free: false, starter: false, pro: true, scale: true },
      { featureVi: 'Phân tích nâng cao & Tỷ lệ giữ chân', featureEn: 'Advanced retention analytics', free: false, starter: 'Cơ bản', pro: 'Chuyên sâu', scale: 'Chuyên sâu' },
    ],
  },
  {
    categoryVi: '4. Lương HLV & Vận hành Đa cơ sở',
    categoryEn: '4. Payroll & Multi-Location Scale',
    rows: [
      { featureVi: 'Tính lương & hoa hồng HLV tự động', featureEn: 'Instructor payroll & commission', free: false, starter: false, pro: 'Không giới hạn', scale: 'Không giới hạn' },
      { featureVi: 'Thẻ tập toàn hệ thống liên chi nhánh', featureEn: 'Cross-location All-Access passes', free: false, starter: false, pro: false, scale: true },
      { featureVi: 'Báo cáo so sánh tài chính giữa các cơ sở', featureEn: 'Multi-branch performance compare', free: false, starter: false, pro: false, scale: true },
      { featureVi: 'Cổng kết nối Open API & Webhooks', featureEn: 'Full Open API & Webhooks', free: false, starter: false, pro: false, scale: true },
      { featureVi: 'Đào tạo 1-1 & Hỗ trợ chuyên biệt (SLA 1h)', featureEn: '1-on-1 onboarding & Dedicated SLA (1h)', free: false, starter: false, pro: false, scale: true },
    ],
  },
]

function localizeCellValue(val: string, isVi: boolean): string {
  if (val === 'Không giới hạn') return isVi ? 'Không giới hạn' : 'Unlimited'
  if (val === '1 (+ Add-on)') return isVi ? '1 (+ Add-on)' : '1 (+ Add-on)'
  if (val === '≤ 3 (+ Add-on)') return isVi ? '≤ 3 (+ Add-on)' : '≤ 3 (+ Add-on)'
  if (val === '≤ 10 (+ Add-on)') return isVi ? '≤ 10 (+ Add-on)' : '≤ 10 (+ Add-on)'
  if (val === '≤ 30 lớp/tháng') return isVi ? '≤ 30 lớp/tháng' : '≤ 30 classes/mo'
  if (val === '≤ 3 loại') return isVi ? '≤ 3 loại' : '≤ 3 types'
  if (val === '3 workflows') return isVi ? '3 quy trình' : '3 workflows'
  if (val === 'Cơ bản') return isVi ? 'Cơ bản' : 'Basic'
  if (val === 'Chuyên sâu') return isVi ? 'Chuyên sâu' : 'Advanced'
  if (val === 'Add-on 99k / $9') return isVi ? 'Add-on 99k/th' : 'Add-on $9/mo'
  return val
}

const TRUSTED_STUDIOS = [
  { name: 'ONYX', type: 'PILATES' },
  { name: 'MERIDIAN', type: 'WELLNESS' },
  { name: 'EAST OF EDEN', type: 'YOGA' },
  { name: 'SWEAT', type: 'HIIT' },
  { name: 'PI STUDIO', type: 'REFORMER' },
  { name: 'MAD', type: 'STRENGTH' },
  { name: '1|SCULPT', type: 'BARRE' },
  { name: 'ZENITH', type: 'CYCLING' },
  { name: 'BONDI', type: 'FITNESS' },
]

interface FaqItem {
  id: string
  questionVi: string
  questionEn: string
  answerVi: string
  answerEn: string
}

const FAQS_LEFT: FaqItem[] = [
  {
    id: 'faq-1',
    questionVi: 'STUVIN có thu phí trên mỗi giao dịch của học viên không?',
    questionEn: 'Does STUVIN charge transaction fees on student payments?',
    answerVi:
      'Tuyệt đối 0%. Khác với các nền tảng quốc tế (thường thu 2.5% phí trên mọi giao dịch), STUVIN cam kết 0% transaction fee trọn đời. Toàn bộ 100% học phí của học viên được chuyển thẳng vào tài khoản ngân hàng VietQR của bạn.',
    answerEn:
      'Strictly 0%. Unlike international platforms (which take 2.5% on every checkout), STUVIN charges 0% transaction fee. 100% of member payments flow directly to your bank account.',
  },
  {
    id: 'faq-2',
    questionVi: 'Gói Free (0đ) có bị giới hạn thời gian sử dụng không?',
    questionEn: 'Is the Free plan time-limited?',
    answerVi:
      'Gói Free hoàn toàn miễn phí 0đ mãi mãi (≤ 50 học viên, ≤ 30 lớp/tháng, 1 cơ sở). Được thiết kế riêng cho HLV cá nhân và nhóm nhỏ bắt đầu vận hành chuyên nghiệp trên STUVIN Cloud mà không lo chi phí.',
    answerEn:
      'The Free plan is $0 free forever (up to 50 active members, 30 classes/month, 1 location). Built for solo instructors and small clubs starting out on STUVIN Cloud with zero cost.',
  },
  {
    id: 'faq-3',
    questionVi: 'Tôi có được hỗ trợ chuyển dữ liệu từ phần mềm cũ sang STUVIN không?',
    questionEn: 'Do you help migrate data from my current software or Excel?',
    answerVi:
      'Có. Đội ngũ kỹ thuật của STUVIN sẽ hỗ trợ chuyển đổi toàn bộ danh sách học viên, gói thẻ còn hạn và dữ liệu lịch học từ phần mềm cũ (KiotViet, Mindbody,...) hoặc file Excel sang STUVIN hoàn toàn miễn phí mà không làm gián đoạn việc đặt lớp.',
    answerEn:
      'Yes. Our team will migrate your entire member roster, active passes, and schedule history from your previous tool or Excel free of charge with zero studio downtime.',
  },
  {
    id: 'faq-7',
    questionVi: 'Gói FREE trên STUVIN Cloud khác gì với STUVIN Community Edition (GitHub)?',
    questionEn: 'How does the FREE STUVIN Cloud tier differ from STUVIN Community Edition?',
    answerVi:
      'Gói FREE trên STUVIN Cloud là dịch vụ vận hành sẵn (Zero-Ops, không cần VPS/kỹ thuật, có sẵn subdomain, backup & SSL) giới hạn ≤ 50 học viên và 30 lớp/tháng. Trong khi đó, STUVIN Community Edition (mã nguồn mở AGPL-3.0 trên GitHub) mở khóa 100% tính năng quản trị cho 1 Studio không giới hạn học viên, nhưng bạn tự cài đặt & vận hành hạ tầng Docker, PostgreSQL, sao lưu, SSL và giữ nguyên nhãn Powered by STUVIN.',
    answerEn:
      'The FREE STUVIN Cloud plan is fully managed (Zero-Ops hosting, backups, and SSL included) with limits of up to 50 active members and 30 classes/month. STUVIN Community Edition (AGPL-3.0 on GitHub) unlocks 100% of Studio features for 1 Studio on your own server via Docker Compose, while you manage infrastructure, backups, SMTP/SSL, and keep Powered by STUVIN attribution intact.',
  },
]

const FAQS_RIGHT: FaqItem[] = [
  {
    id: 'faq-4',
    questionVi: 'STUVIN có giá rẻ hơn các nền tảng quốc tế như thế nào?',
    questionEn: 'How does STUVIN compare to international platforms?',
    answerVi:
      'STUVIN rẻ hơn từ 3 đến 4 lần so với các phần mềm studio quốc tế. Gói Starter chỉ 249,000đ/tháng ($19/mo), gói Pro chỉ 599,000đ/tháng ($49/mo), gói Scale chỉ 1,199,000đ/tháng ($99/mo) kèm 0% phí giao dịch và hỗ trợ cả Stripe quốc tế lẫn VietQR / Zalo ZNS tại Việt Nam.',
    answerEn:
      'STUVIN is 3x to 4x more affordable than legacy studio platforms like Mindbody or Momence. Starter is $19/mo, Pro is $49/mo, and Scale is $99/mo with 0% platform transaction fees and open-core transparency.',
  },
  {
    id: 'faq-5',
    questionVi: 'Tôi có thể nâng cấp, hạ cấp hoặc hủy gói bất kỳ lúc nào không?',
    questionEn: 'Can I upgrade, downgrade, or cancel anytime?',
    answerVi:
      'Có. Bạn hoàn toàn chủ động thay đổi gói dịch vụ bất kỳ lúc nào ngay trong trang quản trị. Không có phí phạt hay bất kỳ cam kết ngầm nào. Khi chọn thanh toán theo năm, bạn được chiết khấu ngay 20%.',
    answerEn:
      'Yes. You can upgrade, downgrade, or cancel anytime in your dashboard without penalties. Paying annually unlocks an instant 20% discount.',
  },
  {
    id: 'faq-6',
    questionVi: 'Studio có nhiều chi nhánh nên chọn gói nào?',
    questionEn: 'Which plan should multi-location studios choose?',
    answerVi:
      'Gói Starter phù hợp cho 1 cơ sở, gói Pro bao gồm sẵn đến 3 cơ sở và gói Scale (1,199,000đ/tháng) bao gồm đến 10 cơ sở cùng thẻ tập All-Access liên chi nhánh, báo cáo so sánh và Open API. Bạn có thể mua thêm Add-on cơ sở bổ sung linh hoạt chỉ 149,000đ/cơ sở/tháng cho mọi gói trả phí.',
    answerEn:
      'Starter covers 1 location, Pro includes up to 3 locations, and Scale ($99/mo) includes up to 10 locations with cross-branch All-Access passes, consolidated reporting, and Open API. Extra locations can be added to any paid plan for just $10/location/mo.',
  },
  {
    id: 'faq-8',
    questionVi: 'Tôi có thể tự host STUVIN Community rồi sau này chuyển lên STUVIN Cloud không?',
    questionEn: 'Can I self-host STUVIN Community now and migrate to STUVIN Cloud later?',
    answerVi:
      'Hoàn toàn được. STUVIN Community và STUVIN Cloud dùng chung cấu trúc cơ sở dữ liệu PostgreSQL & Prisma chuẩn. Khi studio mở rộng nhiều chi nhánh hoặc muốn gỡ nhãn thương hiệu (White-label) theo giấy phép thương mại, đội ngũ STUVIN sẽ hỗ trợ nhập toàn bộ dữ liệu sang STUVIN Cloud không gián đoạn.',
    answerEn:
      'Yes. STUVIN Community and STUVIN Cloud share the same PostgreSQL & Prisma schema. Whenever you outgrow single-studio self-hosting, need multi-branch management, or want White-label branding under a commercial plan, our team can seamlessly migrate your data to STUVIN Cloud.',
  },
]

// ============================================================================
// MAIN PRICING CLIENT COMPONENT
// ============================================================================

export function PricingClient() {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('annual')
  const [openFaqIds, setOpenFaqIds] = useState<string[]>(['faq-1', 'faq-4'])
  const [quoteModalPlan, setQuoteModalPlan] = useState<string | null>(null)
  const [quoteFormSubmitted, setQuoteFormSubmitted] = useState(false)
  const [quoteName, setQuoteName] = useState('')
  const [quotePhone, setQuotePhone] = useState('')
  const [quoteStudio, setQuoteStudio] = useState('')
  const [quoteMembers, setQuoteMembers] = useState('')

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const handleQuoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await fetch('/api/public/webchat/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studioSlug: 'stuvin-platform',
          name: quoteName.trim() || 'Pricing Quote Lead',
          phone: quotePhone.trim() || '0900000000',
          message: `[Pricing Plan: ${quoteModalPlan || 'Custom'}] ${quoteStudio.trim()} (${quoteMembers.trim()})`,
        }),
      })
    } catch {
      // Non-fatal fallback
    }
    setQuoteFormSubmitted(true)
    setQuoteName('')
    setQuotePhone('')
    setQuoteStudio('')
    setQuoteMembers('')
    setTimeout(() => {
      setQuoteModalPlan(null)
      setQuoteFormSubmitted(false)
    }, 2800)
  }

  return (
    <div style={{ backgroundColor: '#0F172A', minHeight: '100vh', position: 'relative' }}>
      {/* Global Floating Navbar */}
      <PublicNavbar />

      {/* ========================================================================= */}
      {/* CURTAIN UPPER: LIGHT/CLEAN EDITORIAL CONTAINER */}
      {/* ========================================================================= */}
      <div
        id="curtain-upper"
        style={{
          position: 'relative',
          zIndex: 10,
          backgroundColor: '#FAFBFB',
          borderBottomLeftRadius: '44px',
          borderBottomRightRadius: '44px',
          boxShadow: '0 32px 64px -16px rgba(0, 0, 0, 0.45)',
          overflow: 'hidden',
        }}
      >
        {/* ----------------------------------------------------------------------- */}
        {/* 1. HERO SECTION & PRICING CARDS */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            paddingTop: '136px',
            paddingBottom: '70px',
            paddingLeft: '24px',
            paddingRight: '24px',
            maxWidth: '1320px',
            margin: '0 auto',
            textAlign: 'center',
          }}
        >
          {/* Eyebrow badge */}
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
              marginBottom: '16px',
              fontFamily: 'var(--font-inter)',
            }}
          >
            <Sparkle size={14} weight="fill" />
            <span>{isVi ? '0% PHÍ GIAO DỊCH • MINH BẠCH VÀ LINH HOẠT' : '0% TRANSACTION FEE • CLEAR & FLEXIBLE'}</span>
          </div>

          {/* Main Headline (User-requested exact text) */}
          <h1
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: 'clamp(38px, 5.2vw, 64px)',
              fontWeight: 900,
              letterSpacing: '-0.03em',
              color: '#0F172A',
              margin: '0 0 16px 0',
              lineHeight: 1.12,
            }}
          >
            {isVi ? 'Minh bạch ngay từ đầu.' : 'Clear pricing. No surprises.'}
          </h1>

          {/* Subheading (User-requested exact text) */}
          <p
            style={{
              fontFamily: 'var(--font-inter)',
              fontSize: '18px',
              color: '#64748B',
              maxWidth: '680px',
              margin: '0 auto 28px auto',
              lineHeight: 1.6,
            }}
          >
            {isVi
              ? 'Chọn gói STUVIN phù hợp và đồng hành cùng studio khi bạn phát triển.'
              : 'Choose a STUVIN plan that grows with your studio.'}
          </p>

          {/* Pill Action Button: Get Started (User-requested) */}
          <div style={{ marginBottom: '40px' }}>
            <Link
              href="/register"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                backgroundColor: '#2DD4BF',
                color: '#071813',
                padding: '13px 32px',
                borderRadius: '9999px',
                fontSize: '15px',
                fontWeight: 700,
                textDecoration: 'none',
                boxShadow: '0 8px 24px -4px rgba(45, 212, 191, 0.45)',
                transition: 'all 200ms ease',
                fontFamily: 'var(--font-inter)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = '#5EEAD4'
                e.currentTarget.style.transform = 'translateY(-2px)'
                e.currentTarget.style.boxShadow = '0 12px 28px -4px rgba(45, 212, 191, 0.6)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = '#2DD4BF'
                e.currentTarget.style.transform = 'translateY(0)'
                e.currentTarget.style.boxShadow = '0 8px 24px -4px rgba(45, 212, 191, 0.45)'
              }}
            >
              <span>{isVi ? 'Bắt đầu miễn phí' : 'Get Started Free'}</span>
              <ArrowRight size={16} weight="bold" />
            </Link>
          </div>

          {/* Billing Cycle Switcher Toggle (Monthly / Annual -20%) */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              backgroundColor: '#F1F5F9',
              padding: '5px',
              borderRadius: '9999px',
              border: '1px solid #E2E8F0',
              marginBottom: '48px',
            }}
          >
            <button
              onClick={() => setBillingCycle('monthly')}
              style={{
                padding: '8px 20px',
                borderRadius: '9999px',
                border: 'none',
                backgroundColor: billingCycle === 'monthly' ? '#FFFFFF' : 'transparent',
                color: billingCycle === 'monthly' ? '#0F172A' : '#64748B',
                fontSize: '13.5px',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: billingCycle === 'monthly' ? '0 2px 8px rgba(0, 0, 0, 0.08)' : 'none',
                transition: 'all 150ms ease',
                fontFamily: 'var(--font-inter)',
              }}
            >
              {isVi ? 'Thanh toán theo tháng' : 'Monthly billing'}
            </button>

            <button
              onClick={() => setBillingCycle('annual')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 20px',
                borderRadius: '9999px',
                border: 'none',
                backgroundColor: billingCycle === 'annual' ? '#FFFFFF' : 'transparent',
                color: billingCycle === 'annual' ? '#0F172A' : '#64748B',
                fontSize: '13.5px',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: billingCycle === 'annual' ? '0 2px 8px rgba(0, 0, 0, 0.08)' : 'none',
                transition: 'all 150ms ease',
                fontFamily: 'var(--font-inter)',
              }}
            >
              <span>{isVi ? 'Thanh toán theo năm' : 'Annual billing'}</span>
              <span
                style={{
                  backgroundColor: '#CCFBF1',
                  color: '#0F766E',
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '9999px',
                }}
              >
                {isVi ? 'Giảm 20%' : 'Save 20%'}
              </span>
            </button>
          </div>

          {/* 4 OFFICIAL PRICING CARDS GRID */}
          <div
            className="pricing-cards-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '20px',
              alignItems: 'stretch',
              textAlign: 'left',
            }}
          >
            {OFFICIAL_TIERS.map((tier) => {
              const Icon = tier.icon
              const isDark = tier.isPopular
              const currentPrice =
                billingCycle === 'annual' ? tier.priceAnnualMonthly : tier.priceMonthly
              const currentPriceUSD =
                billingCycle === 'annual' ? tier.priceAnnualMonthlyUSD : tier.priceMonthlyUSD

              return (
                <div
                  key={tier.id}
                  style={{
                    backgroundColor: isDark ? '#072018' : '#FFFFFF',
                    color: isDark ? '#FFFFFF' : '#0F172A',
                    borderRadius: '24px',
                    border: isDark
                      ? '2px solid #2DD4BF'
                      : '1px solid #E2E8F0',
                    padding: '32px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    position: 'relative',
                    boxShadow: isDark
                      ? '0 24px 48px -12px rgba(6, 42, 32, 0.5), 0 0 0 1px rgba(45, 212, 191, 0.2)'
                      : '0 4px 20px -4px rgba(0, 0, 0, 0.05)',
                    transition: 'transform 250ms ease, box-shadow 250ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-6px)'
                    if (!isDark) {
                      e.currentTarget.style.boxShadow = '0 16px 36px -8px rgba(0, 0, 0, 0.1)'
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)'
                    if (!isDark) {
                      e.currentTarget.style.boxShadow = '0 4px 20px -4px rgba(0, 0, 0, 0.05)'
                    }
                  }}
                >
                  {/* Top Popular Pill Badge */}
                  {tier.isPopular && (
                    <div
                      style={{
                        position: 'absolute',
                        top: '-13px',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        backgroundColor: '#2DD4BF',
                        color: '#071813',
                        fontSize: '11px',
                        fontWeight: 900,
                        padding: '4px 14px',
                        borderRadius: '9999px',
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        boxShadow: '0 4px 12px rgba(45, 212, 191, 0.5)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {isVi ? tier.popularBadgeVi : tier.popularBadgeEn}
                    </div>
                  )}

                  <div>
                    {/* Top Row: Icon + Target Tag */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
                      <div
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '12px',
                          backgroundColor: isDark ? 'rgba(45, 212, 191, 0.18)' : '#ECFDF5',
                          color: isDark ? '#2DD4BF' : '#0D9488',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Icon size={20} weight="bold" />
                      </div>

                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          color: isDark ? '#2DD4BF' : '#0D9488',
                          backgroundColor: isDark ? 'rgba(45, 212, 191, 0.12)' : '#F0FDFA',
                          border: isDark ? '1px solid rgba(45, 212, 191, 0.25)' : '1px solid #CCFBF1',
                          padding: '3px 8px',
                          borderRadius: '6px',
                        }}
                      >
                        {isVi ? tier.locations : (tier.locationsEn || tier.locations)}
                      </span>
                    </div>

                    {/* Tier Name */}
                    <h3
                      style={{
                        fontFamily: 'var(--font-manrope)',
                        fontSize: '24px',
                        fontWeight: 900,
                        margin: '0 0 4px 0',
                        color: isDark ? '#FFFFFF' : '#0F172A',
                        letterSpacing: '-0.02em',
                      }}
                    >
                      {tier.name}
                    </h3>

                    {/* Tagline */}
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: isDark ? '#5EEAD4' : '#0D9488',
                        fontStyle: 'italic',
                        marginBottom: '10px',
                      }}
                    >
                      “{isVi ? tier.taglineVi : tier.taglineEn}”
                    </div>

                    {/* Price Block */}
                    <div style={{ marginBottom: '16px', minHeight: '62px' }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px' }}>
                        <span
                          style={{
                            fontFamily: 'var(--font-manrope)',
                            fontSize: '32px',
                            fontWeight: 900,
                            color: isDark ? '#FFFFFF' : '#0F172A',
                            letterSpacing: '-0.03em',
                          }}
                        >
                          {isVi
                            ? (currentPrice === 0 ? '0đ' : `${currentPrice.toLocaleString('vi-VN')}đ`)
                            : (currentPriceUSD === 0 ? '$0' : `$${currentPriceUSD}`)}
                        </span>
                        <span style={{ fontSize: '13px', color: isDark ? 'rgba(255, 255, 255, 0.65)' : '#64748B' }}>
                          / {isVi ? 'tháng' : 'mo'}
                        </span>
                      </div>

                      <div style={{ fontSize: '12px', color: isDark ? '#5EEAD4' : '#64748B', marginTop: '2px' }}>
                        {tier.id === 'free'
                          ? (isVi ? '0đ mãi mãi • 0% phí' : '$0 forever • 0% fee')
                          : billingCycle === 'annual'
                          ? (isVi
                              ? `${tier.annualBilled.toLocaleString('vi-VN')}đ/năm • ${tier.annualSavingsVi}`
                              : `Billed annually ($${tier.annualBilledUSD}/yr) • ${tier.annualSavingsEn}`)
                          : (isVi ? 'Thanh toán từng tháng linh hoạt' : 'Flexible monthly billing')}
                      </div>
                    </div>

                    {/* Short Description */}
                    <p
                      style={{
                        fontSize: '13px',
                        lineHeight: 1.5,
                        color: isDark ? 'rgba(255, 255, 255, 0.75)' : '#64748B',
                        margin: '0 0 24px 0',
                        minHeight: '44px',
                      }}
                    >
                      {isVi ? tier.descriptionVi : tier.descriptionEn}
                    </p>

                    {/* Feature Checks */}
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                        marginBottom: '28px',
                        borderTop: isDark
                          ? '1px solid rgba(255, 255, 255, 0.12)'
                          : '1px solid #F1F5F9',
                        paddingTop: '18px',
                      }}
                    >
                      {(isVi ? tier.featuresVi : tier.featuresEn).map((feat, idx) => (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '8px',
                            fontSize: '12.5px',
                            lineHeight: 1.45,
                            color: isDark ? '#F1F5F9' : '#334155',
                          }}
                        >
                          <Check
                            size={15}
                            weight="bold"
                            style={{
                              color: isDark ? '#2DD4BF' : '#0D9488',
                              flexShrink: 0,
                              marginTop: '2px',
                            }}
                          />
                          <span style={{ fontWeight: idx === 0 && tier.id !== 'free' ? 700 : 450 }}>
                            {feat}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* CTA Button: Get Started (User-requested) */}
                  <Link
                    href={
                      tier.id === 'free'
                        ? tier.ctaHref
                        : `${tier.ctaHref}&cycle=${billingCycle === 'annual' ? 'yearly' : 'monthly'}`
                    }
                    style={{
                      width: '100%',
                      padding: '12px 18px',
                      borderRadius: '9999px',
                      border: 'none',
                      backgroundColor: isDark ? '#2DD4BF' : '#0F172A',
                      color: isDark ? '#072018' : '#FFFFFF',
                      fontSize: '14px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      textDecoration: 'none',
                      transition: 'all 150ms ease',
                      fontFamily: 'var(--font-inter)',
                      boxSizing: 'border-box',
                    }}
                    onMouseEnter={(e) => {
                      if (isDark) {
                        e.currentTarget.style.backgroundColor = '#5EEAD4'
                      } else {
                        e.currentTarget.style.backgroundColor = '#1E293B'
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (isDark) {
                        e.currentTarget.style.backgroundColor = '#2DD4BF'
                      } else {
                        e.currentTarget.style.backgroundColor = '#0F172A'
                      }
                    }}
                  >
                    <span>
                      {isVi
                        ? tier.id === 'free'
                          ? 'Bắt đầu miễn phí'
                          : 'Bắt đầu ngay'
                        : tier.id === 'free'
                        ? 'Get Started Free'
                        : 'Get Started'}
                    </span>
                    <ArrowRight size={15} weight="bold" />
                  </Link>
                </div>
              )
            })}
          </div>

          {/* ------------------------------------------------------------------- */}
          {/* 1B. COMMUNITY EDITION (OPEN SOURCE SELF-HOSTED) BANNER              */}
          {/* ------------------------------------------------------------------- */}
          <div
            className="community-edition-banner"
            style={{
              marginTop: '28px',
              background: 'linear-gradient(135deg, #072018 0%, #0F172A 60%, #1E1B4B 100%)',
              borderRadius: '24px',
              border: '1px solid rgba(45, 212, 191, 0.28)',
              padding: '32px 36px',
              display: 'grid',
              gridTemplateColumns: '1.35fr auto',
              gap: '28px',
              alignItems: 'center',
              boxShadow: '0 20px 44px -16px rgba(15, 23, 42, 0.4)',
            }}
          >
            <div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '4px 12px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(45, 212, 191, 0.14)',
                  border: '1px solid rgba(45, 212, 191, 0.32)',
                  color: '#2DD4BF',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  marginBottom: '12px',
                }}
              >
                <GitBranch size={13} weight="bold" />
                <span>{isVi ? 'Mã nguồn mở · AGPL-3.0' : 'Open Source · AGPL-3.0'}</span>
              </div>

              <h3
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(22px, 2.6vw, 28px)',
                  fontWeight: 800,
                  color: '#FFFFFF',
                  margin: '0 0 8px 0',
                  letterSpacing: '-0.02em',
                }}
              >
                STUVIN Community Edition
              </h3>

              <p
                style={{
                  fontSize: '14.5px',
                  lineHeight: 1.6,
                  color: 'rgba(241, 245, 249, 0.8)',
                  margin: '0 0 18px 0',
                  maxWidth: '660px',
                }}
              >
                {isVi
                  ? 'Phiên bản mã nguồn mở tự vận hành (Self-Hosted) của STUVIN có sẵn trên GitHub — mở khóa 100% tính năng quản trị cho 1 Studio bằng 1 lệnh Docker Compose. Bạn tự vận hành VPS, sao lưu PostgreSQL, SSL/SMTP và giữ nguyên nhãn Powered by STUVIN.'
                  : 'A standard, self-hosted open-source version of STUVIN is available on GitHub — unlocking 100% of Studio features for 1 Studio via Docker Compose. Self-manage your server, PostgreSQL backups, SSL/SMTP, and keep Powered by STUVIN attribution intact.'}
              </p>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '14px',
                  fontSize: '12.5px',
                  color: '#CBD5E1',
                }}
              >
                {[
                  isVi ? '1 Studio · 100% tính năng Studio' : '1 Studio · 100% Studio features',
                  isVi ? 'Cài đặt 1 lệnh Docker Compose' : '1-Command Docker Compose',
                  isVi ? 'Giữ nhãn Powered by STUVIN' : 'Powered by STUVIN attribution',
                  isVi ? 'Tự vận hành hạ tầng (không Multi-Studio SaaS)' : 'Self-managed infra (single Studio)',
                ].map((bullet) => (
                  <span key={bullet} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Check size={14} weight="bold" color="#2DD4BF" />
                    <span>{bullet}</span>
                  </span>
                ))}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                alignItems: 'stretch',
                minWidth: '220px',
              }}
            >
              <GitHubStarPill
                variant="dark"
                label={isVi ? 'Xem trên GitHub' : 'View on GitHub'}
              />
              <a
                href={getDocsLink('/self-hosting/docker')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '7px',
                  padding: '10px 18px',
                  borderRadius: '9999px',
                  backgroundColor: '#2DD4BF',
                  color: '#071813',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  textDecoration: 'none',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <TerminalWindow size={15} weight="bold" />
                <span>{isVi ? 'Hướng dẫn Self-Host' : 'Self-Hosting Guide'}</span>
              </a>
              <Link
                href="/open-source"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  padding: '4px 8px',
                  color: '#5EEAD4',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                <BookOpen size={14} weight="bold" />
                <span>{isVi ? 'So sánh Cloud vs. Community →' : 'Compare Cloud vs. Community →'}</span>
              </Link>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 2. TRUSTED STUDIOS LOGO BANNER */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            padding: '44px 24px 54px 24px',
            maxWidth: '1240px',
            margin: '0 auto',
            textAlign: 'center',
            borderTop: '1px solid #EEF2F6',
          }}
        >
          <div
            style={{
              fontSize: '12.5px',
              fontWeight: 700,
              color: '#94A3B8',
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              marginBottom: '24px',
            }}
          >
            {isVi ? 'Được tin dùng bởi các Boutique Studio hàng đầu' : 'Trusted by top boutique studios'}
          </div>

          <div
            className="trusted-studios-ribbon"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexWrap: 'wrap',
              gap: '36px',
            }}
          >
            {TRUSTED_STUDIOS.map((studio, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  opacity: 0.65,
                  transition: 'opacity 200ms ease',
                  cursor: 'default',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
                onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.65')}
              >
                <span
                  style={{
                    fontFamily: 'var(--font-manrope)',
                    fontSize: '15px',
                    fontWeight: 900,
                    letterSpacing: '0.08em',
                    color: '#0F172A',
                  }}
                >
                  {studio.name}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 3. ZERO-DOWNTIME DATA MIGRATION & ONBOARDING BANNER */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            maxWidth: '1240px',
            margin: '0 auto 80px auto',
            padding: '0 24px',
          }}
        >
          <div
            className="scale-split-container"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1.35fr',
              gap: '24px',
              alignItems: 'stretch',
            }}
          >
            {/* Left Photo Column */}
            <div
              style={{
                borderRadius: '28px',
                overflow: 'hidden',
                minHeight: '420px',
                position: 'relative',
                boxShadow: '0 16px 36px -10px rgba(0, 0, 0, 0.12)',
              }}
            >
              <img
                src="/images/2-pilates.jpg"
                alt="STUVIN Studio Onboarding & Migration"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background:
                    'linear-gradient(to top, rgba(7, 32, 24, 0.5) 0%, transparent 60%)',
                }}
              />
            </div>

            {/* Right Branded Card Column */}
            <div
              style={{
                backgroundColor: '#072018',
                borderRadius: '28px',
                padding: '44px 40px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                position: 'relative',
                overflow: 'hidden',
                boxShadow: '0 20px 48px -12px rgba(6, 42, 32, 0.5)',
              }}
            >
              {/* Subtle Decorative Pattern Watermark */}
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: '-40px',
                  right: '-40px',
                  width: '320px',
                  height: '320px',
                  opacity: 0.06,
                  pointerEvents: 'none',
                  backgroundImage: `radial-gradient(#2DD4BF 2px, transparent 2px)`,
                  backgroundSize: '20px 20px',
                }}
              />

              <div>
                {/* Title with Mint Dot */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    marginBottom: '10px',
                  }}
                >
                  <h2
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: '34px',
                      fontWeight: 900,
                      color: '#FFFFFF',
                      margin: 0,
                      letterSpacing: '-0.02em',
                    }}
                  >
                    {isVi ? 'Chuyển đổi 0đ' : 'Free Migration'}
                  </h2>
                  <div
                    style={{
                      width: '10px',
                      height: '10px',
                      borderRadius: '9999px',
                      backgroundColor: '#2DD4BF',
                      boxShadow: '0 0 12px #2DD4BF',
                    }}
                  />
                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      color: '#2DD4BF',
                      backgroundColor: 'rgba(45, 212, 191, 0.15)',
                      padding: '3px 10px',
                      borderRadius: '9999px',
                    }}
                  >
                    {isVi ? 'Không gián đoạn • Hỗ trợ 1-1' : 'Zero Downtime • White-Glove Setup'}
                  </span>
                </div>

                <p
                  style={{
                    fontSize: '14.5px',
                    color: 'rgba(255, 255, 255, 0.75)',
                    margin: '0 0 28px 0',
                    lineHeight: 1.6,
                    maxWidth: '520px',
                  }}
                >
                  {isVi
                    ? 'Bạn đang vận hành studio bằng Excel, KiotViet hay Mindbody? Đội ngũ kỹ thuật STUVIN sẽ nhập toàn bộ danh sách hội viên, gói thẻ còn hạn và lịch tập sang hệ thống mới hoàn toàn miễn phí — học viên vẫn đặt lịch liên tục không gián đoạn.'
                    : 'Currently running your studio on Excel, KiotViet, or Mindbody? Our onboarding team will migrate your entire member roster, active passes, and schedule history to STUVIN free of charge with zero studio downtime.'}
                </p>

                {/* Features Checklist */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                    marginBottom: '36px',
                  }}
                >
                  {[
                    isVi ? 'Bảo toàn 100% hồ sơ học viên, số buổi tập còn lại và lịch sử thẻ' : '100% member history, active passes, and remaining sessions preserved',
                    isVi ? 'Chuyển đổi chuẩn xác từ file Excel, Google Sheets, KiotViet, Mindbody' : 'Seamless data import from Excel, Google Sheets, Mindbody, or KiotViet',
                    isVi ? 'Thiết lập phòng tập, gói thẻ, quy định bảo lưu và lịch học trong 24 giờ' : 'Full studio setup, pricing tiers, and class schedules ready in 24 hours',
                    isVi ? 'Đào tạo trực tiếp 1-1 cho chủ studio, nhân sự lễ tân và đội ngũ giáo viên' : '1-on-1 personalized training for studio owners, front-desk & instructors',
                    isVi ? 'Cam kết 0% phí giao dịch — 100% học phí chuyển thẳng vào VietQR của bạn' : 'Strictly 0% transaction fee — 100% of revenue flows straight to your bank',
                  ].map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        fontSize: '13.5px',
                        color: '#F1F5F9',
                      }}
                    >
                      <Check size={16} weight="bold" color="#2DD4BF" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Migration CTA Button: Opens Interactive Consultation Modal */}
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setQuoteModalPlan(
                      isVi
                        ? 'Chuyển đổi dữ liệu 0đ & Thiết lập Studio 1-1'
                        : 'Free Data Migration & Studio Setup'
                    )
                  }
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    backgroundColor: '#2DD4BF',
                    color: '#071813',
                    padding: '13px 30px',
                    borderRadius: '9999px',
                    fontSize: '14px',
                    fontWeight: 800,
                    border: 'none',
                    cursor: 'pointer',
                    boxShadow: '0 8px 24px -4px rgba(45, 212, 191, 0.45)',
                    transition: 'all 200ms ease',
                    fontFamily: 'var(--font-inter)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = '#5EEAD4'
                    e.currentTarget.style.transform = 'translateY(-2px)'
                    e.currentTarget.style.boxShadow =
                      '0 12px 28px -4px rgba(45, 212, 191, 0.6)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = '#2DD4BF'
                    e.currentTarget.style.transform = 'translateY(0)'
                    e.currentTarget.style.boxShadow =
                      '0 8px 24px -4px rgba(45, 212, 191, 0.45)'
                  }}
                >
                  <span>{isVi ? 'Đăng ký hỗ trợ chuyển dữ liệu' : 'Request Free Migration'}</span>
                  <ArrowRight size={15} weight="bold" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 4. ADD-ON STORE (TÙY CHỌN MUA THÊM CHÍNH THỨC) */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            maxWidth: '1240px',
            margin: '0 auto 80px auto',
            padding: '0 24px',
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: '36px' }}>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 800,
                color: '#0D9488',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                marginBottom: '8px',
              }}
            >
              ADD-ON STORE
            </div>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(28px, 4vw, 40px)',
                fontWeight: 900,
                color: '#0F172A',
                letterSpacing: '-0.02em',
                margin: '0 0 12px 0',
              }}
            >
              {isVi ? 'Tùy chọn mở rộng theo nhu cầu' : 'Optional add-on modules'}
            </h2>
            <p style={{ fontSize: '15px', color: '#64748B', maxWidth: '580px', margin: '0 auto' }}>
              {isVi
                ? 'Nâng cấp tính năng chuyên biệt bất kỳ lúc nào để tối đa hóa doanh thu và chăm sóc hội viên.'
                : 'Supercharge your operations with specialized add-ons anytime.'}
            </p>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '18px',
            }}
          >
            {ADD_ONS.map((addon) => {
              const AddonIcon = addon.icon
              return (
                <div
                  key={addon.id}
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '20px',
                    border: '1px solid #E2E8F0',
                    padding: '24px 20px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.03)',
                    transition: 'transform 200ms ease, box-shadow 200ms ease, border-color 200ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-4px)'
                    e.currentTarget.style.boxShadow = '0 12px 28px -6px rgba(15, 23, 42, 0.08)'
                    e.currentTarget.style.borderColor = '#CBD5E1'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'none'
                    e.currentTarget.style.boxShadow = '0 4px 16px rgba(0, 0, 0, 0.03)'
                    e.currentTarget.style.borderColor = '#E2E8F0'
                  }}
                >
                  <div>
                    <div
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        backgroundColor: '#F0FDFA',
                        color: '#0D9488',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginBottom: '14px',
                      }}
                    >
                      <AddonIcon size={18} weight="bold" />
                    </div>

                    <h4
                      style={{
                        fontFamily: 'var(--font-manrope)',
                        fontSize: '16px',
                        fontWeight: 800,
                        color: '#0F172A',
                        margin: '0 0 6px 0',
                      }}
                    >
                      {isVi ? addon.name : addon.nameEn}
                    </h4>

                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', marginBottom: '10px' }}>
                      <span
                        style={{
                          fontFamily: 'var(--font-manrope)',
                          fontSize: '18px',
                          fontWeight: 900,
                          color: '#0D9488',
                        }}
                      >
                        {isVi ? addon.price : addon.priceEn}
                      </span>
                      <span style={{ fontSize: '11.5px', color: '#64748B' }}>{isVi ? addon.period : addon.periodEn}</span>
                    </div>

                    <p style={{ fontSize: '12.5px', color: '#64748B', lineHeight: 1.5, margin: 0 }}>
                      {isVi ? addon.description : addon.descriptionEn}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 5. DETAILED COMPARISON MATRIX TABLE */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            maxWidth: '1240px',
            margin: '0 auto 80px auto',
            padding: '0 24px',
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: '36px' }}>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 800,
                color: '#0D9488',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                marginBottom: '8px',
              }}
            >
              {isVi ? 'BẢNG SO SÁNH TỔNG HỢP' : 'FEATURE MATRIX'}
            </div>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(28px, 4vw, 40px)',
                fontWeight: 900,
                color: '#0F172A',
                letterSpacing: '-0.02em',
                margin: '0 0 12px 0',
              }}
            >
              {isVi ? 'So sánh chi tiết tính năng giữa các gói' : 'Compare plan features in detail'}
            </h2>
            <p style={{ fontSize: '15px', color: '#64748B', maxWidth: '620px', margin: '0 auto' }}>
              {isVi
                ? 'Minh bạch 100% định mức tính năng, không phát sinh chi phí ẩn trong suốt quá trình vận hành.'
                : '100% transparent feature limits, no hidden charges.'}
            </p>
          </div>

          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '24px',
              border: '1px solid #E2E8F0',
              overflowX: 'auto',
              boxShadow: '0 8px 30px -8px rgba(0, 0, 0, 0.04)',
            }}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '760px' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
                  <th style={{ padding: '20px 24px', fontSize: '14px', fontWeight: 800, color: '#0F172A', width: '36%' }}>
                    {isVi ? 'Tính năng' : 'Feature'}
                  </th>
                  <th style={{ padding: '20px 16px', fontSize: '14px', fontWeight: 800, color: '#0F172A', textAlign: 'center', width: '16%' }}>
                    FREE
                  </th>
                  <th style={{ padding: '20px 16px', fontSize: '14px', fontWeight: 800, color: '#0F172A', textAlign: 'center', width: '16%' }}>
                    STARTER
                  </th>
                  <th style={{ padding: '20px 16px', fontSize: '14px', fontWeight: 800, color: '#0D9488', textAlign: 'center', backgroundColor: '#F0FDFA', width: '16%' }}>
                    PRO ★
                  </th>
                  <th style={{ padding: '20px 16px', fontSize: '14px', fontWeight: 800, color: '#0F172A', textAlign: 'center', width: '16%' }}>
                    SCALE
                  </th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON_DATA.map((cat, cIdx) => (
                  <React.Fragment key={cIdx}>
                    <tr style={{ backgroundColor: '#F1F5F9', borderTop: '1px solid #E2E8F0', borderBottom: '1px solid #E2E8F0' }}>
                      <td colSpan={5} style={{ padding: '12px 24px', fontSize: '12.5px', fontWeight: 800, color: '#0F172A', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        {isVi ? cat.categoryVi : cat.categoryEn}
                      </td>
                    </tr>
                    {cat.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        style={{
                          borderBottom: '1px solid #F1F5F9',
                          transition: 'background-color 150ms ease',
                        }}
                      >
                        <td style={{ padding: '14px 24px', fontSize: '13.5px', color: '#1E293B', fontWeight: 500 }}>
                          {isVi ? row.featureVi : row.featureEn}
                        </td>
                        <td style={{ padding: '14px 16px', fontSize: '13px', textAlign: 'center', color: '#475569' }}>
                          {typeof row.free === 'boolean' ? (
                            row.free ? <Check size={16} weight="bold" color="#0D9488" style={{ margin: '0 auto' }} /> : <X size={15} color="#CBD5E1" style={{ margin: '0 auto' }} />
                          ) : (
                            <span style={{ fontWeight: 600 }}>{localizeCellValue(row.free, isVi)}</span>
                          )}
                        </td>
                        <td style={{ padding: '14px 16px', fontSize: '13px', textAlign: 'center', color: '#475569' }}>
                          {typeof row.starter === 'boolean' ? (
                            row.starter ? <Check size={16} weight="bold" color="#0D9488" style={{ margin: '0 auto' }} /> : <X size={15} color="#CBD5E1" style={{ margin: '0 auto' }} />
                          ) : (
                            <span style={{ fontWeight: 600 }}>{localizeCellValue(row.starter, isVi)}</span>
                          )}
                        </td>
                        <td style={{ padding: '14px 16px', fontSize: '13px', textAlign: 'center', color: '#0D9488', backgroundColor: '#F0FDFA' }}>
                          {typeof row.pro === 'boolean' ? (
                            row.pro ? <Check size={16} weight="bold" color="#0D9488" style={{ margin: '0 auto' }} /> : <X size={15} color="#CBD5E1" style={{ margin: '0 auto' }} />
                          ) : (
                            <span style={{ fontWeight: 700 }}>{localizeCellValue(row.pro, isVi)}</span>
                          )}
                        </td>
                        <td style={{ padding: '14px 16px', fontSize: '13px', textAlign: 'center', color: '#475569' }}>
                          {typeof row.scale === 'boolean' ? (
                            row.scale ? <Check size={16} weight="bold" color="#0D9488" style={{ margin: '0 auto' }} /> : <X size={15} color="#CBD5E1" style={{ margin: '0 auto' }} />
                          ) : (
                            <span style={{ fontWeight: 600 }}>{localizeCellValue(row.scale, isVi)}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 6. CUSTOMER TESTIMONIAL QUOTE BANNER */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            padding: '40px 24px 74px 24px',
            maxWidth: '1080px',
            margin: '0 auto',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 16px',
              borderRadius: '9999px',
              backgroundColor: '#F0FDFA',
              border: '1px solid #CCFBF1',
              color: '#0D9488',
              fontSize: '12.5px',
              fontWeight: 700,
              marginBottom: '24px',
            }}
          >
            <Heart size={14} weight="fill" />
            <span>{isVi ? 'Chia sẻ từ nhà sáng lập' : 'Customer testimonials'}</span>
          </div>

          <blockquote
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: 'clamp(24px, 3.4vw, 38px)',
              fontWeight: 800,
              letterSpacing: '-0.025em',
              color: '#0F172A',
              lineHeight: 1.3,
              margin: '0 auto 20px auto',
              maxWidth: '860px',
            }}
          >
            {isVi
              ? '“STUVIN giúp chúng tôi tự động hóa hoàn toàn từ xếp lịch, thanh toán VietQR động đến tính hoa hồng HLV. 0% phí giao dịch đã giúp studio tiết kiệm hàng chục triệu mỗi tháng.”'
              : '“We needed an all-in-one tool to centralize scheduling, bookings, payments, and member CRM. STUVIN checked all the boxes with 0% fee.”'}
          </blockquote>

          <div
            style={{
              fontSize: '14px',
              fontWeight: 600,
              color: '#64748B',
              letterSpacing: '0.02em',
            }}
          >
            {isVi
              ? 'Elena Vương • Đồng sáng lập & Giám đốc Điều hành, Paper Dress Yoga (Thảo Điền, TP. Thủ Đức)'
              : 'Elena Vuong • Co-founder & Managing Director, Paper Dress Yoga (Thao Dien, Thu Duc City)'}
          </div>
        </section>

        {/* ----------------------------------------------------------------------- */}
        {/* 7. FAQ SECTION: "Key things to know" (2-COLUMN CARDS ACCORDION) */}
        {/* ----------------------------------------------------------------------- */}
        <section
          style={{
            padding: '20px 24px 100px 24px',
            maxWidth: '1200px',
            margin: '0 auto',
          }}
        >
          {/* FAQ Header */}
          <div style={{ marginBottom: '36px' }}>
            <div
              style={{
                fontSize: '12.5px',
                fontWeight: 800,
                color: '#0D9488',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                marginBottom: '8px',
              }}
            >
              FAQ
            </div>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(30px, 4vw, 42px)',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: '#0F172A',
                margin: 0,
              }}
            >
              {isVi ? 'Những câu hỏi thường gặp' : 'Key things to know'}
            </h2>
          </div>

          {/* 2-Column Grid of Accordion Cards */}
          <div
            className="faq-two-columns-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '18px',
              alignItems: 'start',
            }}
          >
            {/* Left Column */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {FAQS_LEFT.map((faq) => {
                const isOpen = openFaqIds.includes(faq.id)

                return (
                  <div
                    key={faq.id}
                    style={{
                      backgroundColor: '#F1F5F9',
                      borderRadius: '18px',
                      overflow: 'hidden',
                      transition: 'all 200ms ease',
                      border: isOpen ? '1px solid #CBD5E1' : '1px solid transparent',
                    }}
                  >
                    <button
                      onClick={() => toggleFaq(faq.id)}
                      style={{
                        width: '100%',
                        padding: '18px 22px',
                        border: 'none',
                        background: 'transparent',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '14px',
                        cursor: 'pointer',
                        color: '#0F172A',
                        fontFamily: 'var(--font-manrope)',
                        fontSize: '15.5px',
                        fontWeight: 700,
                        lineHeight: 1.4,
                      }}
                    >
                      <span>{isVi ? faq.questionVi : faq.questionEn}</span>
                      <div
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '9999px',
                          backgroundColor: '#E2E8F0',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          color: '#475569',
                        }}
                      >
                        {isOpen ? <Minus size={13} weight="bold" /> : <Plus size={13} weight="bold" />}
                      </div>
                    </button>

                    {isOpen && (
                      <div
                        style={{
                          padding: '0 22px 20px 22px',
                          fontSize: '13.5px',
                          color: '#475569',
                          lineHeight: 1.65,
                          fontFamily: 'var(--font-inter)',
                          borderTop: '1px solid rgba(203, 213, 225, 0.4)',
                          paddingTop: '12px',
                        }}
                      >
                        {isVi ? faq.answerVi : faq.answerEn}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Right Column */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {FAQS_RIGHT.map((faq) => {
                const isOpen = openFaqIds.includes(faq.id)

                return (
                  <div
                    key={faq.id}
                    style={{
                      backgroundColor: '#F1F5F9',
                      borderRadius: '18px',
                      overflow: 'hidden',
                      transition: 'all 200ms ease',
                      border: isOpen ? '1px solid #CBD5E1' : '1px solid transparent',
                    }}
                  >
                    <button
                      onClick={() => toggleFaq(faq.id)}
                      style={{
                        width: '100%',
                        padding: '18px 22px',
                        border: 'none',
                        background: 'transparent',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '14px',
                        cursor: 'pointer',
                        color: '#0F172A',
                        fontFamily: 'var(--font-manrope)',
                        fontSize: '15.5px',
                        fontWeight: 700,
                        lineHeight: 1.4,
                      }}
                    >
                      <span>{isVi ? faq.questionVi : faq.questionEn}</span>
                      <div
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '9999px',
                          backgroundColor: '#E2E8F0',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          color: '#475569',
                        }}
                      >
                        {isOpen ? <Minus size={13} weight="bold" /> : <Plus size={13} weight="bold" />}
                      </div>
                    </button>

                    {isOpen && (
                      <div
                        style={{
                          padding: '0 22px 20px 22px',
                          fontSize: '13.5px',
                          color: '#475569',
                          lineHeight: 1.65,
                          fontFamily: 'var(--font-inter)',
                          borderTop: '1px solid rgba(203, 213, 225, 0.4)',
                          paddingTop: '12px',
                        }}
                      >
                        {isVi ? faq.answerVi : faq.answerEn}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      </div>

      {/* ========================================================================= */}
      {/* 8. PRE-FOOTER CTA (STICKY REVEAL CURTAIN - MATCHING FEATURES SPEC) */}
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
              ? 'Nền tảng tối ưu cho các boutique studio vận hành thông minh'
              : 'The optimal platform for boutique studios to run smart'
          }
          subtitle={
            isVi
              ? 'Tự mình trải nghiệm sự khác biệt và tối ưu hóa vận hành studio ngay hôm nay.'
              : 'Experience the difference and optimize your studio operations today.'
          }
          ctaText={isVi ? 'Bắt đầu miễn phí' : 'Get Started Free'}
          ctaHref="/register"
          isHomepage={true}
        />
      </div>

      {/* ========================================================================= */}
      {/* 9. ATTACHED PUBLIC FOOTER */}
      {/* ========================================================================= */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>

      {/* ========================================================================= */}
      {/* INTERACTIVE QUOTE / DEMO MODAL */}
      {/* ========================================================================= */}
      {quoteModalPlan && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 999,
            backgroundColor: 'rgba(15, 23, 42, 0.8)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
          }}
          onClick={() => setQuoteModalPlan(null)}
        >
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '24px',
              maxWidth: '520px',
              width: '100%',
              padding: '36px',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.5)',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setQuoteModalPlan(null)}
              style={{
                position: 'absolute',
                top: '20px',
                right: '20px',
                width: '32px',
                height: '32px',
                borderRadius: '9999px',
                backgroundColor: '#F1F5F9',
                color: '#475569',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={16} weight="bold" />
            </button>

            {quoteFormSubmitted ? (
              <div style={{ textAlign: 'center', padding: '30px 10px' }}>
                <CheckCircle size={56} weight="fill" color="#0D9488" style={{ margin: '0 auto 16px' }} />
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                  {isVi ? 'Yêu Cầu Đã Được Gửi Thành Công!' : 'Request Sent Successfully!'}
                </h3>
                <p style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.6 }}>
                  {isVi
                    ? 'Chuyên viên tư vấn giải pháp STUVIN sẽ liên hệ lại qua Zalo/Điện thoại trong vòng 15 phút làm việc để đồng hành cùng bạn.'
                    : 'A STUVIN specialist will contact you via Phone/Email within 15 minutes to assist your studio.'}
                </p>
              </div>
            ) : (
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#0D9488', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '6px' }}>
                  {isVi ? 'Tư vấn & Đồng hành cùng STUVIN' : 'Consultation & Studio Onboarding'}
                </div>
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: '0 0 8px 0' }}>
                  {quoteModalPlan}
                </h3>
                <p style={{ fontSize: '13.5px', color: '#64748B', margin: '0 0 24px 0', lineHeight: 1.5 }}>
                  {isVi
                    ? 'Điền thông tin bên dưới, chuyên viên kỹ thuật STUVIN sẽ liên hệ hỗ trợ studio của bạn trong vòng 15 phút làm việc.'
                    : 'Provide your details below and a STUVIN specialist will contact your studio within 15 minutes.'}
                </p>

                <form onSubmit={handleQuoteSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isVi ? 'Họ và tên của bạn *' : 'Your full name *'}
                    </label>
                    <input
                      required
                      type="text"
                      name="fullName"
                      value={quoteName}
                      onChange={(e) => setQuoteName(e.target.value)}
                      placeholder={isVi ? 'Ví dụ: Hoàng Long' : 'e.g. Alex Johnson'}
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                        outline: 'none',
                        fontFamily: 'var(--font-inter)',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isVi ? 'Số điện thoại / Zalo *' : 'Phone / WhatsApp *'}
                    </label>
                    <input
                      required
                      type="tel"
                      name="phone"
                      value={quotePhone}
                      onChange={(e) => setQuotePhone(e.target.value)}
                      placeholder={isVi ? '0912 345 678' : '+84 912 345 678'}
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                        outline: 'none',
                        fontFamily: 'var(--font-inter)',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isVi ? 'Tên Studio & Bộ môn *' : 'Studio Name & Modality *'}
                    </label>
                    <input
                      required
                      type="text"
                      name="studioName"
                      value={quoteStudio}
                      onChange={(e) => setQuoteStudio(e.target.value)}
                      placeholder={isVi ? 'Ví dụ: MAD Movement - Pilates' : 'e.g. Zenith Pilates'}
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                        outline: 'none',
                        fontFamily: 'var(--font-inter)',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isVi ? 'Số lượng học viên hoặc phần mềm đang dùng' : 'Member count or current software'}
                    </label>
                    <input
                      type="text"
                      name="memberCount"
                      value={quoteMembers}
                      onChange={(e) => setQuoteMembers(e.target.value)}
                      placeholder={isVi ? 'Ví dụ: 120 học viên, đang dùng Excel / KiotViet' : 'e.g. 120 members, currently on Excel'}
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                        outline: 'none',
                        fontFamily: 'var(--font-inter)',
                      }}
                    />
                  </div>

                  <button
                    type="submit"
                    style={{
                      marginTop: '8px',
                      padding: '13px',
                      borderRadius: '9999px',
                      backgroundColor: '#2DD4BF',
                      color: '#071813',
                      fontSize: '14px',
                      fontWeight: 800,
                      border: 'none',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      boxShadow: '0 8px 20px -4px rgba(45, 212, 191, 0.45)',
                      fontFamily: 'var(--font-inter)',
                    }}
                  >
                    <span>{isVi ? 'Gửi thông tin bắt đầu' : 'Submit & Get Started'}</span>
                    <ArrowRight size={16} weight="bold" />
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* RESPONSIVE STYLES */}
      {/* ========================================================================= */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media (max-width: 1100px) {
              .pricing-cards-grid {
                grid-template-columns: repeat(2, 1fr) !important;
              }
              .scale-split-container {
                grid-template-columns: 1fr !important;
              }
              .community-edition-banner {
                grid-template-columns: 1fr !important;
              }
            }
            @media (max-width: 640px) {
              .pricing-cards-grid {
                grid-template-columns: 1fr !important;
              }
              .faq-two-columns-grid {
                grid-template-columns: 1fr !important;
              }
            }
          `,
        }}
      />
    </div>
  )
}
