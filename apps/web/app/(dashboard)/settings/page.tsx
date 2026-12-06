'use client'

import { useState, useEffect, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@stuvin/api-client'
import { authClient } from '@/lib/auth-client'
import { Button } from '@/components/ui/button'
import {
  User,
  Buildings,
  Users,
  IdentificationCard,
  Bank,
  CalendarDots,
  ChatDots,
  CirclesFour,
  Check,
  Copy,
  SignOut,
  ArrowLeft,
  ArrowSquareOut,
  X,
  Question,
  UploadSimple,
  SpinnerGap,
  CheckCircle,
  WarningCircle,
  Robot,
  type Icon,
} from '@phosphor-icons/react'
import { DEFAULT_ORG_PREFERENCES, type TerminologyPreset } from '@stuvin/organization/organization-types'
import { TERMINOLOGY_PRESETS } from '@stuvin/organization/org-preferences'
import { compressLogoImage } from '@/lib/image-compress'
import { AiAgentSettingsSection } from './components/ai-agent-settings-section'
import { LocationsSettingsSection } from './components/locations-settings-section'
import { StripeMerchantSettingsSection } from './components/stripe-merchant-settings-section'

type SettingsTabType =
  | 'account'
  | 'general'
  | 'info'
  | 'wording'
  | 'locations'
  | 'team'
  | 'customers'
  | 'offerings'
  | 'payments'
  | 'taxes'
  | 'policies'
  | 'waivers'
  | 'embeds'
  | 'messaging'
  | 'developer'
  | 'ai-agent'

interface TeamInvitationItem {
  id: string
  email: string
  role: string
  status: string
  createdAt: string
}

interface SettingLinkItem {
  id: string
  label: string
  labelVi?: string
  href?: string
  section?: string
}

interface SettingCategoryItem {
  id: string
  title: string
  titleVi: string
  description: string
  descriptionVi: string
  icon: Icon
  links: SettingLinkItem[]
}

const SETTINGS_CATEGORIES_GRID: SettingCategoryItem[] = [
  {
    id: 'host-account',
    title: 'Host account',
    titleVi: 'Tài khoản Host',
    description: 'Edit your email address, profile picture, time zone of your studio',
    descriptionVi: 'Chỉnh sửa email, ảnh đại diện, múi giờ và thông tin studio của bạn',
    icon: User,
    links: [
      { id: 'info', label: 'Info', labelVi: 'Thông tin chung', section: 'info' },
      { id: 'general', label: 'General setup', labelVi: 'Thiết lập tổng quan', section: 'general' },
      { id: 'membership-settings', label: 'Membership settings', labelVi: 'Cấu hình gói hội viên', href: '/memberships' },
      { id: 'wording', label: 'Wording customizations', labelVi: 'Tùy chỉnh thuật ngữ', section: 'wording' },
      { id: 'security', label: 'Security', labelVi: 'Bảo mật', section: 'team' },
      { id: 'custom-payment-methods', label: 'Custom payment methods', labelVi: 'Phương thức thanh toán tùy chỉnh', section: 'payments' },
    ],
  },
  {
    id: 'studio',
    title: 'Studio',
    titleVi: 'Studio & Chi nhánh',
    description: 'Manage instructors, set up pay rates, manage locations.',
    descriptionVi: 'Quản lý giáo viên hướng dẫn, cấu hình lương, cơ sở & phòng tập.',
    icon: Buildings,
    links: [
      { id: 'instructors', label: 'Instructors', labelVi: 'Giáo viên', href: '/teachers' },
      { id: 'pay-rates', label: 'Pay rates', labelVi: 'Bảng lương & thù lao', href: '/payroll/pay-rates' },
      { id: 'locations-tax', label: 'Locations, Rooms & Tax settings', labelVi: 'Cơ sở, Phòng tập & Cấu hình thuế', section: 'locations' },
      { id: 'spot-scheduling', label: 'Spot scheduling', labelVi: 'Đặt vị trí tập (Spot)', section: 'locations' },
    ],
  },
  {
    id: 'staff-management',
    title: 'Staff management',
    titleVi: 'Quản lý Nhân sự',
    description: 'Manage staff accounts, roles, permissions, hourly rates and staff tasks.',
    descriptionVi: 'Quản lý tài khoản nhân viên, vai trò, phân quyền, chấm công và nhiệm vụ.',
    icon: Users,
    links: [
      { id: 'staff-accounts', label: 'Staff accounts', labelVi: 'Tài khoản nhân viên', href: '/team/staff-accounts' },
      { id: 'roles', label: 'Roles', labelVi: 'Vai trò & Phân quyền', href: '/team/roles' },
      { id: 'hourly-rates', label: 'Hourly rates', labelVi: 'Mức lương theo giờ', href: '/payroll/hourly-rates' },
      { id: 'manage-staff-hours', label: 'Manage staff hours', labelVi: 'Quản lý giờ làm việc', href: '/payroll/hours' },
      { id: 'staff-tasks', label: 'Staff tasks', labelVi: 'Nhiệm vụ nhân viên', href: '/tasks' },
    ],
  },
  {
    id: 'customers',
    title: 'Customers',
    titleVi: 'Khách hàng & Hội viên',
    description: 'Manage cancellations, memberships, custom info fields.',
    descriptionVi: 'Quản lý chính sách hủy lịch, bảo lưu, trường thông tin tùy chỉnh.',
    icon: IdentificationCard,
    links: [
      { id: 'custom-info-fields', label: 'Custom info fields', labelVi: 'Trường thông tin tùy chỉnh', href: '/customers/fields' },
      { id: 'freeze-policy', label: 'Freeze policy', labelVi: 'Chính sách đóng băng / bảo lưu', section: 'policies' },
      { id: 'cancellation-policy', label: 'Cancellation policy', labelVi: 'Chính sách hủy lịch', section: 'policies' },
      { id: 'customer-referrals', label: 'Customer referrals', labelVi: 'Giới thiệu khách hàng', href: '/customer-referrals' },
      { id: 'tags', label: 'Tags', labelVi: 'Nhãn phân loại (Tags)', href: '/customers/tags' },
      { id: 'agreements-waivers', label: 'Agreements, Waivers & Privacy policy', labelVi: 'Điều khoản miễn trừ & Quyền riêng tư', section: 'waivers' },
    ],
  },
  {
    id: 'administrative',
    title: 'Administrative',
    titleVi: 'Hành chính & Kế toán',
    description: 'Manage your billing and payouts.',
    descriptionVi: 'Quản lý thanh toán hóa đơn studio và cổng nhận tiền.',
    icon: Bank,
    links: [
      { id: 'get-paid', label: 'Get paid (Stripe / SePay)', labelVi: 'Cổng nhận tiền (Stripe / SePay)', section: 'payments' },
      { id: 'billing', label: 'Billing', labelVi: 'Gói thuê bao phần mềm', href: '/billing' },
      { id: 'sale-documents', label: 'Sale documents', labelVi: 'Mẫu chứng từ bán hàng', section: 'taxes' },
      { id: 'tipping', label: 'Tipping', labelVi: 'Cấu hình tiền tip', section: 'taxes' },
    ],
  },
  {
    id: 'offerings',
    title: 'Offerings',
    titleVi: 'Gói dịch vụ & Bảng giá',
    description: 'Manage the set-up and customizations of your offerings.',
    descriptionVi: 'Quản lý thiết lập và tùy chỉnh các dịch vụ của bạn.',
    icon: CalendarDots,
    links: [
      { id: 'class-settings', label: 'Class settings', labelVi: 'Cấu hình lớp học', href: '/classes' },
      { id: 'appointment-settings', label: 'Appointment settings', labelVi: 'Cấu hình lịch hẹn dịch vụ', href: '/appointments' },
      { id: 'branding', label: 'Branding', labelVi: 'Thương hiệu & Giao diện', section: 'info' },
      { id: 'gift-card-page', label: 'Gift card creation page', labelVi: 'Trang tạo thẻ quà tặng', href: '/memberships?tab=gift-cards' },
      { id: 'price-rules', label: 'Price rules', labelVi: 'Quy tắc giá động', section: 'offerings' },
      { id: 'waitlist-settings', label: 'Waitlist settings', labelVi: 'Cấu hình danh sách chờ', section: 'offerings' },
    ],
  },
  {
    id: 'messaging',
    title: 'Messaging',
    titleVi: 'Tin nhắn & Thông báo',
    description: 'Manage interactions with your customers.',
    descriptionVi: 'Quản lý tương tác và chăm sóc khách hàng.',
    icon: ChatDots,
    links: [
      { id: 'email-templates', label: 'Email templates', labelVi: 'Mẫu email tự động', href: '/marketing/templates' },
      { id: 'sent-messages', label: 'Sent messages', labelVi: 'Lịch sử gửi tin', href: '/inbox/email-journal' },
      { id: 'phone-number', label: 'Phone number', labelVi: 'Cấu hình số điện thoại / SMS', href: '/settings/messaging' },
      { id: 'inbox', label: 'Inbox', labelVi: 'Hộp thư đến', href: '/inbox' },
      { id: 'ai-agent-comm', label: 'AI Support Agent', labelVi: 'Trợ lý AI CSKH (24/7)', section: 'ai-agent' },
    ],
  },
  {
    id: 'ai-automations',
    title: 'AI & Automations',
    titleVi: 'Trí tuệ nhân tạo (AI) & Tự động hóa',
    description: 'Configure autonomous 24/7 AI Support Agent, custom FAQs, tone and safety handoff.',
    descriptionVi: 'Cấu hình Trợ lý AI CSKH 24/7, cơ sở tri thức FAQ, phong cách phản hồi và quy tắc chuyển tiếp.',
    icon: Robot,
    links: [
      { id: 'ai-agent', label: 'AI Support Agent', labelVi: 'Trợ lý AI CSKH (24/7)', section: 'ai-agent' },
      { id: 'marketing-automations', label: 'Marketing Sequences', labelVi: 'Chuỗi tự động hóa tiếp thị', href: '/marketing/automations' },
      { id: 'spotfiller-app', label: 'Spotfiller occupancy rules', labelVi: 'Lấp chỗ trống thông minh', href: '/marketing/spotfiller' },
    ],
  },
  {
    id: 'apps-integrations',
    title: 'Apps & integrations',
    titleVi: 'Ứng dụng & Tích hợp',
    description: 'Install apps and explore our integrations.',
    descriptionVi: 'Cài đặt ứng dụng và khám phá các tiện ích kết nối mở rộng.',
    icon: CirclesFour,
    links: [
      { id: 'integrations', label: 'Integrations', labelVi: 'Tích hợp bên thứ ba', href: '/apps/integrations' },
      { id: 'apps', label: 'Apps', labelVi: 'Kho ứng dụng (App Store)', href: '/apps' },
      { id: 'developer-api', label: 'Developer API', labelVi: 'API dành cho lập trình viên', section: 'developer' },
      { id: 'csv-imports', label: 'CSV imports', labelVi: 'Nhập / Xuất dữ liệu CSV', href: '/settings/data-export' },
    ],
  },
]

const COUNTRY_DIAL_MAP = {
  VN: { flag: '🇻🇳', dial: '+84', name: 'Viet Nam', nameVi: 'Việt Nam' },
  US: { flag: '🇺🇸', dial: '+1', name: 'United States', nameVi: 'Hoa Kỳ' },
  SG: { flag: '🇸🇬', dial: '+65', name: 'Singapore', nameVi: 'Singapore' },
  JP: { flag: '🇯🇵', dial: '+81', name: 'Japan', nameVi: 'Nhật Bản' },
  DE: { flag: '🇩🇪', dial: '+49', name: 'Germany', nameVi: 'Đức' },
  AU: { flag: '🇦🇺', dial: '+61', name: 'Australia', nameVi: 'Úc' },
  GB: { flag: '🇬🇧', dial: '+44', name: 'United Kingdom', nameVi: 'Vương quốc Anh' },
  CA: { flag: '🇨🇦', dial: '+1', name: 'Canada', nameVi: 'Canada' },
} as const

function getCountryDial(c: string): { flag: string; dial: string; name: string; nameVi: string } {
  const upper = (c || '').toUpperCase()
  if (upper.includes('VN') || upper.includes('VIET')) return COUNTRY_DIAL_MAP.VN
  if (upper.includes('US') || upper.includes('UNITED STATES')) return COUNTRY_DIAL_MAP.US
  if (upper.includes('SG') || upper.includes('SINGAPORE')) return COUNTRY_DIAL_MAP.SG
  if (upper.includes('JP') || upper.includes('JAPAN')) return COUNTRY_DIAL_MAP.JP
  if (upper.includes('DE') || upper.includes('GERMANY')) return COUNTRY_DIAL_MAP.DE
  if (upper.includes('AU') || upper.includes('AUSTRALIA')) return COUNTRY_DIAL_MAP.AU
  if (upper.includes('GB') || upper.includes('UNITED KINGDOM') || upper.includes('UK')) return COUNTRY_DIAL_MAP.GB
  if (upper.includes('CA') || upper.includes('CANADA')) return COUNTRY_DIAL_MAP.CA
  return COUNTRY_DIAL_MAP.VN
}

function SettingsPageContent() {
  const localeFromIntl = useLocale()
  const isEn = localeFromIntl === 'en'

  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()

  const rawTab = searchParams.get('tab')
  const tabAliasMap: Record<string, SettingsTabType> = {
    account: 'general',
    general: 'general',
    info: 'info',
    branding: 'info',
    wording: 'wording',
    studio: 'general',
    profile: 'general',
    membership: 'offerings',
    memberships: 'offerings',
    integrations: 'developer',
    security: 'team',
    location: 'locations',
    'ai-agent': 'ai-agent',
    ai: 'ai-agent',
  }
  const currentTab: SettingsTabType = (tabAliasMap[rawTab || ''] || rawTab || 'general') as SettingsTabType
  const [copied, setCopied] = useState(false)

  const { data: sessionData } = authClient.useSession()
  const user = sessionData?.user

  // Organization data
  const { data: orgData } = useQuery({
    queryKey: ['organization'],
    queryFn: () => apiClient.organization.get(),
  })
  const landingUrl = orgData?.slug && typeof window !== 'undefined'
    ? window.location.hostname.includes('localhost')
      ? `http://${orgData.slug}.localhost:${window.location.port || '4000'}`
      : `https://${orgData.slug}.${window.location.host.split('.').slice(-2).join('.')}`
    : null

  // Payment settings state
  const { data: providerAccounts } = useQuery({
    queryKey: ['finance', 'provider-accounts'],
    queryFn: () => apiClient.finance.providerAccounts.list(),
  })

  const savePaymentMutation = useMutation({
    mutationFn: (input: { provider: string; bankAccount?: string; bankCode?: string; webhookSecret?: string }) =>
      apiClient.finance.providerAccounts.create(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['finance', 'provider-accounts'] })
      alert(isEn ? 'Payment provider configuration saved successfully!' : 'Đã lưu cấu hình cổng thanh toán thành công!')
    },
    onError: () => {
      alert(isEn ? 'Error saving payment provider configuration.' : 'Lỗi khi lưu cấu hình cổng thanh toán.')
    },
  })

  // Org preference & profile local state
  const orgDataAny = orgData as (typeof orgData & { country?: string; logo?: string | null; settings?: Record<string, unknown> }) | undefined
  const [studioName, setStudioName] = useState(orgData?.name || '')
  const [studioLogo, setStudioLogo] = useState(orgDataAny?.logo || '')
  const [studioBio, setStudioBio] = useState('')
  const [studioPhone, setStudioPhone] = useState('')
  const [studioEmail, setStudioEmail] = useState('')
  const [country, setCountry] = useState(orgDataAny?.country || DEFAULT_ORG_PREFERENCES.country)
  const [timezone, setTimezone] = useState(orgData?.timezone || DEFAULT_ORG_PREFERENCES.timezone)
  const [currency, setCurrency] = useState(orgData?.currency || DEFAULT_ORG_PREFERENCES.currency)
  const [dateFormat, setDateFormat] = useState<string>(DEFAULT_ORG_PREFERENCES.dateFormat)
  const [terminologyPreset, setTerminologyPreset] = useState<TerminologyPreset>('fitness_studio')
  const [industry, setIndustry] = useState('')
  const [websiteUrl, setWebsiteUrl] = useState('')
  const [instagramHandle, setInstagramHandle] = useState('')
  const [allowTimezoneSwitch, setAllowTimezoneSwitch] = useState(true)
  const [checkoutLanguage, setCheckoutLanguage] = useState('vi-VN')

  const [infoSaveSuccess, setInfoSaveSuccess] = useState(false)
  const [generalSaveSuccess, setGeneralSaveSuccess] = useState(false)
  const [wordingSaveSuccess, setWordingSaveSuccess] = useState(false)
  const [offeringsSaveSuccess, setOfferingsSaveSuccess] = useState(false)
  const [messagingSaveSuccess, setMessagingSaveSuccess] = useState(false)
  const [copiedLandingUrl, setCopiedLandingUrl] = useState(false)

  // Live Customers Tab (Tags & Custom Fields) state
  const [newTagName, setNewTagName] = useState('')
  const { data: settingsTagsRes } = useQuery<{ data: Array<{ id: string; name: string; color: string; count?: number }> }>({
    queryKey: ['customers-tags'],
    queryFn: async () => {
      const res = await fetch('/api/crm/tags')
      if (!res.ok) return { data: [] }
      return res.json()
    },
    enabled: currentTab === 'customers',
  })
  const { data: settingsFieldsRes } = useQuery<{ data: Array<{ id: string; key: string; label: string; fieldType: string; isRequired: boolean }> }>({
    queryKey: ['customers-custom-fields'],
    queryFn: async () => {
      const res = await fetch('/api/customers/custom-fields')
      if (!res.ok) return { data: [] }
      return res.json()
    },
    enabled: currentTab === 'customers',
  })
  const createSettingsTagMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await fetch('/api/crm/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, color: '#4f46e5' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to create tag' : 'Không thể tạo nhãn'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers-tags'] })
      setNewTagName('')
    },
  })

  // Live Messaging Config status for Messaging tab
  const { data: settingsMessagingConfig } = useQuery<{
    exists?: boolean
    telnyx?: { enabled?: boolean }
    twilio?: { enabled?: boolean }
    androidGw?: { enabled?: boolean }
    zalo?: { enabled?: boolean }
  }>({
    queryKey: ['messaging-config'],
    queryFn: async () => {
      const res = await fetch('/api/messaging-config')
      if (!res.ok) return {}
      return res.json()
    },
    enabled: currentTab === 'messaging',
  })

  // Offerings & Messaging Trigger rules state (persisted in Organization.settings)
  const [advanceBookingDays, setAdvanceBookingDays] = useState<number>(7)
  const [bookingCutoffMinutes, setBookingCutoffMinutes] = useState<number>(15)
  const [waitlistCapacity, setWaitlistCapacity] = useState<number>(5)
  const [waitlistAutoPromotion, setWaitlistAutoPromotion] = useState<string>('AUTO')
  const [notificationTriggers, setNotificationTriggers] = useState<boolean[]>([true, true, true, true, true])

  const [bankAccount, setBankAccount] = useState('')
  const [bankCode, setBankCode] = useState('')
  const [secretKey, setSecretKey] = useState('')

  const activeSepayAccount = providerAccounts?.find((d) => d.provider === 'SEPAY')

  useEffect(() => {
    if (activeSepayAccount) {
      setBankAccount(activeSepayAccount.bankAccount || '')
      setBankCode(activeSepayAccount.bankCode || '')
    }
  }, [activeSepayAccount])

  useEffect(() => {
    if (orgDataAny) {
      setStudioName(orgDataAny.name || '')
      setStudioLogo(orgDataAny.logo || '')
      setCountry(orgDataAny.country || 'VN')
      setTimezone(orgDataAny.timezone || 'Asia/Ho_Chi_Minh')
      setCurrency(orgDataAny.currency || DEFAULT_ORG_PREFERENCES.currency)
      if (orgDataAny.dateFormat) setDateFormat(orgDataAny.dateFormat)
      if (orgDataAny.terminologyPreset) setTerminologyPreset(orgDataAny.terminologyPreset as TerminologyPreset)

      const orgSettings = (typeof orgDataAny.settings === 'object' && orgDataAny.settings !== null ? orgDataAny.settings : {}) as Record<string, unknown>
      const business = (typeof orgSettings.business === 'object' && orgSettings.business !== null ? orgSettings.business : {}) as Record<string, unknown>
      setStudioBio((business.bio as string) || (business.description as string) || '')
      setStudioPhone((business.phone as string) || '')
      setStudioEmail((business.email as string) || '')
      setIndustry((business.industry as string) || '')
      setWebsiteUrl((business.website as string) || '')
      setInstagramHandle((business.instagram as string) || '')
      if (business.allowTimezoneSwitch !== undefined) {
        setAllowTimezoneSwitch(Boolean(business.allowTimezoneSwitch))
      }
      setCheckoutLanguage((business.checkoutLanguage as string) || orgDataAny.locale || 'vi-VN')

      const offeringsCfg = (typeof orgSettings.offerings === 'object' && orgSettings.offerings !== null ? orgSettings.offerings : {}) as Record<string, unknown>
      if (typeof offeringsCfg.advanceBookingDays === 'number') setAdvanceBookingDays(offeringsCfg.advanceBookingDays)
      if (typeof offeringsCfg.bookingCutoffMinutes === 'number') setBookingCutoffMinutes(offeringsCfg.bookingCutoffMinutes)
      if (typeof offeringsCfg.waitlistCapacity === 'number') setWaitlistCapacity(offeringsCfg.waitlistCapacity)
      if (typeof offeringsCfg.waitlistAutoPromotion === 'string') setWaitlistAutoPromotion(offeringsCfg.waitlistAutoPromotion)

      if (Array.isArray(orgSettings.messagingTriggers) && orgSettings.messagingTriggers.length === 5) {
        setNotificationTriggers(orgSettings.messagingTriggers.map(Boolean))
      }
    }
  }, [orgDataAny])

  const saveOfferingsMutation = useMutation({
    mutationFn: async () => {
      const currentSettings = (typeof orgDataAny?.settings === 'object' && orgDataAny.settings !== null ? orgDataAny.settings : {}) as Record<string, unknown>
      return apiClient.organization.update({
        settings: {
          ...currentSettings,
          offerings: {
            advanceBookingDays,
            bookingCutoffMinutes,
            waitlistCapacity,
            waitlistAutoPromotion,
          },
        },
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      setOfferingsSaveSuccess(true)
      setTimeout(() => setOfferingsSaveSuccess(false), 3000)
    },
  })

  const saveMessagingTriggersMutation = useMutation({
    mutationFn: async () => {
      const currentSettings = (typeof orgDataAny?.settings === 'object' && orgDataAny.settings !== null ? orgDataAny.settings : {}) as Record<string, unknown>
      return apiClient.organization.update({
        settings: {
          ...currentSettings,
          messagingTriggers: notificationTriggers,
        },
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      setMessagingSaveSuccess(true)
      setTimeout(() => setMessagingSaveSuccess(false), 3000)
    },
  })

  // Studio Logo Upload state
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isUploadingLogo, setIsUploadingLogo] = useState(false)
  const [logoUploadError, setLogoUploadError] = useState<string | null>(null)
  const [logoUploadSuccess, setLogoUploadSuccess] = useState<string | null>(null)

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setLogoUploadError(
        isEn
          ? 'File size exceeds 5MB limit. Please choose a smaller image.'
          : 'Kích thước file vượt quá 5MB. Vui lòng chọn ảnh nhỏ hơn.',
      )
      setTimeout(() => setLogoUploadError(null), 4000)
      return
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif']
    if (!allowedTypes.includes(file.type)) {
      setLogoUploadError(
        isEn
          ? 'Invalid file format. Only JPG, PNG, WEBP, SVG, and GIF are supported.'
          : 'Định dạng file không hỗ trợ. Chỉ chấp nhận JPG, PNG, WEBP, SVG, GIF.',
      )
      setTimeout(() => setLogoUploadError(null), 4000)
      return
    }

    setIsUploadingLogo(true)
    setLogoUploadError(null)

    try {
      // 1. Tự động nén và tối ưu hóa ảnh logo (chuyển đổi WebP retina, max 512px)
      const optimization = await compressLogoImage(file, {
        maxDimension: 512,
        quality: 0.85,
        format: 'image/webp',
      })

      const fileToUpload = optimization.file
      const formData = new FormData()
      formData.append('file', fileToUpload)

      const res = await fetch('/api/organization/logo', {
        method: 'POST',
        body: formData,
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || (isEn ? 'Failed to upload logo' : 'Không thể tải lên logo'))
      }

      setStudioLogo(data.url)
      queryClient.invalidateQueries({ queryKey: ['organization'] })

      const successMsg = isEn ? 'Logo uploaded successfully!' : 'Đã tải lên logo thành công!'

      setLogoUploadSuccess(successMsg)
      setTimeout(() => setLogoUploadSuccess(null), 4000)
    } catch (err: unknown) {
      setLogoUploadError(
        err instanceof Error
          ? err.message
          : (isEn ? 'Error uploading logo' : 'Lỗi khi tải logo lên'),
      )
      setTimeout(() => setLogoUploadError(null), 5000)
    } finally {
      setIsUploadingLogo(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const handleRemoveLogo = async () => {
    if (!confirm(isEn ? 'Are you sure you want to remove the studio logo?' : 'Bạn có chắc chắn muốn xóa logo studio?')) {
      return
    }

    setIsUploadingLogo(true)
    try {
      const res = await fetch('/api/organization/logo', {
        method: 'DELETE',
      })
      if (!res.ok) {
        throw new Error(isEn ? 'Failed to remove logo' : 'Không thể xóa logo')
      }
      setStudioLogo('')
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      setLogoUploadSuccess(isEn ? 'Logo removed successfully' : 'Đã xóa logo thành công')
      setTimeout(() => setLogoUploadSuccess(null), 3000)
    } catch (err: unknown) {
      setLogoUploadError(
        err instanceof Error
          ? err.message
          : (isEn ? 'Error removing logo' : 'Lỗi khi xóa logo'),
      )
      setTimeout(() => setLogoUploadError(null), 4000)
    } finally {
      setIsUploadingLogo(false)
    }
  }

  const saveInfoMutation = useMutation({
    mutationFn: async () => {
      return apiClient.organization.update({
        logo: studioLogo.trim() ? studioLogo.trim() : null,
        settings: {
          business: {
            bio: studioBio,
          },
        },
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      setInfoSaveSuccess(true)
      setTimeout(() => setInfoSaveSuccess(false), 3000)
    },
    onError: (err: Error) => {
      alert(err.message || (isEn ? 'Failed to save studio info' : 'Lỗi khi lưu thông tin studio'))
    },
  })

  const saveGeneralMutation = useMutation({
    mutationFn: async () => {
      return apiClient.organization.update({
        country,
        currency,
        timezone,
        locale: checkoutLanguage,
        settings: {
          business: {
            bio: studioBio,
            email: studioEmail,
            phone: studioPhone,
            industry,
            website: websiteUrl,
            instagram: instagramHandle,
            allowTimezoneSwitch,
            checkoutLanguage,
          },
        },
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      setGeneralSaveSuccess(true)
      setTimeout(() => setGeneralSaveSuccess(false), 3000)
    },
    onError: (err: Error) => {
      alert(err.message || (isEn ? 'Failed to save general settings' : 'Lỗi khi lưu thiết lập tổng quan'))
    },
  })

  const saveWordingMutation = useMutation({
    mutationFn: async () => {
      return apiClient.organization.update({
        terminologyPreset,
        dateFormat,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      setWordingSaveSuccess(true)
      setTimeout(() => setWordingSaveSuccess(false), 3000)
    },
    onError: (err: Error) => {
      alert(err.message || (isEn ? 'Failed to save wording settings' : 'Lỗi khi lưu tùy chỉnh thuật ngữ'))
    },
  })

  // Organization policies query & mutation
  const { data: policiesData, isLoading: policiesLoading, isError: policiesError } = useQuery({
    queryKey: ['organization', 'policies'],
    queryFn: async () => {
      const res = await fetch('/api/organization/policies')
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch policies' : 'Không thể tải chính sách')
      return res.json()
    },
  })

  const savePoliciesMutation = useMutation({
    mutationFn: async (updated: Record<string, unknown>) => {
      const res = await fetch('/api/organization/policies', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      })
      if (!res.ok) throw new Error(isEn ? 'Failed to save policies' : 'Không thể lưu chính sách')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization', 'policies'] })
      alert(isEn ? 'Studio policies and settings updated successfully!' : 'Đã cập nhật chính sách và cài đặt studio thành công!')
    },
    onError: (err: Error) => {
      alert(err.message || (isEn ? 'Error saving policies' : 'Lỗi khi lưu chính sách'))
    },
  })

  // Policies local state
  const [freezeEnabled, setFreezeEnabled] = useState(false)
  const [maxPauseMonths, setMaxPauseMonths] = useState('')
  const [allowedFreezesPerYear, setAllowedFreezesPerYear] = useState('')

  const [lateCancelCutoffHours, setLateCancelCutoffHours] = useState('')
  const [noShowFee, setNoShowFee] = useState('')

  const [waiverRequired, setWaiverRequired] = useState(false)
  const [waiverTitle, setWaiverTitle] = useState('')
  const [waiverText, setWaiverText] = useState('')

  const [salesTaxIncluded, setSalesTaxIncluded] = useState(false)
  const [defaultTaxRate, setDefaultTaxRate] = useState('')

  // Team Invitations State & Mutation
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('ADMIN')
  const [inviteFeedback, setInviteFeedback] = useState<string | null>(null)
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null)

  const { data: invitationsData } = useQuery<{ success: boolean; invitations: TeamInvitationItem[] }>({
    queryKey: ['team-invitations'],
    queryFn: async () => {
      const res = await fetch('/api/organization/team/invite')
      if (!res.ok) return { success: false, invitations: [] }
      return res.json()
    },
  })

  const inviteMemberMutation = useMutation({
    mutationFn: async ({ email, role }: { email: string; role: string }) => {
      const res = await fetch('/api/organization/team/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to send invitation' : 'Không thể gửi lời mời'))
      return json
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['team-invitations'] })
      setInviteFeedback(
        isEn
          ? `✓ Invitation sent successfully to ${inviteEmail}!`
          : `✓ Đã gửi lời mời thành công tới ${inviteEmail}!`,
      )
      setLastInviteLink(data.inviteLink || null)
      setInviteEmail('')
    },
    onError: (err: Error) => {
      setInviteFeedback(`⚠️ ${err.message}`)
    },
  })
  const [applyTaxToCredits, setApplyTaxToCredits] = useState(false)
  const [tippingEnabled, setTippingEnabled] = useState(false)

  useEffect(() => {
    if (policiesData) {
      setFreezeEnabled(policiesData.freezePolicy?.enabled === true)
      setMaxPauseMonths(policiesData.freezePolicy?.maxPauseMonths == null ? '' : String(policiesData.freezePolicy.maxPauseMonths))
      setAllowedFreezesPerYear(policiesData.freezePolicy?.allowedPerYear == null ? '' : String(policiesData.freezePolicy.allowedPerYear))
      setLateCancelCutoffHours(policiesData.cancellationPolicy?.lateCancelCutoffHours == null ? '' : String(policiesData.cancellationPolicy.lateCancelCutoffHours))
      setNoShowFee(policiesData.cancellationPolicy?.noShowFee == null ? '' : String(policiesData.cancellationPolicy.noShowFee))
      setWaiverRequired(policiesData.waivers?.required === true)
      setWaiverTitle(policiesData.waivers?.title || '')
      setWaiverText(policiesData.waivers?.waiverText || '')
      setSalesTaxIncluded(policiesData.taxAndTipping?.salesTaxIncluded === true)
      setDefaultTaxRate(policiesData.taxAndTipping?.defaultTaxRatePercent == null ? '' : String(policiesData.taxAndTipping.defaultTaxRatePercent))
      setApplyTaxToCredits(policiesData.taxAndTipping?.applyTaxToCredits === true)
      setTippingEnabled(policiesData.taxAndTipping?.tippingEnabled === true)
    }
  }, [policiesData])

  const handleCopyUrl = () => {
    if (landingUrl) {
      navigator.clipboard.writeText(landingUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const handleSignOut = async () => {
    await authClient.signOut()
    router.push('/login')
  }

  const currentTerminology = TERMINOLOGY_PRESETS[terminologyPreset]

  if (!rawTab) {
    return (
      <div style={{ maxWidth: '1120px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px', padding: '16px 0 64px' }}>
        {/* Settings Title Header */}
        <div>
          <h1 style={{ fontFamily: 'var(--font-manrope)', fontSize: '26px', fontWeight: 800, margin: 0, color: 'var(--color-text-primary, #111827)', letterSpacing: '-0.02em' }}>
            {isEn ? 'Settings' : 'Cài đặt'}
          </h1>
        </div>

        {/* Main White Hub Card containing 8 Categories */}
        <div
          className="p-5 sm:p-9"
          style={{
            backgroundColor: 'var(--bg-surface, #FFFFFF)',
            border: '1px solid var(--color-border, #E2E8F0)',
            borderRadius: '16px',
            boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          }}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-11 gap-y-10">
            {SETTINGS_CATEGORIES_GRID.map((cat) => {
              const IconComp = cat.icon
              const catTitle = isEn ? cat.title : (cat.titleVi || cat.title)
              const catDesc = isEn ? cat.description : (cat.descriptionVi || cat.description)

              return (
                <div key={cat.id} style={{ display: 'flex', flexDirection: 'column' }}>
                  {/* Category Header (Icon + Title) */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
                    <div style={{ color: 'var(--color-primary, #4F46E5)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <IconComp size={19} weight="regular" />
                    </div>
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '15.5px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary, #111827)' }}>
                      {catTitle}
                    </h2>
                  </div>

                  {/* Category Description */}
                  <p style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary, #64748B)', margin: '0 0 12px', lineHeight: 1.45 }}>
                    {catDesc}
                  </p>

                  {/* Sub Links */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {cat.links.map((link) => {
                      const destination = link.href || (link.section ? `/settings?tab=${link.section}` : '/settings')
                      const linkText = isEn ? link.label : (link.labelVi || link.label)

                      return (
                        <Link
                          key={link.id}
                          href={destination}
                          style={{
                            fontFamily: 'var(--font-inter)',
                            fontSize: '13.5px',
                            fontWeight: 500,
                            color: 'var(--brand-text)',
                            textDecoration: 'none',
                            lineHeight: 1.4,
                            display: 'inline-block',
                            width: 'fit-content',
                            transition: 'color 150ms ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.textDecoration = 'underline'
                            e.currentTarget.style.color = 'var(--brand-primary-hover)'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.textDecoration = 'none'
                            e.currentTarget.style.color = 'var(--brand-text)'
                          }}
                        >
                          {linkText}
                        </Link>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ maxWidth: '1080px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px', padding: '8px 0 64px' }}>
      {/* Header with Back arrow button matching STUVIN */}
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '8px' }}>
        <button
          type="button"
          onClick={() => router.push('/settings')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '10px',
            background: 'none',
            border: 'none',
            padding: '4px 0',
            cursor: 'pointer',
            color: 'var(--text-primary, #111827)',
            fontSize: '20px',
            fontWeight: 700,
            fontFamily: 'var(--font-manrope, inherit)',
          }}
        >
          <ArrowLeft size={22} weight="bold" />
          <span>
            {currentTab === 'info'
              ? (isEn ? 'Your account - Info' : 'Tài khoản của bạn - Thông tin')
              : currentTab === 'general'
              ? (isEn ? 'General setup' : 'Thiết lập tổng quan')
              : currentTab === 'wording'
              ? (isEn ? 'Wording customizations' : 'Tùy chỉnh thuật ngữ')
              : currentTab === 'ai-agent'
              ? (isEn ? 'AI Support Agent' : 'Trợ lý AI CSKH (AI Support Agent)')
              : (isEn ? 'Back to Settings' : 'Quay lại Cài đặt')}
          </span>
        </button>
      </div>

      {/* TAB: INFO (Your account - Info) - Screenshot 1 Parity */}
      {currentTab === 'info' && (
        <div style={{ maxWidth: '820px', width: '100%', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Landing Page Card */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface, #FFFFFF)',
              border: '1px solid var(--border-default, #E5E7EB)',
              borderRadius: '12px',
              padding: '28px 32px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: '24px',
            }}
          >
            <div>
              <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary, #111827)', margin: '0 0 6px' }}>
                {isEn ? 'Landing Page' : 'Trang Đích (Landing Page)'}
              </h2>
              <p style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: '0 0 6px', lineHeight: 1.5 }}>
                {isEn
                  ? 'Your landing page has your live class schedule and your online pre-recorded library.'
                  : 'Trang đích của bạn hiển thị lịch học trực tiếp và thư viện video ghi sẵn.'}
              </p>
              <div style={{ fontSize: '14px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span>{isEn ? "It's located at:" : 'Được đặt tại:'}</span>
                {landingUrl ? <><a
                  href={landingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: 'var(--brand-text)',
                    fontWeight: 600,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.textDecoration = 'underline')}
                  onMouseLeave={(e) => (e.currentTarget.style.textDecoration = 'none')}
                >
                  {landingUrl}
                  <ArrowSquareOut size={15} />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(landingUrl)
                    setCopiedLandingUrl(true)
                    setTimeout(() => setCopiedLandingUrl(false), 2000)
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    color: 'var(--text-muted)',
                    fontSize: '12px',
                  }}
                  title={isEn ? 'Copy link' : 'Sao chép liên kết'}
                >
                  {copiedLandingUrl ? <Check size={14} color="#16A34A" /> : <Copy size={14} />}
                  <span>{copiedLandingUrl ? (isEn ? 'Copied' : 'Đã chép') : (isEn ? 'Copy' : 'Sao chép')}</span>
                </button></> : <span>{isEn ? 'Unavailable until studio information loads' : 'Chưa có liên kết khi thông tin studio chưa tải xong'}</span>}
              </div>
            </div>

            {/* Set your bio */}
            <div>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                {isEn ? 'Set your bio:' : 'Thiết lập giới thiệu (Bio):'}
              </label>
              <textarea
                rows={6}
                value={studioBio}
                onChange={(e) => setStudioBio(e.target.value)}
                placeholder={
                  isEn
                    ? 'Introduce your studio, coaching philosophy, highlights and offerings...'
                    : 'Giới thiệu về không gian studio, triết lý giảng dạy, điểm nổi bật và các chương trình tập...'
                }
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '14px',
                  lineHeight: 1.6,
                  color: 'var(--text-primary)',
                  outline: 'none',
                  resize: 'vertical',
                  fontFamily: 'inherit',
                  backgroundColor: 'var(--bg-surface)',
                }}
              />
            </div>

            {/* Profile image */}
            <div>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                {isEn ? 'Profile image:' : 'Ảnh đại diện / Logo:'}
              </label>

              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  minHeight: '260px',
                  border: '1.5px dashed var(--border-strong)',
                  borderRadius: '12px',
                  backgroundColor: 'var(--bg-surface-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '24px',
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
                  style={{ display: 'none' }}
                  onChange={handleLogoFileChange}
                />

                {studioLogo ? (
                  <>
                    {/* Delete button (Red square with white X icon) matching STUVIN */}
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      disabled={isUploadingLogo}
                      style={{
                        position: 'absolute',
                        top: '16px',
                        right: '16px',
                        width: '36px',
                        height: '36px',
                        borderRadius: '8px',
                        backgroundColor: '#EF4444',
                        color: '#FFFFFF',
                        border: 'none',
                        cursor: isUploadingLogo ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: '0 2px 4px rgba(239, 68, 68, 0.25)',
                        transition: 'background-color 150ms ease',
                      }}
                      title={isEn ? 'Remove image' : 'Xóa ảnh'}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#DC2626')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#EF4444')}
                    >
                      <X size={18} weight="bold" />
                    </button>

                    {/* Centered Image Preview */}
                    <div
                      style={{
                        maxWidth: '220px',
                        maxHeight: '180px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        margin: '12px 0',
                      }}
                    >
                      <img
                        src={studioLogo}
                        alt={isEn ? 'Studio profile' : 'Ảnh đại diện Studio'}
                        style={{
                          maxWidth: '100%',
                          maxHeight: '180px',
                          objectFit: 'contain',
                        }}
                      />
                    </div>

                    {/* Change image link */}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploadingLogo}
                      style={{
                        marginTop: '8px',
                        background: 'none',
                        border: 'none',
                        color: 'var(--brand-text)',
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        textDecoration: 'underline',
                      }}
                    >
                      {isUploadingLogo ? (isEn ? 'Uploading...' : 'Đang tải lên...') : (isEn ? 'Change image' : 'Thay đổi ảnh')}
                    </button>
                  </>
                ) : (
                  /* Empty state */
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      cursor: 'pointer',
                      textAlign: 'center',
                      padding: '20px',
                    }}
                  >
                    <div
                      style={{
                        width: '56px',
                        height: '56px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--brand-surface)',
                        color: 'var(--brand-text)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginBottom: '12px',
                      }}
                    >
                      {isUploadingLogo ? <SpinnerGap size={26} className="animate-spin" /> : <UploadSimple size={26} weight="bold" />}
                    </div>
                    <p style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-secondary)', margin: '0 0 4px' }}>
                      {isUploadingLogo
                        ? (isEn ? 'Optimizing & uploading...' : 'Đang tối ưu & tải lên...')
                        : (isEn ? 'Upload profile image' : 'Tải lên ảnh đại diện / Logo')}
                    </p>
                    <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: 0 }}>
                      {isEn ? 'PNG, JPG, WEBP, SVG up to 5MB' : 'PNG, JPG, WEBP, SVG dung lượng tối đa 5MB'}
                    </p>
                  </div>
                )}

                {/* Upload status feedback */}
                {logoUploadError && (
                  <div style={{ marginTop: '12px', color: 'var(--state-danger-text)', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <WarningCircle size={16} weight="fill" />
                    <span>{logoUploadError}</span>
                  </div>
                )}
                {logoUploadSuccess && (
                  <div style={{ marginTop: '12px', color: 'var(--state-success-text)', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <CheckCircle size={16} weight="fill" />
                    <span>{logoUploadSuccess}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Action Bar at bottom right */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '12px' }}>
            {infoSaveSuccess && (
              <span style={{ color: 'var(--state-success-text)', fontSize: '13.5px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Check size={18} weight="bold" />
                <span>{isEn ? 'Saved successfully!' : 'Đã lưu thành công!'}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => saveInfoMutation.mutate()}
              disabled={saveInfoMutation.isPending}
              style={{
                backgroundColor: '#5B51D8',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '10px 24px',
                fontSize: '14px',
                fontWeight: 600,
                cursor: saveInfoMutation.isPending ? 'not-allowed' : 'pointer',
                opacity: saveInfoMutation.isPending ? 0.7 : 1,
                boxShadow: '0 1px 2px rgba(91, 81, 216, 0.3)',
                transition: 'background-color 150ms ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#4A40C6')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#5B51D8')}
            >
              {saveInfoMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save' : 'Lưu')}
            </button>
          </div>
        </div>
      )}

      {/* TAB: GENERAL SETUP - Screenshot 2 Parity */}
      {(currentTab === 'general' || currentTab === 'account') && (
        <div style={{ maxWidth: '820px', width: '100%', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Card 1: Basic setup */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface, #FFFFFF)',
              border: '1px solid var(--border-default, #E5E7EB)',
              borderRadius: '12px',
              padding: '28px 32px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
            }}
          >
            <h2 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary, #111827)', margin: 0 }}>
              {isEn ? 'Basic setup' : 'Thiết lập cơ bản (Basic setup)'}
            </h2>

            {/* Business (host) name */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary, #374151)', marginBottom: '6px' }}>
                {isEn ? 'Business (host) name' : 'Tên doanh nghiệp / Studio (Host name)'}
              </label>
              <input
                type="text"
                value={studioName}
                disabled
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-default, #E5E7EB)',
                  backgroundColor: 'var(--bg-surface-muted, #F3F4F6)',
                  color: 'var(--text-secondary, #4B5563)',
                  fontSize: '14px',
                  cursor: 'not-allowed',
                }}
              />
              <p style={{ fontSize: '12px', color: 'var(--text-muted, #6B7280)', margin: '4px 0 0' }}>
                {isEn ? 'Please contact support to change your name' : 'Vui lòng liên hệ bộ phận hỗ trợ để đổi tên'}
              </p>
            </div>

            {/* Business (host) email */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary, #374151)', marginBottom: '6px' }}>
                {isEn ? 'Business (host) email' : 'Email doanh nghiệp / Studio (Host email)'}
              </label>
              <input
                type="email"
                value={studioEmail}
                disabled
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-default, #E5E7EB)',
                  backgroundColor: 'var(--bg-surface-muted, #F3F4F6)',
                  color: 'var(--text-secondary, #4B5563)',
                  fontSize: '14px',
                  cursor: 'not-allowed',
                }}
              />
              <p style={{ fontSize: '12px', color: 'var(--text-muted, #6B7280)', margin: '4px 0 0' }}>
                {isEn ? 'Please contact support to change your email' : 'Vui lòng liên hệ bộ phận hỗ trợ để đổi email'}
              </p>
            </div>

            {/* Business (host) phone number */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Business (host) phone number' : 'Số điện thoại doanh nghiệp / Studio'}
              </label>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  width: '100%',
                  maxWidth: '360px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '9px 12px',
                    backgroundColor: 'var(--bg-surface-muted)',
                    borderRight: '1px solid var(--border-default)',
                    fontSize: '14px',
                    userSelect: 'none',
                  }}
                >
                  <span>{getCountryDial(country).flag}</span>
                  <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)' }}>{getCountryDial(country).dial}</span>
                </div>
                <input
                  type="tel"
                  value={studioPhone}
                  onChange={(e) => setStudioPhone(e.target.value)}
                  placeholder={isEn ? 'e.g. 904 788 723' : 'ví dụ: 904 788 723'}
                  style={{
                    flex: 1,
                    border: 'none',
                    padding: '9px 12px',
                    fontSize: '14px',
                    outline: 'none',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>

            {/* Currency */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '6px' }}>
                <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {isEn ? 'Currency' : 'Tiền tệ (Currency)'}
                </label>
                <span title={isEn ? 'Default currency for memberships, classes and bookings' : 'Đơn vị tiền tệ chính cho gói tập, lớp học và thanh toán'}>
                  <Question size={14} color="var(--text-muted)" />
                </span>
              </div>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                style={{
                  width: '100%',
                  maxWidth: '360px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '14px',
                  color: 'var(--text-primary)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <option value="USD">USD ($)</option>
                <option value="VND">VND (₫)</option>
                <option value="EUR">EUR (€)</option>
                <option value="SGD">SGD ($)</option>
                <option value="JPY">JPY (¥)</option>
                <option value="GBP">GBP (£)</option>
                <option value="AUD">AUD ($)</option>
              </select>
            </div>

            {/* Default checkout pages language */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '6px' }}>
                <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {isEn ? 'Default checkout pages language' : 'Ngôn ngữ trang thanh toán mặc định'}
                </label>
                <span title={isEn ? 'Language presented to your customers during checkout' : 'Ngôn ngữ hiển thị cho học viên / khách hàng khi đặt lịch và thanh toán'}>
                  <Question size={14} color="var(--text-muted)" />
                </span>
              </div>
              <select
                value={checkoutLanguage}
                onChange={(e) => setCheckoutLanguage(e.target.value)}
                style={{
                  width: '100%',
                  maxWidth: '360px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '14px',
                  color: 'var(--text-primary)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <option value="vi-VN">🇻🇳 Tiếng Việt</option>
                <option value="en-US">🇺🇸 English</option>
              </select>
            </div>

            {/* Business industry */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '6px' }}>
                <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {isEn ? 'Business industry' : 'Lĩnh vực hoạt động (Industry)'}
                </label>
                <span title={isEn ? 'Helps personalize studio settings and presets' : 'Giúp tối ưu thuật ngữ và gợi ý tính năng phù hợp cho studio của bạn'}>
                  <Question size={14} color="var(--text-muted)" />
                </span>
              </div>
              <select
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                style={{
                  width: '100%',
                  maxWidth: '360px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '14px',
                  color: 'var(--text-primary)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <option value="">{isEn ? 'Not selected' : 'Chưa chọn'}</option>
                <option value="Dance">Dance</option>
                <option value="Pilates">Pilates</option>
                <option value="Yoga">Yoga</option>
                <option value="Fitness">Fitness</option>
                <option value="Martial Arts">Martial arts</option>
                <option value="Gym / Health club">Gym / Health club</option>
                <option value="Personal training">Personal training</option>
                <option value="Wellness / Spa">Wellness / Spa</option>
                <option value="Other">Other</option>
              </select>
            </div>

            {/* Country */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Country' : 'Quốc gia (Country)'}
              </label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                style={{
                  width: '100%',
                  maxWidth: '360px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '14px',
                  color: 'var(--text-primary)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <option value="VN">{isEn ? 'Viet Nam' : 'Việt Nam'}</option>
                <option value="US">{isEn ? 'United States' : 'Hoa Kỳ'}</option>
                <option value="SG">Singapore</option>
                <option value="JP">{isEn ? 'Japan' : 'Nhật Bản'}</option>
                <option value="DE">{isEn ? 'Germany' : 'Đức'}</option>
                <option value="AU">{isEn ? 'Australia' : 'Úc'}</option>
                <option value="GB">{isEn ? 'United Kingdom' : 'Vương quốc Anh'}</option>
                <option value="CA">{isEn ? 'Canada' : 'Canada'}</option>
              </select>
            </div>

            {/* Website URL */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Website URL' : 'Địa chỉ Website'}
              </label>
              <input
                type="text"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="stuvin.com"
                style={{
                  width: '100%',
                  maxWidth: '460px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  fontSize: '14px',
                  outline: 'none',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {/* Instagram */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                Instagram
              </label>
              <input
                type="text"
                value={instagramHandle}
                onChange={(e) => setInstagramHandle(e.target.value)}
                placeholder="yourstudio"
                style={{
                  width: '100%',
                  maxWidth: '460px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  fontSize: '14px',
                  outline: 'none',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          {/* Card 2: Timezone */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-default)',
              borderRadius: '12px',
              padding: '28px 32px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
            }}
          >
            <h2 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              {isEn ? 'Timezone' : 'Múi Giờ (Timezone)'}
            </h2>

            {/* Studio timezone */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '6px' }}>
                <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {isEn ? 'Studio timezone' : 'Múi giờ Studio'}
                </label>
                <span title={isEn ? 'Determines the reference timezone for classes and appointments' : 'Múi giờ chuẩn dùng để lên lịch lớp học, ca tập và chấm công'}>
                  <Question size={14} color="var(--text-muted)" />
                </span>
              </div>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                style={{
                  width: '100%',
                  maxWidth: '460px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '14px',
                  color: 'var(--text-primary)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <option value="Asia/Ho_Chi_Minh">Indochina Time - Bangkok (GMT+7) — Bangkok, Hanoi, Jakarta</option>
                <option value="Asia/Singapore">Singapore Time (GMT+8) — Singapore, Kuala Lumpur</option>
                <option value="Asia/Tokyo">Japan Standard Time (GMT+9) — Tokyo, Seoul</option>
                <option value="America/New_York">Eastern Time - US & Canada (GMT-5) — New York, Toronto</option>
                <option value="America/Chicago">Central Time - US & Canada (GMT-6) — Chicago, Mexico City</option>
                <option value="America/Denver">Mountain Time - US & Canada (GMT-7) — Denver, Edmonton</option>
                <option value="America/Los_Angeles">Pacific Time - US & Canada (GMT-8) — Los Angeles, Vancouver</option>
                <option value="Europe/London">Greenwich Mean Time (GMT+0) — London, Dublin</option>
                <option value="Europe/Paris">Central European Time (GMT+1) — Paris, Berlin, Rome</option>
                <option value="Australia/Sydney">Australian Eastern Time (GMT+10) — Sydney, Melbourne</option>
              </select>
            </div>

            {/* Switch Toggle */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '4px' }}>
              <button
                type="button"
                role="switch"
                aria-checked={allowTimezoneSwitch}
                onClick={() => setAllowTimezoneSwitch(!allowTimezoneSwitch)}
                style={{
                  position: 'relative',
                  display: 'inline-flex',
                  height: '24px',
                  width: '44px',
                  flexShrink: 0,
                  cursor: 'pointer',
                  borderRadius: '9999px',
                  border: '2px solid transparent',
                  backgroundColor: allowTimezoneSwitch ? 'var(--brand-primary)' : 'var(--border-strong)',
                  transition: 'background-color 200ms ease',
                  outline: 'none',
                  padding: 0,
                }}
              >
                <span
                  style={{
                    pointerEvents: 'none',
                    display: 'inline-block',
                    height: '20px',
                    width: '20px',
                    borderRadius: '50%',
                    backgroundColor: '#FFFFFF',
                    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.2)',
                    transform: allowTimezoneSwitch ? 'translateX(20px)' : 'translateX(0px)',
                    transition: 'transform 200ms ease',
                  }}
                />
              </button>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '13.5px', color: 'var(--text-secondary)' }}>
                  {isEn
                    ? 'Let customers switch between studio and their local timezone at checkout'
                    : 'Cho phép khách hàng chuyển đổi giữa múi giờ của studio và múi giờ địa phương khi thanh toán'}
                </span>
                <span title={isEn ? 'Customers booking from overseas can toggle schedule times to their own local clock' : 'Khách hàng đặt lịch từ các múi giờ khác nhau có thể chuyển đổi lịch tập sang giờ địa phương của họ'}>
                  <Question size={14} color="var(--text-muted)" />
                </span>
              </div>
            </div>
          </div>

          {/* Card 3: Admin Account (Discrete) */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-default)',
              borderRadius: '12px',
              padding: '24px 32px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 16px', color: 'var(--text-primary)' }}>
              {isEn ? 'Admin Account' : 'Tài Khoản Quản Trị Viên (Admin Account)'}
            </h2>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '16px' }}>
              <div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '2px' }}>{isEn ? 'User Name' : 'Tên người dùng'}</div>
                <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{user?.name || '—'}</div>
              </div>
              <div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '2px' }}>{isEn ? 'Login Email' : 'Email đăng nhập'}</div>
                <div style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)' }}>{user?.email || '—'}</div>
              </div>
              <div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '2px' }}>{isEn ? 'Subdomain' : 'Tên miền phụ (Subdomain)'}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--brand-text)' }}>
                    {landingUrl || '—'}
                  </span>
                  <button onClick={handleCopyUrl} disabled={!landingUrl} style={{ background: 'none', border: 'none', cursor: landingUrl ? 'pointer' : 'not-allowed', color: 'var(--text-muted)' }}>
                    {copied ? <Check size={16} color="#059669" /> : <Copy size={16} />}
                  </button>
                </div>
              </div>
            </div>

            <Button variant="danger-outlined" onClick={handleSignOut}>
              <SignOut size={16} style={{ marginRight: '6px' }} /> {isEn ? 'Sign Out of Studio' : 'Đăng Xuất Khỏi Studio'}
            </Button>
          </div>

          {/* Action Bar at bottom right */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '12px' }}>
            {generalSaveSuccess && (
              <span style={{ color: 'var(--state-success-text)', fontSize: '13.5px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Check size={18} weight="bold" />
                <span>{isEn ? 'Saved successfully!' : 'Đã lưu thành công!'}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => saveGeneralMutation.mutate()}
              disabled={saveGeneralMutation.isPending}
              style={{
                backgroundColor: '#5B51D8',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '10px 24px',
                fontSize: '14px',
                fontWeight: 600,
                cursor: saveGeneralMutation.isPending ? 'not-allowed' : 'pointer',
                opacity: saveGeneralMutation.isPending ? 0.7 : 1,
                boxShadow: '0 1px 2px rgba(91, 81, 216, 0.3)',
                transition: 'background-color 150ms ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#4A40C6')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#5B51D8')}
            >
              {saveGeneralMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save' : 'Lưu')}
            </button>
          </div>
        </div>
      )}

      {/* TAB: WORDING CUSTOMIZATIONS */}
      {currentTab === 'wording' && (
        <div style={{ maxWidth: '820px', width: '100%', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-default)',
              borderRadius: '12px',
              padding: '28px 32px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
            }}
          >
            <h2 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              {isEn ? 'Studio Terminology & Formatting' : 'Tùy Chỉnh Thuật Ngữ & Định Dạng Studio'}
            </h2>

            {/* Terminology Preset */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Studio Terminology Preset' : 'Bộ thuật ngữ Studio'}
              </label>
              <select
                value={terminologyPreset}
                onChange={(e) => setTerminologyPreset(e.target.value as TerminologyPreset)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '14px',
                  color: 'var(--text-primary)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <option value="fitness_studio">{isEn ? 'Fitness Studio (Classes / Trainers / Members)' : 'Fitness Studio (Lớp học / HLV / Hội viên)'}</option>
                <option value="yoga_center">{isEn ? 'Yoga & Wellness Center (Sessions / Teachers / Students)' : 'Yoga & Wellness Center (Ca tập / Giáo viên / Học viên)'}</option>
                <option value="dance_academy">{isEn ? 'Dance Academy (Dance Classes / Instructors / Dancers)' : 'Dance Academy (Lớp nhảy / Giảng viên / Vũ công)'}</option>
                <option value="tutoring">{isEn ? 'Tutoring Center (Lessons / Tutors / Students)' : 'Trung tâm đào tạo (Buổi học / Gia sư / Học viên)'}</option>
              </select>
              <div style={{ marginTop: '8px', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                {isEn ? (
                  <>Display labels: <strong>{currentTerminology.classLabel}</strong> ({currentTerminology.classPlural}), <strong>{currentTerminology.teacherLabel}</strong> ({currentTerminology.teacherPlural}), <strong>{currentTerminology.studentLabel}</strong> ({currentTerminology.studentPlural}).</>
                ) : (
                  <>Nhãn hiển thị: <strong>{currentTerminology.classLabel}</strong> ({currentTerminology.classPlural}), <strong>{currentTerminology.teacherLabel}</strong> ({currentTerminology.teacherPlural}), <strong>{currentTerminology.studentLabel}</strong> ({currentTerminology.studentPlural}).</>
                )}
              </div>
            </div>

            {/* Date Format */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Date Format' : 'Định dạng ngày'}
              </label>
              <select
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value)}
                style={{
                  width: '100%',
                  maxWidth: '360px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '14px',
                  color: 'var(--text-primary)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY ({isEn ? 'e.g. 12/08/2026' : 'ví dụ: 12/08/2026'})</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD ({isEn ? 'e.g. 2026-08-12' : 'ví dụ: 2026-08-12'})</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY ({isEn ? 'e.g. 08/12/2026' : 'ví dụ: 08/12/2026'})</option>
              </select>
            </div>
          </div>

          {/* Action Bar at bottom right */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '12px' }}>
            {wordingSaveSuccess && (
              <span style={{ color: 'var(--state-success-text)', fontSize: '13.5px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Check size={18} weight="bold" />
                <span>{isEn ? 'Saved successfully!' : 'Đã lưu thành công!'}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => saveWordingMutation.mutate()}
              disabled={saveWordingMutation.isPending}
              style={{
                backgroundColor: '#5B51D8',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '10px 24px',
                fontSize: '14px',
                fontWeight: 600,
                cursor: saveWordingMutation.isPending ? 'not-allowed' : 'pointer',
                opacity: saveWordingMutation.isPending ? 0.7 : 1,
                boxShadow: '0 1px 2px rgba(91, 81, 216, 0.3)',
                transition: 'background-color 150ms ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#4A40C6')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#5B51D8')}
            >
              {saveWordingMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save' : 'Lưu')}
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: STUDIO & LOCATIONS */}
      {currentTab === 'locations' && <LocationsSettingsSection />}

      {/* TAB 3: TEAM & ACCESS */}
      {currentTab === 'team' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Roles & Access — link to canonical /team/roles page */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 6px', color: 'var(--color-text-primary)' }}>
              {isEn ? 'Roles & Permissions' : 'Vai trò & Phân quyền'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
              {isEn
                ? 'Manage staff roles, permissions, and default assignments from the dedicated Roles page.'
                : 'Quản lý các vai trò nhân viên, phân quyền và gán role mặc định tại trang Roles chuyên dụng.'}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '12px' }}>
              {[
                {
                  href: '/team/roles',
                  icon: '🔐',
                  label: isEn ? 'Manage Roles' : 'Quản lý Vai trò',
                  desc: isEn ? 'View, create, and edit staff roles & permission sets.' : 'Xem, tạo mới và chỉnh sửa vai trò & phân quyền.',
                },
                {
                  href: '/team/staff-accounts',
                  icon: '👥',
                  label: isEn ? 'Staff Accounts' : 'Tài khoản Nhân viên',
                  desc: isEn ? 'Assign roles and manage active staff accounts.' : 'Gán vai trò và quản lý tài khoản nhân viên.',
                },
              ].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  style={{
                    backgroundColor: 'var(--color-surface-raised)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-card)',
                    padding: '18px',
                    textDecoration: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    transition: 'border-color 150ms, box-shadow 150ms',
                  }}
                  onMouseEnter={(e) => {
                    const el = e.currentTarget as HTMLAnchorElement
                    el.style.borderColor = 'var(--color-primary)'
                    el.style.boxShadow = '0 4px 12px rgba(79,70,229,0.12)'
                  }}
                  onMouseLeave={(e) => {
                    const el = e.currentTarget as HTMLAnchorElement
                    el.style.borderColor = 'var(--color-border)'
                    el.style.boxShadow = 'none'
                  }}
                >
                  <span style={{ fontSize: '24px' }}>{item.icon}</span>
                  <div>
                    <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '14px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                      {item.label}
                    </div>
                    <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginTop: '2px', lineHeight: 1.4 }}>
                      {item.desc}
                    </div>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-primary)', fontWeight: 600 }}>Open →</div>
                </Link>
              ))}
            </div>
          </div>

          {/* Invite member */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 6px', color: 'var(--color-text-primary)' }}>
              {isEn ? 'Invite Team Member' : 'Mời nhân viên tham gia (Invite Team Member)'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
              {isEn
                ? 'Send an account activation invitation email and direct join link to new staff or instructors.'
                : 'Gửi email kích hoạt tài khoản và link tham gia trực tiếp cho nhân viên hoặc giáo viên mới.'}
            </p>

            {inviteFeedback && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  marginBottom: '16px',
                  fontSize: '13px',
                  backgroundColor: inviteFeedback.startsWith('✓') ? 'var(--state-success-bg)' : 'var(--state-danger-bg)',
                  color: inviteFeedback.startsWith('✓') ? 'var(--state-success-text)' : 'var(--state-danger-text)',
                  border: `1px solid ${inviteFeedback.startsWith('✓') ? 'var(--state-success-border)' : 'var(--state-danger-border)'}`,
                }}
              >
                {inviteFeedback}
                {lastInviteLink && (
                  <div style={{ marginTop: '6px', fontSize: '12px', wordBreak: 'break-all' }}>
                    <span style={{ fontWeight: 600 }}>{isEn ? 'Invite link: ' : 'Link mời: '}</span>
                    <a href={lastInviteLink} target="_blank" rel="noreferrer" style={{ color: '#0d9488', textDecoration: 'underline' }}>
                      {lastInviteLink}
                    </a>
                  </div>
                )}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!inviteEmail.trim()) return
                inviteMemberMutation.mutate({ email: inviteEmail.trim(), role: inviteRole })
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '480px' }}
            >
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>{isEn ? 'Staff Email *' : 'Email nhân viên *'}</label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="colleague@studio.com"
                  style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: '6px', fontSize: '14px', fontFamily: 'var(--font-inter)' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>{isEn ? 'Role & Permissions' : 'Vai trò & Phân quyền'}</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: '6px', fontSize: '14px', fontFamily: 'var(--font-inter)' }}
                >
                  <option value="OWNER">{isEn ? 'Admin — Full root access & studio management' : 'Admin — Toàn quyền quản trị Studio'}</option>
                  <option value="ADMIN">{isEn ? 'Operator — Studio operations & team management' : 'Operator — Quản lý vận hành hàng ngày của Studio'}</option>
                  <option value="TEACHER">{isEn ? 'Instructor — Class schedules & student attendance' : 'Instructor — Huấn luyện viên giảng dạy & lịch lớp'}</option>
                  <option value="RECEPTIONIST">{isEn ? 'Front Desk — Check-in, POS & customer service' : 'Front Desk — Lễ tân, tiếp đón & bán hàng POS'}</option>
                </select>
              </div>
              <Button type="submit" variant="primary" disabled={inviteMemberMutation.isPending}>
                {inviteMemberMutation.isPending ? (isEn ? 'Sending invite...' : 'Đang gửi lời mời...') : (isEn ? 'Send Invitation' : 'Gửi lời mời tham gia')}
              </Button>
            </form>

            {/* Pending Invitations Table */}
            <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '1px solid var(--color-border)' }}>
              <h3 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-text-primary)', marginBottom: '12px' }}>
                {isEn ? 'Pending Invitations' : 'Danh sách lời mời đang chờ (Pending Invitations)'}
              </h3>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-secondary)', textAlign: 'left' }}>
                      <th style={{ padding: '8px 12px' }}>Email</th>
                      <th style={{ padding: '8px 12px' }}>{isEn ? 'Role' : 'Vai trò'}</th>
                      <th style={{ padding: '8px 12px' }}>{isEn ? 'Status' : 'Trạng thái'}</th>
                      <th style={{ padding: '8px 12px' }}>{isEn ? 'Sent Date' : 'Ngày gửi'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(invitationsData?.invitations || []).map((inv) => (
                      <tr key={inv.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <td style={{ padding: '8px 12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>{inv.email}</td>
                        <td style={{ padding: '8px 12px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--bg-surface-muted)', fontSize: '11px', fontWeight: 600 }}>
                            {inv.role}
                          </span>
                        </td>
                        <td style={{ padding: '8px 12px' }}>
                          <span style={{
                            padding: '2px 8px',
                            borderRadius: '4px',
                            fontSize: '11px',
                            fontWeight: 700,
                            backgroundColor: inv.status === 'ACCEPTED' ? 'var(--state-success-bg)' : 'var(--state-warning-bg)',
                            color: inv.status === 'ACCEPTED' ? 'var(--state-success-text)' : 'var(--state-warning-text)',
                          }}>
                            {inv.status}
                          </span>
                        </td>
                        <td style={{ padding: '8px 12px', color: 'var(--color-text-secondary)' }}>
                          {new Date(inv.createdAt).toLocaleDateString('vi-VN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: CUSTOMERS */}
      {currentTab === 'customers' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Customer Tags */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 6px', color: 'var(--color-text-primary)' }}>
              {isEn ? 'Customer Tags & Segmentation' : 'Nhãn Phân Loại & Phân Nhóm Khách Hàng'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '16px' }}>
              {isEn
                ? 'Organize members and leads with reusable labels for marketing filters and staff alerts.'
                : 'Phân loại hội viên và khách tiềm năng bằng các nhãn (tags) linh hoạt để lọc chiến dịch và gửi thông báo.'}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
              {(settingsTagsRes?.data || []).length === 0 ? (
                <span style={{ fontSize: '12.5px', color: 'var(--color-text-muted)' }}>
                  {isEn ? 'No tags created yet.' : 'Chưa có nhãn phân loại nào.'}
                </span>
              ) : (
                (settingsTagsRes?.data || []).map((tag) => (
                  <div
                    key={tag.id || tag.name}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      backgroundColor: 'var(--brand-surface, #EEF2FF)',
                      color: tag.color || '#4F46E5',
                      fontSize: '12.5px',
                      fontWeight: 600,
                    }}
                  >
                    <span>{tag.name}</span>
                    {typeof tag.count === 'number' && (
                      <span style={{ fontSize: '11px', opacity: 0.75 }}>({tag.count})</span>
                    )}
                  </div>
                ))
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px', maxWidth: '420px', alignItems: 'center' }}>
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newTagName.trim()) {
                    e.preventDefault()
                    createSettingsTagMutation.mutate(newTagName.trim())
                  }
                }}
                placeholder={isEn ? 'New tag name...' : 'Tên nhãn mới...'}
                style={{ flex: 1, padding: '7px 12px', border: '1px solid var(--color-border)', borderRadius: '6px', fontSize: '13px', fontFamily: 'var(--font-inter)' }}
              />
              <Button
                variant="secondary"
                disabled={!newTagName.trim() || createSettingsTagMutation.isPending}
                onClick={() => {
                  if (newTagName.trim()) {
                    createSettingsTagMutation.mutate(newTagName.trim())
                  }
                }}
                style={{ padding: '7px 14px', fontSize: '13px' }}
              >
                {createSettingsTagMutation.isPending
                  ? (isEn ? 'Adding...' : 'Đang thêm...')
                  : (isEn ? 'Add Tag' : 'Thêm nhãn')}
              </Button>
            </div>
          </div>

          {/* Custom Fields */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '6px' }}>
              <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                {isEn ? 'Custom Field Definitions' : 'Trường Thông Tin Tùy Chỉnh'}
              </h2>
              <Link href="/customers/fields">
                <Button variant="secondary" size="sm">
                  {isEn ? 'Manage Fields' : 'Quản lý trường'}
                </Button>
              </Link>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '16px' }}>
              {isEn
                ? 'Define custom data attributes collected during student onboarding and profile check-in.'
                : 'Định nghĩa các trường dữ liệu tùy chỉnh thu thập khi học viên đăng ký hoặc check-in.'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {(settingsFieldsRes?.data || []).length === 0 ? (
                <div style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                  {isEn ? 'No custom fields defined yet.' : 'Chưa có trường thông tin tùy chỉnh nào.'}
                </div>
              ) : (
                (settingsFieldsRes?.data || []).map((field) => (
                  <div
                    key={field.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 16px',
                      borderRadius: '8px',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--color-surface-raised)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-text-primary)' }}>{field.label}</div>
                      <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                        {isEn ? `Type: ${field.fieldType} · Key: ${field.key}` : `Loại: ${field.fieldType} · Mã: ${field.key}`}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: '12px',
                        backgroundColor: field.isRequired ? 'var(--state-danger-bg)' : 'var(--bg-surface-muted)',
                        color: field.isRequired ? 'var(--state-danger-text)' : 'var(--text-muted)',
                      }}
                    >
                      {field.isRequired ? (isEn ? 'Required' : 'Bắt buộc') : (isEn ? 'Optional' : 'Tùy chọn')}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: OFFERINGS */}
      {currentTab === 'offerings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Booking & Capacity Rules */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 6px', color: 'var(--color-text-primary)' }}>
              {isEn ? 'Booking Windows & Capacity Rules' : 'Quy Tắc Đặt Lịch & Danh Sách Chờ'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
              {isEn
                ? 'Standard parameters controlling member advance reservations, waitlist auto-promotion, and capacity buffers.'
                : 'Các thông số kiểm soát thời gian mở đặt lịch trước, cơ chế tự động đôn danh sách chờ và sức chứa tối đa.'}
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '18px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  {isEn ? 'Advance Booking Window (Days)' : 'Mở đặt lịch trước (Ngày)'}
                </label>
                <input
                  type="number"
                  value={advanceBookingDays}
                  onChange={(e) => setAdvanceBookingDays(Number(e.target.value) || 1)}
                  min={1}
                  max={60}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
                />
                <span style={{ fontSize: '11.5px', color: 'var(--color-text-muted)', marginTop: '3px', display: 'block' }}>
                  {isEn ? 'How far in advance members can reserve class spots.' : 'Số ngày tối đa hội viên có thể đặt chỗ trước.'}
                </span>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  {isEn ? 'Booking Cutoff Before Class (Minutes)' : 'Khóa đặt lịch trước giờ học (Phút)'}
                </label>
                <input
                  type="number"
                  value={bookingCutoffMinutes}
                  onChange={(e) => setBookingCutoffMinutes(Number(e.target.value) || 0)}
                  min={0}
                  max={120}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
                />
                <span style={{ fontSize: '11.5px', color: 'var(--color-text-muted)', marginTop: '3px', display: 'block' }}>
                  {isEn ? 'Minutes before class starts when online booking closes.' : 'Thời gian đóng cổng đặt lịch trực tuyến trước khi lớp bắt đầu.'}
                </span>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  {isEn ? 'Waitlist Capacity per Class' : 'Sức chứa danh sách chờ / lớp'}
                </label>
                <input
                  type="number"
                  value={waitlistCapacity}
                  onChange={(e) => setWaitlistCapacity(Number(e.target.value) || 0)}
                  min={0}
                  max={20}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
                />
                <span style={{ fontSize: '11.5px', color: 'var(--color-text-muted)', marginTop: '3px', display: 'block' }}>
                  {isEn ? 'Max waitlist queue length when all spots are booked.' : 'Số lượng người tối đa được xếp hàng đợi khi lớp đã đầy.'}
                </span>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  {isEn ? 'Waitlist Auto-Promotion' : 'Cơ chế đôn danh sách chờ'}
                </label>
                <select
                  value={waitlistAutoPromotion}
                  onChange={(e) => setWaitlistAutoPromotion(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
                >
                  <option value="AUTO">{isEn ? 'Automatic (First-in-line claimed)' : 'Tự động (Ưu tiên người đăng ký trước)'}</option>
                  <option value="NOTIFY_ALL">{isEn ? 'Notify All Waitlisted (First to accept)' : 'Báo tất cả (Ai xác nhận trước được giữ chỗ)'}</option>
                  <option value="MANUAL">{isEn ? 'Manual Staff Confirmation Only' : 'Nhân viên xác nhận thủ công'}</option>
                </select>
                <span style={{ fontSize: '11.5px', color: 'var(--color-text-muted)', marginTop: '3px', display: 'block' }}>
                  {isEn ? 'How open spots are filled when cancellations occur.' : 'Cách xử lý khi có người hủy lịch và xuất hiện chỗ trống.'}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '18px' }}>
              <Button
                variant="primary"
                disabled={saveOfferingsMutation.isPending}
                onClick={() => saveOfferingsMutation.mutate()}
              >
                {offeringsSaveSuccess
                  ? (isEn ? 'Saved ✓' : 'Đã lưu ✓')
                  : saveOfferingsMutation.isPending
                  ? (isEn ? 'Saving...' : 'Đang lưu...')
                  : (isEn ? 'Save Booking Rules' : 'Lưu quy tắc đặt lịch')}
              </Button>
            </div>
          </div>

          {/* Catalog Taxonomy */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 6px', color: 'var(--color-text-primary)' }}>
              {isEn ? 'Catalog Offerings Overview' : 'Tổng Quan Danh Mục Dịch Vụ'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '16px' }}>
              {isEn
                ? 'Active product taxonomy configured across your studio offering catalog.'
                : 'Các phân loại sản phẩm và gói tập đang hoạt động trên hệ thống studio.'}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              {[
                { title: isEn ? 'Class Sessions' : 'Lớp học & Ca tập', count: isEn ? 'Active Schedules' : 'Lịch đang chạy', icon: '🧘‍♀️', link: '/classes' },
                { title: isEn ? 'Memberships & Packs' : 'Gói Hội viên & Lượt tập', count: isEn ? 'Recurring & Credits' : 'Định kỳ & Số buổi', icon: '🎟️', link: '/memberships' },
                { title: isEn ? 'Appointments' : 'Lịch hẹn dịch vụ', count: isEn ? 'Personal Sessions' : 'Buổi tập riêng', icon: '👤', link: '/appointments' },
                { title: isEn ? 'Retail & POS' : 'Sản phẩm bán lẻ (POS)', count: isEn ? 'Products & Merch' : 'Đồ tập & Nước uống', icon: '🛍️', link: '/pos' },
              ].map((cat) => (
                <Link
                  key={cat.title}
                  href={cat.link}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    padding: '14px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-surface-raised)',
                    textDecoration: 'none',
                    color: 'inherit',
                  }}
                >
                  <span style={{ fontSize: '20px' }}>{cat.icon}</span>
                  <span style={{ fontFamily: 'var(--font-manrope)', fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)', marginTop: '4px' }}>
                    {cat.title}
                  </span>
                  <span style={{ fontSize: '12px', color: 'var(--color-primary)', fontWeight: 500 }}>
                    {isEn ? `Manage in ${cat.title} →` : `Quản lý ${cat.title} →`}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: PAYMENTS & BILLING */}
      {currentTab === 'payments' && (
        <div>
          <StripeMerchantSettingsSection
            isEn={isEn}
            highlighted={searchParams.get('provider') === 'stripe'}
          />

          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 8px', color: 'var(--color-text-primary)' }}>
              {isEn ? 'SePay / VietQR Bank Transfer' : 'SePay / VietQR — Chuyển khoản ngân hàng tự động'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
              {isEn
                ? 'Integrated automated SePay bank transfer & QR payment gateway.'
                : 'Tích hợp cổng thanh toán tự động SePay, quét mã VietQR và khớp lệnh chuyển khoản ngân hàng.'}
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                savePaymentMutation.mutate({
                  provider: 'SEPAY',
                  bankAccount,
                  bankCode,
                  ...(secretKey ? { webhookSecret: secretKey } : {}),
                })
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '480px' }}
            >
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, marginBottom: '6px' }}>{isEn ? 'Bank Code' : 'Mã Ngân Hàng (Bank Code)'}</label>
                <input
                  type="text"
                  value={bankCode}
                  onChange={(e) => setBankCode(e.target.value)}
                  placeholder={isEn ? 'e.g. MBBANK, VCB, TPB' : 'Ví dụ: MBBANK, VCB, TPB'}
                  style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, marginBottom: '6px' }}>{isEn ? 'Bank Account Number' : 'Số tài khoản nhận tiền'}</label>
                <input
                  type="text"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  placeholder={isEn ? 'Enter receiving bank account...' : 'Nhập số tài khoản ngân hàng nhận tiền...'}
                  style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, marginBottom: '6px' }}>
                  {isEn ? 'Webhook Secret Key' : 'Khóa bí mật Webhook Secret Key'} {activeSepayAccount?.hasSecret && <span style={{ color: 'var(--state-success-text)', fontSize: '12px' }}>({isEn ? 'Secret configured' : 'Đã cấu hình'})</span>}
                </label>
                <input
                  type="password"
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                  placeholder={isEn ? 'Enter new webhook secret key...' : 'Nhập mã bí mật webhook...'}
                  style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>

              <Button type="submit" variant="primary" disabled={savePaymentMutation.isPending}>
                {savePaymentMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Payment Configuration' : 'Lưu Cấu Hình Thanh Toán')}
              </Button>
            </form>
          </div>
        </div>
      )}

      {/* TAB: TAXES & TIPPING */}
      {currentTab === 'taxes' && (
        <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
          <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 8px', color: 'var(--color-text-primary)' }}>
            {isEn ? 'Tax & Tipping Preferences' : 'Cấu Hình Thuế & Tiền Tip'}
          </h2>
          <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
            {isEn
              ? 'Configure sales tax handling, tax on money credits, and gratuity/tipping at checkout.'
              : 'Thiết lập thuế suất VAT, áp dụng thuế khi dùng voucher/điểm tín dụng và cấu hình tiền tip.'}
          </p>
          {policiesLoading && <p>{isEn ? 'Loading saved tax settings…' : 'Đang tải cấu hình thuế đã lưu…'}</p>}
          {policiesError && <p role="alert">{isEn ? 'Could not load tax settings.' : 'Không thể tải cấu hình thuế.'}</p>}
          {!policiesLoading && !policiesError && !policiesData?.taxAndTipping && (
            <p>{isEn ? 'Tax and tipping have not been configured for this studio.' : 'Studio chưa lưu cấu hình thuế và tiền tip.'}</p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              savePoliciesMutation.mutate({
                taxAndTipping: {
                  salesTaxIncluded,
                  ...(defaultTaxRate !== '' ? { defaultTaxRatePercent: Number(defaultTaxRate) } : {}),
                  applyTaxToCredits,
                  tippingEnabled,
                },
              })
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '540px' }}
          >
            <div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={salesTaxIncluded}
                  onChange={(e) => setSalesTaxIncluded(e.target.checked)}
                  style={{ width: '16px', height: '16px' }}
                />
                <span>{isEn ? 'Sales tax is included in prices (Tax inclusive)' : 'Giá niêm yết đã bao gồm thuế (VAT inclusive)'}</span>
              </label>
              <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginLeft: '26px', marginTop: '2px' }}>
                {isEn ? 'When enabled, listed offering prices already contain VAT/sales tax.' : 'Khi bật, giá hiển thị trên bảng giá và trang đặt lịch đã gồm thuế GTGT.'}
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                {isEn ? 'Default Sales Tax Rate (%)' : 'Thuế suất mặc định (%)'}
              </label>
              <input
                type="number"
                min="0"
                max="100"
                required={salesTaxIncluded}
                value={defaultTaxRate}
                onChange={(e) => setDefaultTaxRate(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
              />
            </div>

            <div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={applyTaxToCredits}
                  onChange={(e) => setApplyTaxToCredits(e.target.checked)}
                  style={{ width: '16px', height: '16px' }}
                />
                <span>{isEn ? 'Apply tax to purchases with money credits / vouchers' : 'Áp dụng thuế khi thanh toán bằng ví điểm / voucher'}</span>
              </label>
            </div>

            <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '16px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={tippingEnabled}
                  onChange={(e) => setTippingEnabled(e.target.checked)}
                  style={{ width: '16px', height: '16px' }}
                />
                <span>{isEn ? 'Enable Tipping at POS & Online Checkout' : 'Bật tính năng Tiền Tip tại POS & Trang thanh toán'}</span>
              </label>
              <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginLeft: '26px', marginTop: '2px' }}>
                {isEn ? 'Allow students and customers to leave gratuity for instructors and front desk.' : 'Cho phép học viên để lại tiền tip thưởng cho giáo viên và nhân viên lễ tân.'}
              </div>
            </div>

            <Button type="submit" variant="primary" disabled={savePoliciesMutation.isPending || policiesLoading || policiesError}>
              {savePoliciesMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Tax & Tipping Settings' : 'Lưu Cài Đặt Thuế & Tip')}
            </Button>
          </form>
        </div>
      )}

      {/* TAB: FREEZE & CANCELLATION POLICIES */}
      {currentTab === 'policies' && (
        <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
          <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 8px', color: 'var(--color-text-primary)' }}>
            {isEn ? 'Membership Freeze & Class Cancellation Policies' : 'Chính Sách Bảo Lưu & Hủy Lịch'}
          </h2>
          <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
            {isEn
              ? 'Set standard rules for membership pause periods, late cancellation cutoffs, and penalty fees.'
              : 'Thiết lập thời gian bảo lưu tối đa, thời hạn hủy lịch muộn và phí phạt vắng mặt (No-Show).'}
          </p>
          {policiesLoading && <p>{isEn ? 'Loading saved policies…' : 'Đang tải chính sách đã lưu…'}</p>}
          {policiesError && <p role="alert">{isEn ? 'Could not load policies.' : 'Không thể tải chính sách.'}</p>}
          {!policiesLoading && !policiesError && !policiesData?.freezePolicy && !policiesData?.cancellationPolicy && (
            <p>{isEn ? 'No freeze or cancellation policy has been saved.' : 'Studio chưa lưu chính sách bảo lưu hoặc hủy lịch.'}</p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              savePoliciesMutation.mutate({
                freezePolicy: {
                  enabled: freezeEnabled,
                  ...(maxPauseMonths !== '' ? { maxPauseMonths: Number(maxPauseMonths) } : {}),
                  ...(allowedFreezesPerYear !== '' ? { allowedPerYear: Number(allowedFreezesPerYear) } : {}),
                },
                cancellationPolicy: {
                  ...(lateCancelCutoffHours !== '' ? { lateCancelCutoffHours: Number(lateCancelCutoffHours) } : {}),
                  ...(noShowFee !== '' ? { noShowFee: Number(noShowFee) } : {}),
                },
              })
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '22px', maxWidth: '580px' }}
          >
            {/* Freeze Policy Section */}
            <div style={{ padding: '16px', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface-raised)' }}>
              <div style={{ fontSize: '15px', fontWeight: 700, marginBottom: '10px' }}>
                {isEn ? 'Membership Freeze Policy' : 'Chính Sách Bảo Lưu / Đóng Băng Gói'}
              </div>
              
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', fontWeight: 600, cursor: 'pointer', marginBottom: '14px' }}>
                <input
                  type="checkbox"
                  checked={freezeEnabled}
                  onChange={(e) => setFreezeEnabled(e.target.checked)}
                  style={{ width: '16px', height: '16px' }}
                />
                <span>{isEn ? 'Allow members to pause/freeze active memberships' : 'Cho phép học viên tạm dừng / bảo lưu gói hội viên đang chạy'}</span>
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '4px' }}>
                    {isEn ? 'Max Pause Duration (Months)' : 'Thời gian bảo lưu tối đa (Tháng)'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="12"
                    required={freezeEnabled}
                    value={maxPauseMonths}
                    onChange={(e) => setMaxPauseMonths(e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '4px' }}>
                    {isEn ? 'Allowed Freezes per Year' : 'Số lần bảo lưu tối đa / năm'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    required={freezeEnabled}
                    value={allowedFreezesPerYear}
                    onChange={(e) => setAllowedFreezesPerYear(e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
                  />
                </div>
              </div>
            </div>

            {/* Cancellation Policy Section */}
            <div style={{ padding: '16px', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface-raised)' }}>
              <div style={{ fontSize: '15px', fontWeight: 700, marginBottom: '10px' }}>
                {isEn ? 'Cancellation & Late Cancel Rules' : 'Quy Tắc Hủy Lịch & Hủy Muộn'}
              </div>
              
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '4px' }}>
                    {isEn ? 'Late Cancel Cutoff Window (Hours)' : 'Thời hạn hủy muộn (Giờ trước buổi học)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="48"
                    value={lateCancelCutoffHours}
                    onChange={(e) => setLateCancelCutoffHours(e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '4px' }}>
                    {isEn ? `No-Show Penalty Fee (${currency})` : `Phí phạt vắng mặt No-Show (${currency})`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="10000"
                    value={noShowFee}
                    onChange={(e) => setNoShowFee(e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
                  />
                </div>
              </div>
            </div>

            <Button type="submit" variant="primary" disabled={savePoliciesMutation.isPending || policiesLoading || policiesError}>
              {savePoliciesMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Policies' : 'Lưu Chính Sách')}
            </Button>
          </form>
        </div>
      )}

      {/* TAB: DIGITAL WAIVERS & TERMS */}
      {currentTab === 'waivers' && (
        <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
          <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 8px', color: 'var(--color-text-primary)' }}>
            {isEn ? 'Digital Waivers, Health Declarations & Terms' : 'Điều Khoản Miễn Trừ & Khai Báo Sức Khỏe'}
          </h2>
          <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
            {isEn
              ? 'Require digital signatures from students and clients during online registration or booking.'
              : 'Yêu cầu học viên và khách hàng ký xác nhận điện tử khi đăng ký tài khoản hoặc đặt lịch lần đầu.'}
          </p>
          {policiesLoading && <p>{isEn ? 'Loading saved waiver settings…' : 'Đang tải điều khoản đã lưu…'}</p>}
          {policiesError && <p role="alert">{isEn ? 'Could not load waiver settings.' : 'Không thể tải điều khoản.'}</p>}
          {!policiesLoading && !policiesError && !policiesData?.waivers && (
            <p>{isEn ? 'No waiver text has been saved for this studio.' : 'Studio chưa lưu nội dung điều khoản miễn trừ.'}</p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              savePoliciesMutation.mutate({
                waivers: {
                  required: waiverRequired,
                  title: waiverTitle.trim(),
                  waiverText,
                },
              })
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '640px' }}
          >
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={waiverRequired}
                onChange={(e) => setWaiverRequired(e.target.checked)}
                style={{ width: '16px', height: '16px' }}
              />
              <span>{isEn ? 'Require signed waiver before attending first class/session' : 'Bắt buộc ký điều khoản trước khi tham gia buổi học đầu tiên'}</span>
            </label>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                {isEn ? 'Waiver Document Title' : 'Tiêu đề văn bản'}
              </label>
              <input
                type="text"
                required={waiverRequired}
                value={waiverTitle}
                onChange={(e) => setWaiverTitle(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '14px' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                {isEn ? 'Waiver & Liability Release Agreement Text' : 'Nội dung Điều khoản & Miễn trừ trách nhiệm'}
              </label>
              <textarea
                rows={6}
                required={waiverRequired}
                value={waiverText}
                onChange={(e) => setWaiverText(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13.5px', resize: 'vertical' }}
              />
            </div>

            <Button type="submit" variant="primary" disabled={savePoliciesMutation.isPending || policiesLoading || policiesError}>
              {savePoliciesMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Waiver Settings' : 'Lưu Cài Đặt Điều Khoản')}
            </Button>
          </form>
        </div>
      )}

      {/* TAB: WEBSITE EMBEDS & PLUGINS */}
      {currentTab === 'embeds' && (
        <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
          <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 8px', color: 'var(--color-text-primary)' }}>
            {isEn ? 'Website Embeds & Plugin Widgets' : 'Mã Nhúng Lịch & Widget Website'}
          </h2>
          <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
            {isEn
              ? 'Copy and paste these responsive embed codes onto WordPress, Squarespace, Wix, Webflow, or custom landing pages.'
              : 'Sao chép đoạn mã nhúng responsive để gắn lịch học hoặc mua gói trực tiếp lên WordPress, Webflow, Wix hoặc Landing Page.'}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Widget 1: Schedule Calendar */}
            <div style={{ padding: '18px', border: '1px solid var(--color-border)', borderRadius: '8px', backgroundColor: 'var(--color-surface-raised)' }}>
              <div style={{ fontSize: '15px', fontWeight: 700, marginBottom: '4px' }}>
                {isEn ? '📅 Interactive Class Schedule Embed' : '📅 Mã nhúng Lịch học Trực quan'}
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginBottom: '10px' }}>
                {isEn
                  ? 'Embeds live weekly class schedule with real-time spot capacity and booking buttons.'
                  : 'Nhúng lịch tập trực tiếp theo tuần với số lượng chỗ còn trống và nút đặt lịch tức thì.'}
              </div>
              <textarea
                readOnly
                rows={3}
                value={`<iframe src="${landingUrl || (typeof window !== 'undefined' ? window.location.origin : '')}" width="100%" height="800" frameborder="0" style="border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,0.08);"></iframe>`}
                style={{ width: '100%', padding: '10px', fontFamily: 'monospace', fontSize: '12px', borderRadius: '6px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}
              />
              <div style={{ marginTop: '8px' }}>
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      const base = landingUrl || window.location.origin
                      navigator.clipboard.writeText(`<iframe src="${base}" width="100%" height="800" frameborder="0" style="border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,0.08);"></iframe>`)
                      alert(isEn ? 'Copied schedule embed code to clipboard!' : 'Đã sao chép mã nhúng lịch học!')
                    }
                  }}
                >
                  <Copy size={14} style={{ marginRight: '6px' }} /> {isEn ? 'Copy Schedule Embed Code' : 'Sao chép mã nhúng lịch'}
                </Button>
              </div>
            </div>

            {/* Widget 2: Buy Memberships & Packs */}
            <div style={{ padding: '18px', border: '1px solid var(--color-border)', borderRadius: '8px', backgroundColor: 'var(--color-surface-raised)' }}>
              <div style={{ fontSize: '15px', fontWeight: 700, marginBottom: '4px' }}>
                {isEn ? '💳 Membership & Package Purchase Widget' : '💳 Widget Mua Gói Tập & Hội Viên'}
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginBottom: '10px' }}>
                {isEn
                  ? 'Embeds pricing cards with direct VietQR & online checkout flow.'
                  : 'Nhúng bảng giá gói tập với luồng thanh toán quét mã VietQR tự động.'}
              </div>
              <textarea
                readOnly
                rows={3}
                value={`<iframe src="${landingUrl || (typeof window !== 'undefined' ? window.location.origin : '')}?tab=memberships" width="100%" height="650" frameborder="0" style="border-radius:12px;"></iframe>`}
                style={{ width: '100%', padding: '10px', fontFamily: 'monospace', fontSize: '12px', borderRadius: '6px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)' }}
              />
              <div style={{ marginTop: '8px' }}>
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      const base = landingUrl || window.location.origin
                      navigator.clipboard.writeText(`<iframe src="${base}?tab=memberships" width="100%" height="650" frameborder="0" style="border-radius:12px;"></iframe>`)
                      alert(isEn ? 'Copied membership widget embed code to clipboard!' : 'Đã sao chép mã nhúng bảng giá!')
                    }
                  }}
                >
                  <Copy size={14} style={{ marginRight: '6px' }} /> {isEn ? 'Copy Package Embed Code' : 'Sao chép mã nhúng bảng giá'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: MESSAGING */}
      {currentTab === 'messaging' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Notification Channels */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '6px' }}>
              <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                {isEn ? 'Messaging & Notification Channels' : 'Kênh Gửi Tin & Thông Báo'}
              </h2>
              <Link href="/settings/messaging">
                <Button variant="secondary" size="sm">
                  {isEn ? 'Configure Gateways' : 'Cấu hình cổng gửi tin'}
                </Button>
              </Link>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
              {isEn
                ? 'Configure outbound delivery gateways for automated reminders, booking receipts, and broadcast campaigns.'
                : 'Cấu hình các kênh gửi thông báo tự động như xác nhận đặt lịch, hóa đơn và chiến dịch chăm sóc khách hàng.'}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {[
                { name: isEn ? 'Transactional Email (Resend)' : 'Email giao dịch (Resend)', desc: isEn ? 'High-deliverability booking confirmations, invoices, and password resets.' : 'Gửi email xác nhận đặt chỗ, hóa đơn thanh toán và đặt lại mật khẩu.', enabled: true },
                { name: isEn ? 'Zalo ZNS (Vietnam Official)' : 'Zalo ZNS (Doanh nghiệp chính thức)', desc: isEn ? 'Branded template notifications sent directly to member Zalo accounts.' : 'Thông báo mẫu có tên thương hiệu gửi trực tiếp đến Zalo của học viên.', enabled: Boolean(settingsMessagingConfig?.zalo?.enabled) },
                { name: isEn ? 'In-App & Push Notifications' : 'Thông báo ứng dụng & Push', desc: isEn ? 'Real-time mobile app and PWA push notifications for schedule changes.' : 'Thông báo đẩy tức thì trên ứng dụng di động và PWA khi có đổi lịch.', enabled: true },
                { name: isEn ? 'SMS Gateway (Twilio / Telnyx / Android GW)' : 'SMS Brandname / Twilio / Telnyx', desc: isEn ? 'Fallback SMS channel for critical security and payment OTP alerts.' : 'Kênh SMS dự phòng cho mã OTP bảo mật và thông báo khẩn cấp.', enabled: Boolean(settingsMessagingConfig?.twilio?.enabled || settingsMessagingConfig?.telnyx?.enabled || settingsMessagingConfig?.androidGw?.enabled) },
              ].map((ch, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '14px 18px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-surface-raised)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>{ch.name}</div>
                    <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>{ch.desc}</div>
                  </div>
                  <span
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 600,
                      padding: '3px 9px',
                      borderRadius: '12px',
                      backgroundColor: ch.enabled ? 'var(--state-success-bg)' : 'var(--bg-surface-muted)',
                      color: ch.enabled ? 'var(--state-success-text)' : 'var(--text-muted)',
                    }}
                  >
                    {ch.enabled ? (isEn ? 'Enabled' : 'Đang bật') : (isEn ? 'Not Configured' : 'Chưa bật')}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Trigger rules */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 6px', color: 'var(--color-text-primary)' }}>
              {isEn ? 'Automated Notification Triggers' : 'Kịch Bản Kích Hoạt Tự Động'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '16px' }}>
              {isEn ? 'Select which automatic messages STUVIN dispatches to your members.' : 'Chọn các loại thông báo tự động hệ thống sẽ gửi đến học viên.'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {[
                isEn ? 'Class reminder 2 hours before start time' : 'Nhắc nhở buổi học 2 tiếng trước giờ bắt đầu',
                isEn ? 'Immediate booking confirmation with QR check-in code' : 'Xác nhận đặt chỗ kèm mã QR check-in tức thì',
                isEn ? 'Waitlist spot available alert (with 15-minute claim window)' : 'Báo có chỗ trống từ danh sách chờ (giữ chỗ 15 phút)',
                isEn ? 'Low membership credit / expiry alert (7 days before)' : 'Cảnh báo sắp hết hạn hoặc hết buổi gói tập (7 ngày trước)',
                isEn ? 'VietQR payment received and invoice receipt' : 'Thông báo đã nhận tiền chuyển khoản và biên lai thu tiền',
              ].map((rule, idx) => (
                <label key={idx} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={notificationTriggers[idx] ?? true}
                    onChange={(e) => {
                      const checked = e.target.checked
                      setNotificationTriggers((prev) => prev.map((v, i) => (i === idx ? checked : v)))
                    }}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                  />
                  <span>{rule}</span>
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '18px' }}>
              <Button
                variant="primary"
                disabled={saveMessagingTriggersMutation.isPending}
                onClick={() => saveMessagingTriggersMutation.mutate()}
              >
                {messagingSaveSuccess
                  ? (isEn ? 'Saved ✓' : 'Đã lưu ✓')
                  : saveMessagingTriggersMutation.isPending
                  ? (isEn ? 'Saving...' : 'Đang lưu...')
                  : (isEn ? 'Save Trigger Preferences' : 'Lưu cấu hình thông báo')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: DEVELOPER & DATA */}
      {currentTab === 'developer' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* API Keys & Webhooks */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 6px', color: 'var(--color-text-primary)' }}>
              {isEn ? 'Developer API Keys & Webhooks' : 'API Khóa & Webhook Lập Trình'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '20px' }}>
              {isEn
                ? 'REST API credentials and incoming webhook endpoints for custom studio integrations.'
                : 'Thông tin kết nối REST API và đường dẫn webhook phục vụ tích hợp kỹ thuật tùy chỉnh.'}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '4px' }}>
                  {isEn ? 'Public Webhook Endpoint (SePay / VietQR)' : 'Đường dẫn Webhook công khai (SePay / VietQR)'}
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    readOnly
                    value={`${typeof window !== 'undefined' ? window.location.origin : ''}/api/webhooks/sepay`}
                    style={{ flex: 1, padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'monospace', backgroundColor: 'var(--color-surface-raised)' }}
                  />
                  <Button
                    variant="secondary"
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        navigator.clipboard.writeText(`${window.location.origin}/api/webhooks/sepay`)
                        alert(isEn ? 'Copied webhook URL!' : 'Đã sao chép URL webhook!')
                      }
                    }}
                  >
                    {isEn ? 'Copy' : 'Sao chép'}
                  </Button>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, marginBottom: '4px' }}>
                  {isEn ? 'Studio Tenant ID' : 'Mã định danh Studio Tenant ID'}
                </label>
                <input
                  readOnly
                  value={orgData?.id || ''}
                  style={{ width: '100%', maxWidth: '420px', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'monospace', backgroundColor: 'var(--color-surface-raised)' }}
                />
              </div>
            </div>
          </div>

          {/* Data Export */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, margin: '0 0 6px', color: 'var(--color-text-primary)' }}>
              {isEn ? 'Data Export & Backup (CSV / Excel)' : 'Xuất Dữ Liệu & Sao Lưu (CSV / Excel)'}
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '16px' }}>
              {isEn
                ? 'Download complete raw datasets for accounting reconciliation, audit, and customer backup.'
                : 'Tải toàn bộ tập dữ liệu thô phục vụ đối soát kế toán, kiểm toán và sao lưu danh bạ khách hàng.'}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              <Link href="/settings/data-export?type=customers">
                <Button variant="secondary">
                  📥 {isEn ? 'Export Customers (CSV)' : 'Xuất danh sách Khách hàng (CSV)'}
                </Button>
              </Link>
              <Link href="/settings/data-export?type=finance">
                <Button variant="secondary">
                  📊 {isEn ? 'Export Ledger & Invoices (CSV)' : 'Xuất Sổ quỹ & Hóa đơn (CSV)'}
                </Button>
              </Link>
              <Link href="/settings/data-export?type=attendance">
                <Button variant="secondary">
                  📋 {isEn ? 'Export Attendance Records (CSV)' : 'Xuất Lịch sử Điểm danh (CSV)'}
                </Button>
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* TAB: AI SUPPORT AGENT */}
      {currentTab === 'ai-agent' && (
        <div style={{ maxWidth: '1080px', width: '100%' }}>
          <AiAgentSettingsSection />
        </div>
      )}
    </div>
  )
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div>Loading Settings...</div>}>
      <SettingsPageContent />
    </Suspense>
  )
}
