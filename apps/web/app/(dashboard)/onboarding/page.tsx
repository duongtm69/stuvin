'use client'

import React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  CheckCircle,
  Check,
  Sparkle,
  Gear,
  Users,
  CalendarCheck,
  Package,
  CreditCard,
  House,
  MapPin,
  ChalkboardTeacher,
  RocketLaunch,
  Palette,
  ArrowSquareOut,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'

export interface OnboardingStep {
  id: string
  key: string
  number: number
  title: string
  titleEn: string
  description: string
  descriptionEn: string
  category: string
  categoryEn: string
  link: string
  icon: React.ElementType
}

const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: 'step-1',
    key: 'step-1',
    number: 1,
    title: 'Hồ sơ Studio & Múi giờ',
    titleEn: 'Studio Profile & Timezone',
    description: 'Cấu hình tên thương hiệu studio, hotline, múi giờ hoạt động và đơn vị tiền tệ.',
    descriptionEn: 'Configure studio brand name, hotline, operating timezone, and currency.',
    category: 'Cấu hình cơ bản',
    categoryEn: 'Basic Setup',
    link: '/settings?tab=general',
    icon: Gear,
  },
  {
    id: 'step-2',
    key: 'step-2',
    number: 2,
    title: 'Nhận diện thương hiệu & Logo',
    titleEn: 'Branding & Logo',
    description: 'Tải lên logo phòng tập và chọn mã màu chủ đạo của studio trên toàn hệ thống.',
    descriptionEn: 'Upload studio logo and select the primary brand theme color across the system.',
    category: 'Thương hiệu',
    categoryEn: 'Branding',
    link: '/settings?tab=branding',
    icon: Palette,
  },
  {
    id: 'step-3',
    key: 'step-3',
    number: 3,
    title: 'Chi nhánh & Địa điểm',
    titleEn: 'Locations & Branches',
    description: 'Thiết lập địa chỉ cơ sở tập luyện chính và giờ mở cửa hoạt động.',
    descriptionEn: 'Set up your primary physical facility address and operating hours.',
    category: 'Cơ sở vật chất',
    categoryEn: 'Facilities',
    link: '/settings?tab=locations',
    icon: MapPin,
  },
  {
    id: 'step-4',
    key: 'step-4',
    number: 4,
    title: 'Phòng tập & Thiết bị chuyên dụng',
    titleEn: 'Rooms & Dedicated Equipment',
    description: 'Tạo danh sách phòng tập (Phòng Reformer, Phòng Thảm, PT Floor) và sức chứa tối đa.',
    descriptionEn: 'Create rooms (Reformer Studio, Mat Studio, PT Floor) and maximum capacity.',
    category: 'Cơ sở vật chất',
    categoryEn: 'Facilities',
    link: '/settings?tab=locations',
    icon: House,
  },
  {
    id: 'step-5',
    key: 'step-5',
    number: 5,
    title: 'Đội ngũ Huấn luyện viên & Nhân sự',
    titleEn: 'Instructors & Staff Team',
    description: 'Thêm hồ sơ giáo viên, HLV cá nhân hoặc nhân viên lễ tân vào studio.',
    descriptionEn: 'Add instructor profiles, personal trainers, or front desk staff.',
    category: 'Đội ngũ',
    categoryEn: 'Team',
    link: '/team',
    icon: Users,
  },
  {
    id: 'step-6',
    key: 'step-6',
    number: 6,
    title: 'Danh mục lớp học',
    titleEn: 'Classes & Courses',
    description: 'Tạo danh mục lớp học (Pilates Reformer, Mat Yoga, Functional PT...).',
    descriptionEn: 'Create classes and courses (Pilates Reformer, Mat Yoga, Functional PT...).',
    category: 'Lớp học',
    categoryEn: 'Classes',
    link: '/classes',
    icon: ChalkboardTeacher,
  },
  {
    id: 'step-7',
    key: 'step-7',
    number: 7,
    title: 'Lịch học định kỳ',
    titleEn: 'Weekly Schedule & Timetable',
    description: 'Lên lịch học cố định theo tuần, phân công giáo viên đứng lớp và mở cổng đặt chỗ.',
    descriptionEn: 'Schedule recurring weekly classes, assign instructors, and open booking slots.',
    category: 'Lịch học',
    categoryEn: 'Schedule',
    link: '/schedule',
    icon: CalendarCheck,
  },
  {
    id: 'step-8',
    key: 'step-8',
    number: 8,
    title: 'Gói tập & Thẻ hội viên',
    titleEn: 'Offerings & Membership Plans',
    description: 'Tạo gói tập không giới hạn, thẻ 10 buổi hoặc vé buổi lẻ với bảng giá tương ứng.',
    descriptionEn: 'Create unlimited memberships, class packs, or single drop-in passes with pricing.',
    category: 'Gói tập & Bảng giá',
    categoryEn: 'Offerings & Pricing',
    link: '/offerings',
    icon: Package,
  },
  {
    id: 'step-9',
    key: 'step-9',
    number: 9,
    title: 'Tài khoản thanh toán & VietQR',
    titleEn: 'Payment Accounts & VietQR',
    description: 'Kết nối tài khoản ngân hàng và mã VietQR để nhận tiền học viên và tự động gạch nợ.',
    descriptionEn: 'Connect bank accounts and VietQR for instant student payments and reconciliation.',
    category: 'Thanh toán',
    categoryEn: 'Payments',
    link: '/settings?tab=payments',
    icon: CreditCard,
  },
  {
    id: 'step-10',
    key: 'step-10',
    number: 10,
    title: 'Khai trương & Mở Studio',
    titleEn: 'Grand Opening & Launch (Go Live)',
    description: 'Kiểm tra tổng thể hệ thống, nhận liên kết Cổng hội viên và sẵn sàng đón khách.',
    descriptionEn: 'Verify full system readiness, get your Member Portal booking link, and go live.',
    category: 'Khai trương',
    categoryEn: 'Launch',
    link: '/dashboard',
    icon: RocketLaunch,
  },
]

