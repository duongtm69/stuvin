'use client'

import { useLocale } from 'next-intl'
import { UserPlus, CalendarCheck, CheckSquare, Wallet, Receipt } from '@phosphor-icons/react'

export function PublicWorkflowSection() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const steps = isVi
    ? [
        {
          step: '01',
          title: 'Học viên & Đăng ký',
          desc: 'Quản lý hồ sơ học viên 360°, ghi nhận gói tập và đăng ký ca học linh hoạt.',
          icon: UserPlus,
          color: '#4F46E5',
        },
        {
          step: '02',
          title: 'Xếp lịch & Lớp học',
          desc: 'Xếp ca học, quản lý sức chứa phòng tập và tự động xếp danh sách chờ (Waitlist).',
          icon: CalendarCheck,
          color: '#312E81',
        },
        {
          step: '03',
          title: 'Điểm danh Ca dạy',
          desc: 'Ghi nhận sự có mặt của học viên và giáo viên, tự động khóa dữ liệu chống chỉnh sửa.',
          icon: CheckSquare,
          color: '#0D9488',
        },
        {
          step: '04',
          title: 'Hóa đơn & Thanh toán',
          desc: 'Tự động xuất hóa đơn khi học viên kích hoạt gói tập, hỗ trợ xác nhận thanh toán nhanh.',
          icon: Wallet,
          color: '#10B981',
        },
        {
          step: '05',
          title: 'Tính lương Giáo viên',
          desc: 'Tự động tính bảng lương cho từng giáo viên theo ca dạy và quy tắc hoa hồng riêng biệt.',
          icon: Receipt,
          color: '#2DD4BF',
        },
      ]
    : [
        {
          step: '01',
          title: 'Customers & Enrollments',
          desc: '360° student profiles, pass tracking, and flexible class bookings in one place.',
          icon: UserPlus,
          color: '#4F46E5',
        },
        {
          step: '02',
          title: 'Scheduling & Classes',
          desc: 'Build class schedules, manage room capacity, and automate class waitlists.',
          icon: CalendarCheck,
          color: '#312E81',
        },
        {
          step: '03',
          title: 'Session Attendance',
          desc: 'Record student and instructor check-ins with automatic audit locking.',
          icon: CheckSquare,
          color: '#0D9488',
        },
        {
          step: '04',
          title: 'Invoices & Payments',
          desc: 'Generate invoices automatically on pass activation with instant payment verification.',
          icon: Wallet,
          color: '#10B981',
        },
        {
          step: '05',
          title: 'Instructor Payroll',
          desc: 'Automatically calculate instructor pay per session, headcount, and custom commission rules.',
          icon: Receipt,
          color: '#2DD4BF',
        },
      ]

  return (
    <section id="workflow" style={{ padding: '80px 24px', backgroundColor: '#0F172A', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
      <div style={{ maxWidth: '1280px', margin: '0 auto' }}>
        {/* Section Header */}
        <div style={{ textAlign: 'center', marginBottom: '56px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#2DD4BF', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '8px' }}>
            {isVi ? 'DÒNG CHẢY VẬN HÀNH THÔNG SUỐT' : 'SEAMLESS STUDIO WORKFLOW'}
          </div>
          <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: 'clamp(28px, 4vw, 40px)', fontWeight: 800, color: 'white', marginBottom: '16px' }}>
            {isVi ? 'Vận Hành Studio Chuẩn Xác Trong 5 Bước' : 'Run Your Studio With Precision in 5 Steps'}
          </h2>
          <p style={{ fontFamily: 'var(--font-inter)', fontSize: '16px', color: '#94A3B8', maxWidth: '640px', margin: '0 auto' }}>
            {isVi
              ? 'Mọi thao tác phát sinh từ đăng ký lớp học đến tính lương giáo viên đều được kết nối tự động và minh bạch.'
              : 'Every operation from class registration to instructor payroll is automatically connected and transparent.'}
          </p>
        </div>

        {/* Steps Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '20px' }}>
          {steps.map((item) => {
            const Icon = item.icon
            return (
              <div
                key={item.step}
                style={{
                  backgroundColor: '#1E293B',
                  borderRadius: '14px',
                  padding: '24px',
                  border: '1px solid rgba(255,255,255,0.08)',
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  transition: 'transform 200ms, borderColor 200ms',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
                    <div
                      style={{
                        width: '44px',
                        height: '44px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(79, 70, 229, 0.15)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Icon size={24} weight="duotone" color={item.color} />
                    </div>
                    <span style={{ fontFamily: 'var(--font-manrope)', fontSize: '24px', fontWeight: 800, color: 'rgba(255,255,255,0.2)' }}>
                      {item.step}
                    </span>
                  </div>

                  <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 700, color: 'white', marginBottom: '8px' }}>
                    {item.title}
                  </h3>

                  <p style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: '#94A3B8', lineHeight: 1.5 }}>
                    {item.desc}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
