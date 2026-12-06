'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  CheckCircle,
  Circle,
  CaretDown,
  CaretUp,
  Sparkle,
  ArrowRight,
  X,
} from '@phosphor-icons/react'

export interface OnboardingTask {
  id: string
  title: string
  category: string
  link: string
  done: boolean
}

const ONBOARDING_STEPS_DEF: Array<{
  id: string
  titleEn: string
  titleVi: string
  categoryEn: string
  categoryVi: string
  link: string
}> = [
  // 1. Studio Basics
  { id: '1', titleEn: 'Set up studio name & contact information', titleVi: 'Thiết lập tên studio & thông tin liên hệ', categoryEn: 'Studio Basics', categoryVi: 'Cơ bản về Studio', link: '/settings?tab=account' },
  { id: '2', titleEn: 'Configure operating timezone, currency & date format', titleVi: 'Cấu hình múi giờ, tiền tệ & định dạng ngày', categoryEn: 'Studio Basics', categoryVi: 'Cơ bản về Studio', link: '/settings?tab=account' },
  { id: '3', titleEn: 'Choose studio terminology preset (Fitness, Yoga, Dance)', titleVi: 'Chọn bộ thuật ngữ phù hợp (Fitness, Yoga, Dance)', categoryEn: 'Studio Basics', categoryVi: 'Cơ bản về Studio', link: '/settings?tab=account' },
  { id: '4', titleEn: 'Upload studio logo & branding colors', titleVi: 'Tải lên logo & màu sắc nhận diện thương hiệu', categoryEn: 'Studio Basics', categoryVi: 'Cơ bản về Studio', link: '/settings?tab=account' },

  // 2. Locations & Facilities
  { id: '5', titleEn: 'Create primary studio branch location', titleVi: 'Tạo địa điểm chi nhánh studio chính', categoryEn: 'Locations & Facilities', categoryVi: 'Địa điểm & Cơ sở vật chất', link: '/settings?tab=locations' },
  { id: '6', titleEn: 'Add studio rooms and capacity limits', titleVi: 'Thêm phòng tập và giới hạn sức chứa', categoryEn: 'Locations & Facilities', categoryVi: 'Địa điểm & Cơ sở vật chất', link: '/settings?tab=locations' },
  { id: '7', titleEn: 'Design visual spot scheduling layout (Mats / Bikes / Reformers)', titleVi: 'Thiết kế sơ đồ vị trí (Thảm / Xe đạp / Máy Reformer)', categoryEn: 'Locations & Facilities', categoryVi: 'Địa điểm & Cơ sở vật chất', link: '/settings?tab=locations' },

  // 3. Team & Teachers
  { id: '8', titleEn: 'Invite first instructor or front desk staff', titleVi: 'Mời giáo viên hoặc nhân viên lễ tân đầu tiên', categoryEn: 'Team & Staff', categoryVi: 'Đội ngũ & Nhân sự', link: '/team' },
  { id: '9', titleEn: 'Set up instructor pay rates (Hourly / Per Head / Flat)', titleVi: 'Thiết lập mức thù lao giáo viên (Theo giờ / Học viên / Cố định)', categoryEn: 'Team & Staff', categoryVi: 'Đội ngũ & Nhân sự', link: '/payroll' },
  { id: '10', titleEn: 'Assign staff permissions and access roles', titleVi: 'Phân quyền và vai trò truy cập cho nhân viên', categoryEn: 'Team & Staff', categoryVi: 'Đội ngũ & Nhân sự', link: '/settings?tab=team' },

  // 4. Offerings & Pricing
  { id: '11', titleEn: 'Create first class & recurring schedule', titleVi: 'Tạo lớp học đầu tiên & lịch định kỳ', categoryEn: 'Classes & Services', categoryVi: 'Lớp học & Dịch vụ', link: '/classes' },
  { id: '12', titleEn: 'Create recurring membership subscription', titleVi: 'Tạo gói hội viên định kỳ', categoryEn: 'Classes & Services', categoryVi: 'Lớp học & Dịch vụ', link: '/memberships' },
  { id: '13', titleEn: 'Create class pack (Credit pack with credit ledger)', titleVi: 'Tạo gói buổi tập (Thẻ trừ lượt)', categoryEn: 'Classes & Services', categoryVi: 'Lớp học & Dịch vụ', link: '/memberships' },
  { id: '14', titleEn: 'Set up 1-on-1 private appointment service', titleVi: 'Thiết lập dịch vụ lịch hẹn kèm 1-1', categoryEn: 'Classes & Services', categoryVi: 'Lớp học & Dịch vụ', link: '/appointments' },
  { id: '15', titleEn: 'Create first retail product with inventory tracking', titleVi: 'Tạo sản phẩm bán lẻ đầu tiên kèm tồn kho', categoryEn: 'Classes & Services', categoryVi: 'Lớp học & Dịch vụ', link: '/pos' },

  // 5. Payments & Financials
  { id: '16', titleEn: 'Connect VietQR / SePay instant bank reconciliation', titleVi: 'Kết nối VietQR / SePay đối soát chuyển khoản tự động', categoryEn: 'Payments & Taxes', categoryVi: 'Thanh toán & Thuế', link: '/settings?tab=payments' },
  { id: '17', titleEn: 'Configure sales tax settings (Inclusive vs Exclusive)', titleVi: 'Cấu hình thuế bán hàng (Đã gồm thuế / Chưa gồm thuế)', categoryEn: 'Payments & Taxes', categoryVi: 'Thanh toán & Thuế', link: '/settings?tab=taxes' },
  { id: '18', titleEn: 'Enable tipping options for checkout & POS', titleVi: 'Bật tùy chọn tiền tip khi thanh toán & POS', categoryEn: 'Payments & Taxes', categoryVi: 'Thanh toán & Thuế', link: '/settings?tab=taxes' },

  // 6. Policies & Compliance
  { id: '19', titleEn: 'Configure membership freeze policy rules', titleVi: 'Cấu hình chính sách bảo lưu gói hội viên', categoryEn: 'Policies & Legal', categoryVi: 'Chính sách & Pháp lý', link: '/settings?tab=policies' },
  { id: '20', titleEn: 'Set cancellation cutoff window and late fees', titleVi: 'Thiết lập thời hạn hủy lớp và phí hủy muộn', categoryEn: 'Policies & Legal', categoryVi: 'Chính sách & Pháp lý', link: '/settings?tab=policies' },
  { id: '21', titleEn: 'Configure digital liability waiver & health declaration', titleVi: 'Cấu hình cam kết miễn trừ & khai báo sức khỏe điện tử', categoryEn: 'Policies & Legal', categoryVi: 'Chính sách & Pháp lý', link: '/settings?tab=waivers' },

  // 7. Growth & Website Embeds
  { id: '22', titleEn: 'Generate embeddable booking widget for WordPress / Wix', titleVi: 'Tạo mã nhúng đặt lịch cho Website / WordPress / Wix', categoryEn: 'Growth & Embeds', categoryVi: 'Tăng trưởng & Nhúng web', link: '/settings?tab=embeds' },
  { id: '23', titleEn: 'Test live student self-service booking portal', titleVi: 'Kiểm thử cổng đặt lịch tự phục vụ cho học viên', categoryEn: 'Growth & Embeds', categoryVi: 'Tăng trưởng & Nhúng web', link: '/portal' },
]