export default function OnboardingPage() {
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  // Query live onboarding completion from DB
  const { data } = useQuery({
    queryKey: ['organization-onboarding'],
    queryFn: async () => {
      const res = await fetch('/api/organization/onboarding')
      if (!res.ok) {
        return {
          completedStepIds: [],
          autoDetected: {},
          manualCompleted: [],
          totalSteps: 10,
        }
      }
      return res.json()
    },
  })

  const completedStepIds: string[] = data?.completedStepIds || []
  const completedCount = ONBOARDING_STEPS.filter((s) => completedStepIds.includes(s.id)).length
  const progressPercent = Math.round((completedCount / ONBOARDING_STEPS.length) * 100)

  // Toggle Step Completion Mutation with optimistic updates
  const toggleStepMutation = useMutation({
    mutationFn: async ({ stepId, markDone }: { stepId: string; markDone: boolean }) => {
      const nextCompleted = markDone
        ? Array.from(new Set([...completedStepIds, stepId]))
        : completedStepIds.filter((id) => id !== stepId)

      const res = await fetch('/api/organization/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completedStepIds: nextCompleted }),
      })
      if (!res.ok) throw new Error(isEn ? 'Failed to update progress' : 'Không thể cập nhật tiến trình')
      return res.json()
    },
    onMutate: async ({ stepId, markDone }) => {
      await queryClient.cancelQueries({ queryKey: ['organization-onboarding'] })
      const previousData = queryClient.getQueryData(['organization-onboarding'])
      const nextCompleted = markDone
        ? Array.from(new Set([...completedStepIds, stepId]))
        : completedStepIds.filter((id) => id !== stepId)

      queryClient.setQueryData(['organization-onboarding'], (old: Record<string, unknown> | undefined) => ({
        ...(old || {}),
        completedStepIds: nextCompleted,
      }))
      return { previousData }
    },
    onError: (_err, _vars, context) => {
      if (context?.previousData) {
        queryClient.setQueryData(['organization-onboarding'], context.previousData)
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['organization-onboarding'] })
    },
  })

  return (
    <div className="space-y-6 font-inter max-w-5xl mx-auto">
      <PageHeader
        title={isEn ? 'Studio Setup Wizard' : 'Thiết lập vận hành Studio'}
        subtitle={
          isEn
            ? 'Complete 10 setup steps to start welcoming customers and selling your first membership packs'
            : 'Hoàn thành 10 bước chuẩn hóa dữ liệu để sẵn sàng đón khách hàng và bán gói tập đầu tiên'
        }
      />

      {/* Progress Card */}
      <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkle size={20} weight="fill" className="text-[var(--brand-primary)]" />
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isEn
                  ? `Readiness Progress: ${completedCount} / ${ONBOARDING_STEPS.length} steps completed`
                  : `Tiến độ sẵn sàng: ${completedCount} / ${ONBOARDING_STEPS.length} bước hoàn tất`}
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {progressPercent === 100
                ? isEn
                  ? '🎉 Congratulations! Your studio is 100% configured and ready to welcome customers.'
                  : '🎉 Chúc mừng! Studio của bạn đã hoàn tất 100% cấu hình và sẵn sàng đón khách.'
                : isEn
                ? 'Follow the steps in order below or navigate directly to the respective settings pages.'
                : 'Thực hiện từng bước theo thứ tự dưới đây hoặc chuyển thẳng đến trang cài đặt tương ứng.'}
            </p>
          </div>

          <span className="text-2xl font-extrabold text-[var(--brand-primary)] font-manrope">
            {progressPercent}%
          </span>
        </div>

        {/* Progress Bar */}
        <div className="w-full h-3 bg-[var(--bg-surface-muted)] rounded-full overflow-hidden border border-[var(--border-default)]">
          <div
            className="h-full bg-gradient-to-r from-[var(--brand-primary)] to-emerald-500 transition-all duration-500 rounded-full"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* 10 Steps Grid / List */}
      <div className="space-y-3">
        {ONBOARDING_STEPS.map((step) => {
          const isDone = completedStepIds.includes(step.id)
          const Icon = step.icon
          const title = isEn ? step.titleEn : step.title
          const description = isEn ? step.descriptionEn : step.description
          const category = isEn ? step.categoryEn : step.category

          return (
            <div
              key={step.id}
              className={`p-4 sm:p-5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                isDone
                  ? 'bg-[var(--bg-surface)] border-emerald-500/30'
                  : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--brand-primary)]/40 hover:shadow-xs'
              }`}
            >
              <div className="flex items-start gap-4">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center text-lg shrink-0 shadow-xs ${
                    isDone
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--brand-primary)]'
                  }`}
                >
                  <Icon size={22} weight={isDone ? 'fill' : 'bold'} />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                      {isEn ? `Step ${step.number} · ${category}` : `Bước ${step.number} · ${category}`}
                    </span>
                    {isDone && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                        <CheckCircle size={12} weight="fill" />
                        <span>{isEn ? 'Completed' : 'Đã hoàn thành'}</span>
                      </span>
                    )}
                  </div>

                  <h4 className="font-bold text-sm sm:text-base text-[var(--text-primary)] font-manrope">
                    {title}
                  </h4>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-2xl">
                    {description}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                <Link
                  href={step.link}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-surface-muted)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 no-underline transition-colors"
                >
                  <span>{isEn ? 'Open page' : 'Mở trang'}</span>
                  <ArrowSquareOut size={13} />
                </Link>

                {/* Checkbox Tick Box */}
                <button
                  type="button"
                  onClick={() => toggleStepMutation.mutate({ stepId: step.id, markDone: !isDone })}
                  aria-label={isDone ? (isEn ? 'Mark as incomplete' : 'Bỏ đánh dấu hoàn thành') : (isEn ? 'Mark as complete' : 'Đánh dấu hoàn thành')}
                  title={isDone ? (isEn ? 'Mark as incomplete' : 'Bỏ đánh dấu hoàn thành') : (isEn ? 'Mark as complete' : 'Đánh dấu hoàn thành')}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-all ${
                    isDone
                      ? 'bg-[var(--brand-primary,#4F46E5)] text-white shadow-xs'
                      : 'border-2 border-[var(--border-default,#CBD5E1)] bg-[var(--bg-surface,#FFFFFF)] text-transparent hover:border-[var(--brand-primary,#4F46E5)] hover:text-[var(--brand-primary,#4F46E5)]/30'
                  }`}
                >
                  <Check size={16} weight="bold" />
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