export function OnboardingChecklist() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [collapsed, setCollapsed] = useState(false)
  const [completedIds, setCompletedIds] = useState<string[]>(['1', '2', '3', '5', '8', '11', '16'])
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    try {
      const saved = localStorage.getItem('stuvin_onboarding_completed')
      if (saved) {
        setCompletedIds(JSON.parse(saved))
      }
      const isDismissed = localStorage.getItem('stuvin_onboarding_dismissed')
      if (isDismissed === 'true') {
        setDismissed(true)
      }
    } catch {
      // ignore
    }
  }, [])

  const toggleTask = (id: string) => {
    const updated = completedIds.includes(id)
      ? completedIds.filter((x) => x !== id)
      : [...completedIds, id]
    setCompletedIds(updated)
    try {
      localStorage.setItem('stuvin_onboarding_completed', JSON.stringify(updated))
    } catch {
      // ignore
    }
  }

  const handleDismiss = () => {
    setDismissed(true)
    try {
      localStorage.setItem('stuvin_onboarding_dismissed', 'true')
    } catch {
      // ignore
    }
  }

  if (dismissed) return null

  const totalSteps = ONBOARDING_STEPS_DEF.length
  const completedCount = completedIds.length
  const progressPercent = Math.round((completedCount / totalSteps) * 100)

  return (
    <div
      style={{
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-card, 12px)',
        boxShadow: 'var(--shadow-card)',
        overflow: 'hidden',
        marginBottom: '20px',
      }}
    >
      {/* Header Banner */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16px 20px',
          backgroundColor: 'var(--color-surface-raised)',
          borderBottom: collapsed ? 'none' : '1px solid var(--color-border)',
          cursor: 'pointer',
        }}
        onClick={() => setCollapsed(!collapsed)}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              backgroundColor: 'var(--color-primary-light)',
              color: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Sparkle size={20} weight="fill" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '15px',
                  fontWeight: 700,
                  color: 'var(--color-text-primary)',
                  margin: 0,
                }}
              >
                {isVi ? 'Danh sách thiết lập Studio' : 'Studio Onboarding Checklist'}
              </h2>
              <span
                style={{
                  fontSize: '11.5px',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '12px',
                  backgroundColor: progressPercent === 100 ? '#DCFCE7' : 'var(--color-primary-light)',
                  color: progressPercent === 100 ? '#15803D' : 'var(--color-primary)',
                }}
              >
                {completedCount} / {totalSteps} {isVi ? 'hoàn thành' : 'completed'} ({progressPercent}%)
              </span>
            </div>
            <p style={{ fontFamily: 'var(--font-inter)', fontSize: '12.5px', color: 'var(--color-text-muted)', margin: '2px 0 0' }}>
              {isVi
                ? 'Làm theo hướng dẫn chuẩn STUVIN để thiết lập đặt lịch và vận hành tự động cho studio'
                : 'Follow STUVIN OS best practices to set up your studio for automated booking and operations'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={(e) => {
              e.stopPropagation()
              handleDismiss()
            }}
            title={isVi ? 'Ẩn hướng dẫn' : 'Dismiss guide'}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--color-text-muted)',
              padding: '6px',
              borderRadius: '6px',
            }}
          >
            <X size={16} />
          </button>
          <button
            type="button"
            aria-label={collapsed ? (isVi ? 'Mở rộng danh sách' : 'Expand checklist') : (isVi ? 'Thu gọn danh sách' : 'Collapse checklist')}
            aria-expanded={!collapsed}
            onClick={(e) => {
              e.stopPropagation()
              setCollapsed(!collapsed)
            }}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--color-text-secondary)',
              padding: '6px',
            }}
          >
            {collapsed ? <CaretDown size={18} weight="bold" /> : <CaretUp size={18} weight="bold" />}
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div style={{ height: '4px', width: '100%', backgroundColor: 'var(--color-border)' }}>
        <div
          style={{
            height: '100%',
            width: `${progressPercent}%`,
            backgroundColor: progressPercent === 100 ? '#10B981' : 'var(--color-primary)',
            transition: 'width 300ms ease',
          }}
        />
      </div>

      {/* Tasks List */}
      {!collapsed && (
        <div style={{ padding: '16px 20px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '10px' }}>
          {ONBOARDING_STEPS_DEF.map((step) => {
            const isDone = completedIds.includes(step.id)
            return (
              <div
                key={step.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: isDone ? 'var(--color-surface-raised)' : 'var(--color-surface)',
                  transition: 'background-color 150ms',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                  <button
                    onClick={() => toggleTask(step.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: isDone ? '#10B981' : 'var(--color-text-muted)',
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    {isDone ? <CheckCircle size={18} weight="fill" /> : <Circle size={18} weight="regular" />}
                  </button>
                  <div style={{ overflow: 'hidden' }}>
                    <span
                      style={{
                        display: 'block',
                        fontSize: '12.5px',
                        fontFamily: 'var(--font-inter)',
                        fontWeight: isDone ? 500 : 600,
                        color: isDone ? 'var(--color-text-muted)' : 'var(--color-text-primary)',
                        textDecoration: isDone ? 'line-through' : 'none',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {isVi ? step.titleVi : step.titleEn}
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                      {isVi ? step.categoryVi : step.categoryEn}
                    </span>
                  </div>
                </div>

                <Link
                  href={step.link}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    color: 'var(--color-primary)',
                    textDecoration: 'none',
                    padding: '4px 8px',
                    borderRadius: '4px',
                    flexShrink: 0,
                  }}
                >
                  <span>{isVi ? 'Thiết lập' : 'Configure'}</span>
                  <ArrowRight size={12} weight="bold" />
                </Link>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
