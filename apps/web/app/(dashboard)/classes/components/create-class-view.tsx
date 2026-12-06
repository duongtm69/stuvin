'use client'

import React, { useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@stuvin/api-client'
import {
  ArrowLeft,
  CalendarBlank,
  Sparkle,
  LockKey,
  Books,
  GraduationCap,
  Plus,
  Trash,
  Check,
  UploadSimple,
  MapPin,
  CircleNotch,
  WarningCircle,
  X,
  Broadcast,
  PencilSimple,
} from '@phosphor-icons/react'
import { DateTimePickerPopover } from './date-time-picker-popover'
import { StaffCombobox, PayRateCombobox } from './staff-combobox'

interface CreateClassViewProps {
  onBack: () => void
  onSuccess: () => void
  isEn?: boolean
}

type ClassTypeCategory = 'CLASS' | 'WORKSHOP' | 'PRIVATE_CLASS' | 'COURSE' | 'SEMESTER'
type RecurrenceType = 'ONE_OFF' | 'RECURRING'

interface LocationItem {
  id: string
  name: string
  address?: string | null
  rooms?: Array<{ id: string; name: string }>
}

export function CreateClassView({ onBack, onSuccess, isEn = true }: CreateClassViewProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const fileInputBannerRef = useRef<HTMLInputElement>(null)
  const fileInputHostRef = useRef<HTMLInputElement>(null)

  // ── STEP STATE: 0 (Type/Kind Selection), 1 (Basic info), 2 (Payment settings), 3 (Additional settings) ──
  const [currentStep, setCurrentStep] = useState<number>(0)

  // ── STEP 0 STATE: TYPE & KIND ──
  const [scheduleType, setScheduleType] = useState<RecurrenceType>('ONE_OFF')
  const [classCategory, setClassCategory] = useState<ClassTypeCategory>('CLASS')

  // ── STEP 1: BASIC INFORMATION ──
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [startDateTime, setStartDateTime] = useState<Date>(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    d.setHours(8, 0, 0, 0)
    return d
  })
  const [durationMinutes, setDurationMinutes] = useState<number>(60)
  const [maxParticipants, setMaxParticipants] = useState<string>('12')
  const [enableWaitlist, setEnableWaitlist] = useState<boolean>(false)

  // Recurring settings (if scheduleType === 'RECURRING')
  const [recurringEndDate, setRecurringEndDate] = useState<Date>(() => {
    const d = new Date()
    d.setDate(d.getDate() + 30)
    return d
  })
  const [selectedDays, setSelectedDays] = useState<number[]>([1, 3, 5]) // Mon, Wed, Fri
  const [uniformTime, setUniformTime] = useState<string>('08:00')

  // Studio Settings
  const [instructorId, setInstructorId] = useState<string>('')
  const [additionalInstructors, setAdditionalInstructors] = useState<
    Array<{ id: string; instructorId: string; payRate: string }>
  >([])
  const [isPayRateEnabled, setIsPayRateEnabled] = useState<boolean>(false)
  const [payRate, setPayRate] = useState<string>('500k 1 buổi')
  const [payRateAmount, setPayRateAmount] = useState<string>('500000')

  // Images
  const [bannerImageUrl, setBannerImageUrl] = useState<string>('')
  const [photoOfHostUrl, setPhotoOfHostUrl] = useState<string>('')
  const [isUploadingBanner, setIsUploadingBanner] = useState<boolean>(false)
  const [isUploadingHost, setIsUploadingHost] = useState<boolean>(false)

  // Location
  const [deliveryMode, setDeliveryMode] = useState<'IN_PERSON' | 'ONLINE'>('IN_PERSON')
  const [locationId, setLocationId] = useState<string>('')
  const [roomId, setRoomId] = useState<string>('')
  const [manuallySendLocation, setManuallySendLocation] = useState<boolean>(false)
  const [automaticZoomLink, setAutomaticZoomLink] = useState<boolean>(false)
  const [onlineMeetingUrl, setOnlineMeetingUrl] = useState<string>('')
  const [streamPassword, setStreamPassword] = useState<string>('')

  // Tags
  const [tags, setTags] = useState<string[]>(['Yoga', 'All Levels'])
  const [tagInput, setTagInput] = useState<string>('')

  // ── STEP 2: PAYMENT SETTINGS ──
  const [paymentType, setPaymentType] = useState<'PAID' | 'FREE'>('PAID')
  const [allowPayLater, setAllowPayLater] = useState<boolean>(false)
  const priceType = 'FIXED_PRICE'
  const [dropInPrice, setDropInPrice] = useState<string>('250000')

  // ── STEP 3: ADDITIONAL SETTINGS ──
  const [bookingWindowDays, setBookingWindowDays] = useState<number>(14)
  const [cancellationCutoffHours, setCancellationCutoffHours] = useState<number>(2)
  const [skillLevel, setSkillLevel] = useState<string>('ALL_LEVELS')
  const [ageRestriction, setAgeRestriction] = useState<string>('ALL_AGES')
  const [specialInstructions, setSpecialInstructions] = useState<string>('')

  const [formError, setFormError] = useState<string | null>(null)

  // ── DATA FETCHING: INSTRUCTORS & LOCATIONS ──
  const { data: teachersRes } = useQuery({
    queryKey: ['teachers', 'active-list'],
    queryFn: () => apiClient.teachers.list({ page: 1, pageSize: 100, status: 'ACTIVE' }),
  })
  const teachers = (teachersRes?.data ?? []) as Array<{ id: string; fullName: string; email?: string | null }>

  // ── DATA FETCHING: CRM TAGS ──
  const { data: crmTagsRes } = useQuery({
    queryKey: ['crm-tags'],
    queryFn: async () => {
      const res = await fetch('/api/crm/tags')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data ?? []) as Array<{ id: string; name: string; color?: string; description?: string; count?: number }>
    },
  })
  const availableTags = crmTagsRes ?? []

  // ── DATA FETCHING: PAY RATES ──
  const { data: payRatesRes } = useQuery({
    queryKey: ['payroll', 'pay-rates'],
    queryFn: async () => {
      const res = await fetch('/api/payroll/pay-rates')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data ?? []) as Array<{ id: string; teacherName: string; baseRatePerSession: number }>
    },
  })
  const payRateOptions = [
    { id: '200k', label: '200k 1 buổi' },
    { id: '300k', label: '300k 1 buổi' },
    { id: '500k', label: '500k 1 buổi' },
    { id: '800k', label: '800k 1 buổi' },
    { id: '1000k', label: '1.000k 1 buổi' },
    ...(payRatesRes?.map((r) => ({
      id: r.id,
      label: `${(r.baseRatePerSession / 1000).toLocaleString('vi-VN')}k 1 buổi`,
    })) ?? []),
  ]

  const { data: locationsRes } = useQuery({
    queryKey: ['locations', 'list'],
    queryFn: async () => {
      const res = await fetch('/api/locations')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data ?? []) as LocationItem[]
    },
  })
  const locations = locationsRes ?? []

  // Auto-select first location if not selected
  React.useEffect(() => {
    if (!locationId && locations.length > 0 && locations[0]?.id) {
      setLocationId(locations[0].id)
      if (locations[0].rooms && locations[0].rooms.length > 0 && locations[0].rooms[0]?.id) {
        setRoomId(locations[0].rooms[0].id)
      }
    }
  }, [locations, locationId])

  const selectedLocation = locations.find((l) => l.id === locationId)

  // ── IMAGE UPLOAD HANDLERS ──
  const handleUploadImage = async (file: File, type: 'banner' | 'host') => {
    const isBanner = type === 'banner'
    if (isBanner) setIsUploadingBanner(true)
    else setIsUploadingHost(true)
    setFormError(null)

    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', type)

      const res = await fetch('/api/classes/images/upload', {
        method: 'POST',
        body: formData,
      })
      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || 'Upload ảnh thất bại')
      }
      if (isBanner) {
        setBannerImageUrl(json.url)
      } else {
        setPhotoOfHostUrl(json.url)
      }
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Lỗi khi upload ảnh')
    } finally {
      if (isBanner) setIsUploadingBanner(false)
      else setIsUploadingHost(false)
    }
  }

  // ── ADDITIONAL INSTRUCTORS MANAGEMENT ──
  const handleAddAdditionalInstructor = () => {
    setAdditionalInstructors((prev) => [
      ...prev,
      { id: Math.random().toString(36).substring(2, 9), instructorId: '', payRate: '' },
    ])
  }

  const handleRemoveAdditionalInstructor = (id: string) => {
    setAdditionalInstructors((prev) => prev.filter((item) => item.id !== id))
  }

  const handleUpdateAdditionalInstructor = (
    id: string,
    field: 'instructorId' | 'payRate',
    value: string,
  ) => {
    setAdditionalInstructors((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)),
    )
  }

  // ── TAG MANAGEMENT ──
  const handleAddTag = () => {
    const trimmed = tagInput.trim()
    if (!trimmed) return
    if (!tags.includes(trimmed)) {
      setTags([...tags, trimmed])
    }
    setTagInput('')
  }

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove))
  }

  // ── SUBMIT MUTATION ──
  const createClassMutation = useMutation({
    mutationFn: async () => {
      // 1. Validation
      if (!name.trim()) {
        throw new Error(isEn ? 'Please enter a class name' : 'Vui lòng nhập tên lớp học')
      }
      if (!instructorId) {
        throw new Error(isEn ? 'Please select an instructor' : 'Vui lòng chọn huấn luyện viên')
      }
      if (classCategory === 'PRIVATE_CLASS' && (!/^\d+$/.test(maxParticipants) || Number(maxParticipants) < 1)) {
        throw new Error(isEn ? 'Set the private class capacity to at least 1' : 'Vui lòng đặt sĩ số lớp riêng tư từ 1 học viên trở lên')
      }

      // Compute Start and End Dates
      const startAt = new Date(startDateTime)
      const endAt = new Date(startAt.getTime() + durationMinutes * 60 * 1000)

      let recurringRule: string | undefined = undefined
      const occurrences: Array<{ startAt: Date; endAt: Date }> = []

      if (scheduleType === 'RECURRING') {
        const dayCodeMap: Record<number, string> = {
          0: 'SU',
          1: 'MO',
          2: 'TU',
          3: 'WE',
          4: 'TH',
          5: 'FR',
          6: 'SA',
        }
        const byDay = selectedDays.map((d) => dayCodeMap[d]).join(',')
        const untilStr = recurringEndDate.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
        recurringRule = `FREQ=WEEKLY;BYDAY=${byDay};UNTIL=${untilStr}`

        // Generate occurrence sessions
        const cur = new Date(startAt)
        const [uH, uM] = uniformTime.split(':').map((v) => parseInt(v, 10)) || [8, 0]
        cur.setHours(uH ?? 8, uM ?? 0, 0, 0)

        while (cur <= recurringEndDate) {
          if (selectedDays.includes(cur.getDay())) {
            const occStart = new Date(cur)
            const occEnd = new Date(occStart.getTime() + durationMinutes * 60 * 1000)
            occurrences.push({ startAt: occStart, endAt: occEnd })
          }
          cur.setDate(cur.getDate() + 1)
        }
      }

      const specialInstructionsParts = [
        specialInstructions.trim(),
        deliveryMode === 'ONLINE' && streamPassword ? `Stream Password: ${streamPassword}` : '',
        additionalInstructors.length > 0
          ? `Additional Instructors: ${additionalInstructors
              .filter((a) => a.instructorId)
              .map((a) => {
                const t = teachers.find((tch) => tch.id === a.instructorId)
                return `${t?.fullName || 'Instructor'}${a.payRate ? ` (${a.payRate})` : ''}`
              })
              .join(', ')}`
          : '',
      ].filter(Boolean)

      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        instructorProfileId: instructorId,
        teacherId: instructorId,
        additionalInstructors: additionalInstructors.filter((a) => a.instructorId),
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        durationMinutes,
        maxCapacity: maxParticipants ? parseInt(maxParticipants, 10) : undefined,
        locationId: deliveryMode === 'IN_PERSON' ? (locationId || undefined) : undefined,
        roomId: deliveryMode === 'IN_PERSON' ? (roomId || undefined) : undefined,
        enrollmentFeeAmount: paymentType === 'PAID' ? dropInPrice.replace(/\D/g, '') || '0' : '0',
        enrollmentFeeCurrency: 'VND',
        classType: classCategory,
        scheduleType,
        isPrivate: classCategory === 'PRIVATE_CLASS',
        enableWaitlist,
        allowPayLater,
        priceType,
        payRateAmount: isPayRateEnabled ? payRateAmount.replace(/\D/g, '') || undefined : undefined,
        bannerImageUrl: bannerImageUrl || undefined,
        photoOfHostUrl: photoOfHostUrl || undefined,
        deliveryMode,
        onlineMeetingUrl: deliveryMode === 'ONLINE' ? onlineMeetingUrl || undefined : undefined,
        manuallySendLocation,
        tags,
        bookingWindowDays,
        cancellationCutoffHours,
        skillLevel,
        ageRestriction,
        specialInstructions: specialInstructionsParts.length > 0 ? specialInstructionsParts.join('\n\n') : undefined,
        recurringRule,
        occurrences: occurrences.length > 0 ? occurrences.map((o) => ({
          startAt: o.startAt.toISOString(),
          endAt: o.endAt.toISOString(),
        })) : undefined,
      }

      const res = await fetch('/api/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.message || json.error || (isEn ? 'Failed to create class' : 'Không thể tạo lớp học'))
      }
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes'] })
      onSuccess()
    },
    onError: (err: unknown) => {
      setFormError(err instanceof Error ? err.message : (isEn ? 'Error creating class' : 'Có lỗi khi tạo lớp học'))
    },
  })

  // ── NAVIGATION HELPERS ──
  const handleNextFromStep0 = () => {
    setCurrentStep(1)
  }

  const handleNextFromStep1 = () => {
    if (!name.trim()) {
      setFormError(isEn ? 'Please enter class name' : 'Vui lòng nhập tên lớp học')
      return
    }
    if (!instructorId) {
      setFormError(isEn ? 'Please select an instructor' : 'Vui lòng chọn huấn luyện viên')
      return
    }
    setFormError(null)
    setCurrentStep(2)
  }

  const handleNextFromStep2 = () => {
    setCurrentStep(3)
  }

  const handleScheduleTypeChange = (type: RecurrenceType) => {
    setScheduleType(type)
    if (type === 'RECURRING' && (classCategory === 'COURSE' || classCategory === 'SEMESTER')) {
      setClassCategory('CLASS')
    }
  }

  // ── CALLOUT INFO TEXT MAPPER ──
  const renderKindCallout = () => {
    if (classCategory === 'CLASS') {
      return (
        <div className="flex items-start gap-3 p-4 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl text-[var(--text-secondary)]">
          <CalendarBlank size={22} className="text-[var(--text-primary)] shrink-0 mt-0.5" weight="bold" />
          <div>
            <div className="text-sm font-bold text-[var(--text-primary)]">{isEn ? 'Class' : 'Lớp học'}</div>
            <div className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
              {isEn
                ? 'A regular class provides the fastest checkout experience for your customers.'
                : 'Lớp học thông thường mang lại trải nghiệm đặt chỗ và thanh toán nhanh chóng nhất cho học viên.'}
            </div>
          </div>
        </div>
      )
    }
    if (classCategory === 'WORKSHOP') {
      return (
        <div className="flex items-start gap-3 p-4 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl text-[var(--text-secondary)]">
          <Sparkle size={22} className="text-[var(--text-primary)] shrink-0 mt-0.5" weight="fill" />
          <div>
            <div className="text-sm font-bold text-[var(--text-primary)]">{isEn ? 'Workshop' : 'Hội thảo / Chuyên đề'}</div>
            <div className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
              {isEn
                ? 'A workshop lets you add images and has a more exclusive feel.'
                : 'Workshop cho phép thêm hình ảnh chi tiết và mang lại cảm giác trải nghiệm chuyên sâu, độc quyền.'}
            </div>
          </div>
        </div>
      )
    }
    if (classCategory === 'COURSE') {
      return (
        <div className="flex items-start gap-3 p-4 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl text-[var(--text-secondary)]">
          <Books size={22} className="text-[var(--text-primary)] shrink-0 mt-0.5" weight="bold" />
          <div>
            <div className="text-sm font-bold text-[var(--text-primary)]">{isEn ? 'Course' : 'Khóa học trọn gói'}</div>
            <div className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
              {isEn
                ? 'A course is a structured series of classes. Customers enroll once for the entire series of classes.'
                : 'Khóa học theo lộ trình gồm chuỗi các buổi học nối tiếp nhau. Học viên ghi danh một lần cho toàn bộ khóa học.'}
            </div>
          </div>
        </div>
      )
    }
    if (classCategory === 'SEMESTER') {
      return (
        <div className="flex items-start gap-3 p-4 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl text-[var(--text-secondary)]">
          <GraduationCap size={22} className="text-[var(--text-primary)] shrink-0 mt-0.5" weight="bold" />
          <div>
            <div className="text-sm font-bold text-[var(--text-primary)]">{isEn ? 'Semester' : 'Kỳ học / Học kỳ'}</div>
            <div className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
              {isEn
                ? 'A semester represents an academic or seasonal term. Ideal for academies using tuition ledgers and installment plans.'
                : 'Học kỳ hoặc lớp học dài hạn theo mùa. Rất phù hợp với các học viện kỹ năng, nghệ thuật sử dụng sổ học phí và đóng theo đợt.'}
            </div>
          </div>
        </div>
      )
    }
    return (
      <div className="flex items-start gap-3 p-4 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl text-[var(--text-secondary)]">
        <LockKey size={22} className="text-[var(--text-primary)] shrink-0 mt-0.5" weight="bold" />
        <div>
          <div className="text-sm font-bold text-[var(--text-primary)]">{isEn ? 'Private Class' : 'Lớp học riêng tư'}</div>
          <div className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
            {isEn
              ? "Private classes don't show on your schedule, so you can distribute the signup link to specific customers."
              : 'Lớp học riêng không xuất hiện trên lịch biểu công khai, bạn có thể gửi trực tiếp link đăng ký cho khách hàng chỉ định.'}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto py-4 px-2 sm:px-6 font-inter space-y-6">
      {/* ── TOP HEADER: BACK BUTTON & TITLE ── */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            if (currentStep > 0) setCurrentStep(currentStep - 1)
            else onBack()
          }}
          className="p-1.5 -ml-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          aria-label={isEn ? 'Go back' : 'Quay lại'}
        >
          <ArrowLeft size={22} weight="bold" />
        </button>
        <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
          {isEn ? 'Create a new class' : 'Tạo mới lớp học'}
        </h1>
      </div>

      {/* ── ERROR ALERT ── */}
      {formError && (
        <div className="p-4 bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] rounded-xl flex items-start gap-3 text-[var(--state-danger-text)] text-sm">
          <WarningCircle size={20} className="shrink-0 mt-0.5 text-[var(--state-danger-text)]" weight="fill" />
          <div className="flex-1">{formError}</div>
          <button
            type="button"
            onClick={() => setFormError(null)}
            className="text-[var(--state-danger-text)] hover:text-[var(--state-danger-text)]"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          STEP 0: CHOOSE TYPE AND KIND (STUVIN SCREENSHOTS 1, 2, 3)
      ───────────────────────────────────────────────────────────── */}
      {currentStep === 0 && (
        <div className="space-y-6 bg-[var(--bg-surface)] p-6 sm:p-8 rounded-2xl border border-[var(--border-default)] shadow-xs">
          {/* Question 1: Type of class */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'Choose which type of class to create' : 'Chọn hình thức lớp học muốn tạo'}
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleScheduleTypeChange('ONE_OFF')}
                className={`px-4 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                  scheduleType === 'ONE_OFF'
                    ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                {isEn ? 'One-off class' : 'Lớp học một buổi'}
              </button>
              <button
                type="button"
                onClick={() => handleScheduleTypeChange('RECURRING')}
                className={`px-4 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                  scheduleType === 'RECURRING'
                    ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                {isEn ? 'Recurring class' : 'Lớp định kỳ lặp lại'}
              </button>
            </div>
          </div>

          {/* Question 2: Kind of class */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'What kind of class are you planning?' : 'Bạn đang chuẩn bị kế hoạch cho loại lớp nào?'}
            </label>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => setClassCategory('CLASS')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                  classCategory === 'CLASS'
                    ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <CalendarBlank size={17} weight="bold" />
                <span>{isEn ? 'Class' : 'Lớp học'}</span>
              </button>

              <button
                type="button"
                onClick={() => setClassCategory('WORKSHOP')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                  classCategory === 'WORKSHOP'
                    ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Sparkle size={17} weight="fill" />
                <span>{isEn ? 'Workshop' : 'Workshop'}</span>
              </button>

              {scheduleType === 'ONE_OFF' && (
                <>
                  <button
                    type="button"
                    onClick={() => setClassCategory('COURSE')}
                    className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                      classCategory === 'COURSE'
                        ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <Books size={17} weight="bold" />
                    <span>{isEn ? 'Course' : 'Khóa học'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setClassCategory('SEMESTER')}
                    className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                      classCategory === 'SEMESTER'
                        ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <GraduationCap size={17} weight="bold" />
                    <span>{isEn ? 'Semester' : 'Học kỳ'}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => { setClassCategory('PRIVATE_CLASS'); setMaxParticipants('') }}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                  classCategory === 'PRIVATE_CLASS'
                    ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <LockKey size={17} weight="bold" />
                <span>{isEn ? 'Private Class' : 'Lớp riêng tư'}</span>
              </button>
            </div>
          </div>

          {/* Callout box */}
          {renderKindCallout()}

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-3 pt-6 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Hủy bỏ'}
            </button>
            <button
              type="button"
              onClick={handleNextFromStep0}
              className="px-6 py-2.5 bg-[#5850ec] hover:bg-[#4338ca] text-white rounded-xl text-sm font-semibold transition-all shadow-xs flex items-center gap-2 cursor-pointer"
            >
              <span>{isEn ? 'Next' : 'Tiếp theo'}</span>
              <span className="font-bold">→</span>
            </button>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          STEPPER HEADER (STEPS 1, 2, 3) (STUVIN SCREENSHOTS 4, 5)
      ───────────────────────────────────────────────────────────── */}
      {currentStep > 0 && (
        <div className="py-2">
          <div className="flex items-center justify-between max-w-2xl mx-auto px-4">
            {/* Step 1 badge */}
            <div className="flex items-center gap-2">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                  currentStep > 1
                    ? 'bg-emerald-500 text-white'
                    : currentStep === 1
                    ? 'bg-[#5850ec] text-white shadow-xs'
                    : 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)]'
                }`}
              >
                {currentStep > 1 ? <Check size={14} weight="bold" /> : '1'}
              </div>
              <span
                className={`text-xs font-semibold ${
                  currentStep >= 1 ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {isEn ? 'Basic information' : 'Thông tin cơ bản'}
              </span>
            </div>

            <div className="flex-1 mx-4 h-[1px] bg-[var(--border-default)]" />

            {/* Step 2 badge */}
            <div className="flex items-center gap-2">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                  currentStep > 2
                    ? 'bg-emerald-500 text-white'
                    : currentStep === 2
                    ? 'bg-[#5850ec] text-white shadow-xs'
                    : 'border border-[var(--border-strong)] text-[var(--text-muted)]'
                }`}
              >
                {currentStep > 2 ? <Check size={14} weight="bold" /> : '2'}
              </div>
              <span
                className={`text-xs font-semibold ${
                  currentStep >= 2 ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {isEn ? 'Payment settings' : 'Thiết lập thanh toán'}
              </span>
            </div>

            <div className="flex-1 mx-4 h-[1px] bg-[var(--border-default)]" />

            {/* Step 3 badge */}
            <div className="flex items-center gap-2">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                  currentStep === 3
                    ? 'bg-[#5850ec] text-white shadow-xs'
                    : 'border border-[var(--border-strong)] text-[var(--text-muted)]'
                }`}
              >
                3
              </div>
              <span
                className={`text-xs font-semibold ${
                  currentStep === 3 ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {isEn ? 'Additional settings' : 'Cài đặt bổ sung'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          STEP 1: BASIC INFORMATION (STUVIN SCREENSHOT 4)
      ───────────────────────────────────────────────────────────── */}
      {currentStep === 1 && (
        <div className="space-y-5">
          {/* Top Kind Info Callout */}
          {renderKindCallout()}

          {/* Card: Basic Information */}
          <div className="bg-[var(--bg-surface)] p-6 rounded-2xl border border-[var(--border-default)] shadow-xs space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Basic Information' : 'Thông tin cơ bản'}
            </h2>

            {/* Class Name */}
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                {isEn ? 'Class name' : 'Tên lớp học'} <span className="text-[var(--state-danger-text)]">*</span>
              </label>
              <input
                type="text"
                maxLength={75}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isEn ? 'Friday Morning Class' : 'Lớp Yoga Sáng Thứ Sáu'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              />
              <div className="text-right text-[11px] text-[var(--text-muted)]">{name.length}/75</div>
            </div>

            {/* Description */}
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                {isEn ? 'Description' : 'Mô tả lớp học'}
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={isEn ? 'All Levels Welcome' : 'Phù hợp với mọi cấp độ học viên'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              />
            </div>

            {/* Date/time & Duration */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {scheduleType === 'ONE_OFF'
                    ? isEn ? 'Date/time' : 'Thời gian diễn ra'
                    : isEn ? 'First session date/time' : 'Buổi đầu tiên'}
                </label>
                <DateTimePickerPopover
                  value={startDateTime}
                  onChange={setStartDateTime}
                  isEn={isEn}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {isEn ? 'Duration' : 'Thời lượng'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={15}
                    step={15}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Math.max(15, parseInt(e.target.value, 10) || 60))}
                    className="w-28 px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm text-center focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                  <span className="text-sm text-[var(--text-secondary)] font-medium">
                    {isEn ? 'minutes' : 'phút'}
                  </span>
                </div>
              </div>
            </div>

            {/* Recurrence Pattern Configuration (if RECURRING) */}
            {scheduleType === 'RECURRING' && (
              <div className="p-4 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl space-y-4">
                <div className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wide">
                  {isEn ? 'Recurring schedule configuration' : 'Cấu hình lịch lặp lại theo tuần'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                      {isEn ? 'Repeat until date' : 'Lặp lại đến ngày'}
                    </label>
                    <input
                      type="date"
                      value={recurringEndDate.toISOString().slice(0, 10)}
                      onChange={(e) => setRecurringEndDate(new Date(e.target.value))}
                      className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                      {isEn ? 'Uniform start time' : 'Giờ bắt đầu chuẩn'}
                    </label>
                    <input
                      type="time"
                      value={uniformTime}
                      onChange={(e) => setUniformTime(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Days of week' : 'Các ngày trong tuần'}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { day: 1, label: isEn ? 'Mon' : 'T2' },
                      { day: 2, label: isEn ? 'Tue' : 'T3' },
                      { day: 3, label: isEn ? 'Wed' : 'T4' },
                      { day: 4, label: isEn ? 'Thu' : 'T5' },
                      { day: 5, label: isEn ? 'Fri' : 'T6' },
                      { day: 6, label: isEn ? 'Sat' : 'T7' },
                      { day: 0, label: isEn ? 'Sun' : 'CN' },
                    ].map(({ day, label }) => {
                      const isSel = selectedDays.includes(day)
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => {
                            if (isSel) {
                              if (selectedDays.length > 1) {
                                setSelectedDays(selectedDays.filter((d) => d !== day))
                              }
                            } else {
                              setSelectedDays([...selectedDays, day].sort())
                            }
                          }}
                          className={`w-10 h-10 rounded-xl text-xs font-bold transition-all border ${
                            isSel
                              ? 'bg-[#5850ec] text-white border-[#5850ec] shadow-xs'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-strong)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Max Participants */}
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                {isEn ? 'Max participants' : 'Số học viên tối đa'}
              </label>
              <input
                type="number"
                min={1}
                value={maxParticipants}
                onChange={(e) => setMaxParticipants(e.target.value)}
                placeholder="10"
                className="w-32 px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              />
              <div className="text-xs text-[var(--text-muted)]">
                {classCategory === 'PRIVATE_CLASS'
                  ? (isEn ? 'Set the number of places for this private class. It can be more than one.' : 'Đặt số chỗ cho lớp riêng tư. Có thể nhiều hơn 1 học viên.')
                  : (isEn ? 'Leave it empty if infinite' : 'Để trống nếu không giới hạn sĩ số')}
              </div>
            </div>

            {/* Enable Waitlist */}
            <div className="pt-2">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => setEnableWaitlist(!enableWaitlist)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer mt-0.5 ${
                    enableWaitlist ? 'bg-[#5850ec]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                      enableWaitlist ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
                <div className="flex-1">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {isEn ? 'Enable waitlist' : 'Bật danh sách chờ (Waitlist)'}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    {isEn
                      ? 'Customers can join the waitlist if the class is full. This is triggered when a customer cancels their spot in the semester. We will process the waitlist according to your settings.'
                      : 'Học viên có thể vào danh sách chờ khi lớp đã đầy sĩ số. Hệ thống sẽ tự động duyệt chỗ trống theo cài đặt khi có học viên hủy lịch.'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Card: Studio Settings */}
          <div className="bg-[var(--bg-surface)] p-6 rounded-2xl border border-[var(--border-default)] shadow-xs space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Studio settings' : 'Cài đặt phòng tập & Huấn luyện viên'}
            </h2>

            {/* Instructor Select */}
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                {isEn ? 'Instructor' : 'Huấn luyện viên phụ trách'} <span className="text-[var(--state-danger-text)]">*</span>
              </label>
              <div className="flex items-center gap-2">
                <StaffCombobox
                  value={instructorId}
                  onChange={setInstructorId}
                  teachers={teachers}
                  placeholder={isEn ? 'Select staff' : 'Chọn nhân sự / giáo viên'}
                  className="flex-1"
                />
                <button
                  type="button"
                  onClick={() => router.push('/teachers?action=create')}
                  title={isEn ? 'Add new instructor' : 'Thêm giáo viên mới'}
                  className="h-10 w-10 shrink-0 bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Plus size={16} weight="bold" />
                </button>
              </div>
            </div>

            {/* Additional Instructors List */}
            {additionalInstructors.length > 0 && (
              <div className="space-y-3 pt-1">
                {additionalInstructors.map((item) => (
                  <div key={item.id} className="flex items-center gap-2">
                    <span className="text-xs sm:text-sm font-medium text-[var(--text-secondary)] whitespace-nowrap min-w-[140px]">
                      {isEn ? 'Additional instructor:' : 'Huấn luyện viên phụ:'}
                    </span>
                    <div className="flex-1 min-w-[180px]">
                      <StaffCombobox
                        value={item.instructorId}
                        onChange={(id) => handleUpdateAdditionalInstructor(item.id, 'instructorId', id)}
                        teachers={teachers}
                        placeholder={isEn ? 'Select staff' : 'Chọn nhân sự'}
                      />
                    </div>
                    <div className="w-44 min-w-[140px]">
                      <PayRateCombobox
                        value={item.payRate}
                        onChange={(rate) => handleUpdateAdditionalInstructor(item.id, 'payRate', rate)}
                        options={payRateOptions}
                        placeholder={isEn ? 'Select a pay ...' : 'Chọn thù lao...'}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => router.push('/teachers?action=create')}
                      title={isEn ? 'Add new instructor' : 'Thêm giáo viên mới'}
                      className="h-10 w-10 shrink-0 bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Plus size={16} weight="bold" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveAdditionalInstructor(item.id)}
                      title={isEn ? 'Remove' : 'Xóa'}
                      className="h-10 w-10 shrink-0 rounded-full border border-[var(--border-strong)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* + Add additional instructor button */}
            <div>
              <button
                type="button"
                onClick={handleAddAdditionalInstructor}
                className="text-[var(--brand-text)] hover:text-[var(--brand-primary)] text-sm font-medium flex items-center gap-1.5 cursor-pointer py-1"
              >
                <Plus size={15} weight="bold" />
                <span>{isEn ? 'Add additional instructor' : 'Thêm huấn luyện viên phụ'}</span>
              </button>
            </div>

            {/* Pay rate toggle */}
            <div className="pt-2">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsPayRateEnabled(!isPayRateEnabled)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer ${
                    isPayRateEnabled ? 'bg-[#5850ec]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                      isPayRateEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Set a pay rate for this class' : 'Cấu hình thù lao giảng dạy cho lớp này'}
                </span>
              </div>

              {isPayRateEnabled && (
                <div className="mt-4 space-y-2">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Pay rate' : 'Mức thù lao'}
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <PayRateCombobox
                        value={payRate}
                        onChange={(r) => {
                          setPayRate(r)
                          const match = r.match(/\d+/)
                          if (match) {
                            const num = parseInt(match[0], 10)
                            setPayRateAmount(String(r.includes('k') ? num * 1000 : num))
                          }
                        }}
                        options={payRateOptions}
                        placeholder={isEn ? 'Select a pay rate' : 'Chọn mức thù lao'}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => router.push('/teachers')}
                      title={isEn ? 'Manage pay rates' : 'Quản lý thù lao'}
                      className="h-10 w-10 shrink-0 bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Plus size={16} weight="bold" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => router.push('/teachers')}
                    className="text-[var(--brand-text)] hover:underline flex items-center gap-1.5 text-xs font-semibold pt-1 cursor-pointer"
                  >
                    <PencilSimple size={14} />
                    <span>{isEn ? 'Add/manage your pay rates' : 'Thêm/quản lý các mức thù lao của bạn'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Card: Images */}
          <div className="bg-[var(--bg-surface)] p-6 rounded-2xl border border-[var(--border-default)] shadow-xs space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Images' : 'Hình ảnh minh họa'}
            </h2>

            {/* Banner image */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                {isEn ? 'Banner image' : 'Ảnh bìa (Banner)'}
              </label>
              <input
                type="file"
                ref={fileInputBannerRef}
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void handleUploadImage(f, 'banner')
                }}
                className="hidden"
              />

              {bannerImageUrl ? (
                <div className="relative rounded-xl overflow-hidden border border-[var(--border-default)] max-w-md aspect-[2/1] group">
                  <img src={bannerImageUrl} alt="Banner preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setBannerImageUrl('')}
                    className="absolute top-2 right-2 p-1.5 bg-black/60 text-white rounded-lg hover:bg-black/80 transition-colors"
                  >
                    <Trash size={16} />
                  </button>
                </div>
              ) : (
                <div
                  onClick={() => fileInputBannerRef.current?.click()}
                  className="border-2 border-dashed border-[var(--border-strong)] hover:border-[#6366f1] p-6 rounded-xl text-center cursor-pointer transition-colors bg-[var(--bg-surface-muted)] hover:bg-[var(--brand-surface)]"
                >
                  {isUploadingBanner ? (
                    <div className="flex items-center justify-center gap-2 text-sm text-[var(--brand-text)]">
                      <CircleNotch size={20} className="animate-spin" />
                      <span>{isEn ? 'Uploading...' : 'Đang tải ảnh lên...'}</span>
                    </div>
                  ) : (
                    <>
                      <UploadSimple size={24} className="mx-auto text-[var(--text-muted)] mb-2" />
                      <div className="text-sm font-medium text-[var(--text-secondary)]">
                        {isEn
                          ? "Drag 'n' drop some file here, or click to select file (10 MB limit per file)"
                          : 'Kéo thả file vào đây, hoặc nhấn để chọn file ảnh (tối đa 10 MB)'}
                      </div>
                    </>
                  )}
                </div>
              )}
              <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                {isEn
                  ? 'Use a high quality landscape image. Recommended ratio for this image is 2:1. It will be displayed at the top of the checkout page, as well as within the plugin and the mobile app.'
                  : 'Sử dụng ảnh ngang chất lượng cao. Tỉ lệ khuyến nghị là 2:1. Ảnh sẽ hiển thị ở đầu trang thanh toán, booking widget và ứng dụng di động.'}
              </div>
            </div>

            {/* Photo of Host */}
            <div className="space-y-1.5 pt-2">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                {isEn ? 'Photo of Host' : 'Ảnh đại diện người hướng dẫn (Host)'}
              </label>
              <input
                type="file"
                ref={fileInputHostRef}
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void handleUploadImage(f, 'host')
                }}
                className="hidden"
              />

              {photoOfHostUrl ? (
                <div className="relative rounded-xl overflow-hidden border border-[var(--border-default)] w-32 h-32 group">
                  <img src={photoOfHostUrl} alt="Host preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setPhotoOfHostUrl('')}
                    className="absolute top-2 right-2 p-1.5 bg-black/60 text-white rounded-lg hover:bg-black/80 transition-colors"
                  >
                    <Trash size={16} />
                  </button>
                </div>
              ) : (
                <div
                  onClick={() => fileInputHostRef.current?.click()}
                  className="border-2 border-dashed border-[var(--border-strong)] hover:border-[#6366f1] p-6 rounded-xl text-center cursor-pointer transition-colors bg-[var(--bg-surface-muted)] hover:bg-[var(--brand-surface)]"
                >
                  {isUploadingHost ? (
                    <div className="flex items-center justify-center gap-2 text-sm text-[var(--brand-text)]">
                      <CircleNotch size={20} className="animate-spin" />
                      <span>{isEn ? 'Uploading...' : 'Đang tải ảnh lên...'}</span>
                    </div>
                  ) : (
                    <>
                      <UploadSimple size={24} className="mx-auto text-[var(--text-muted)] mb-2" />
                      <div className="text-sm font-medium text-[var(--text-secondary)]">
                        {isEn
                          ? "Drag 'n' drop some file here, or click to select file (10 MB limit per file)"
                          : 'Kéo thả file vào đây, hoặc nhấn để chọn file ảnh (tối đa 10 MB)'}
                      </div>
                    </>
                  )}
                </div>
              )}
              <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                {isEn
                  ? 'Use a high quality portrait image. Recommended ratio for this is 1:1. It will be displayed above class description.'
                  : 'Sử dụng ảnh chân dung vuông tỉ lệ 1:1 chất lượng cao. Ảnh sẽ được hiển thị ngay phía trên phần mô tả lớp học.'}
              </div>
            </div>
          </div>

          {/* Card: Class Location */}
          <div className="bg-[var(--bg-surface)] p-6 rounded-2xl border border-[var(--border-default)] shadow-xs space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Class location' : 'Địa điểm tổ chức'}
            </h2>

            {/* Mode: In person vs Online */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeliveryMode('IN_PERSON')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                  deliveryMode === 'IN_PERSON'
                    ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold shadow-xs'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <MapPin size={17} weight="bold" />
                <span>{isEn ? 'In person' : 'Trực tiếp tại phòng'}</span>
              </button>

              <button
                type="button"
                onClick={() => setDeliveryMode('ONLINE')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                  deliveryMode === 'ONLINE'
                    ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold shadow-xs'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Broadcast size={17} weight="bold" />
                <span>{isEn ? 'Online' : 'Trực tuyến (Online)'}</span>
              </button>
            </div>

            <div className="text-xs text-[var(--text-muted)] leading-relaxed">
              {isEn
                ? 'Note: If this is a hybrid class (online and in-person), create two versions of the class, one online and the other in-person. It will be recognized as a hybrid class automatically'
                : 'Lưu ý: Nếu đây là lớp kết hợp (online và trực tiếp), hãy tạo 2 phiên bản của lớp (1 online và 1 trực tiếp). Hệ thống sẽ tự động liên kết thành lớp hybrid'}
            </div>

            {deliveryMode === 'IN_PERSON' ? (
              <div className="space-y-4 pt-1">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Location' : 'Cơ sở / Chi nhánh'}
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={locationId}
                      onChange={(e) => {
                        setLocationId(e.target.value)
                        const loc = locations.find((l) => l.id === e.target.value)
                        if (loc?.rooms && loc.rooms.length > 0 && loc.rooms[0]?.id) {
                          setRoomId(loc.rooms[0].id)
                        } else {
                          setRoomId('')
                        }
                      }}
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] text-[var(--text-primary)]"
                    >
                      <option value="">{isEn ? 'Select location' : 'Chọn cơ sở'}</option>
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name} {loc.address ? `— ${loc.address}` : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => router.push('/settings?tab=locations')}
                      title={isEn ? 'Manage locations' : 'Quản lý cơ sở'}
                      className="p-2.5 border border-[var(--border-strong)] rounded-xl hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition-colors cursor-pointer"
                    >
                      <Plus size={18} weight="bold" />
                    </button>
                  </div>
                </div>

                {selectedLocation?.rooms && selectedLocation.rooms.length > 0 && (
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                      {isEn ? 'Room / Studio' : 'Phòng tập cụ thể'}
                    </label>
                    <select
                      value={roomId}
                      onChange={(e) => setRoomId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] text-[var(--text-primary)]"
                    >
                      <option value="">{isEn ? 'Default room' : 'Phòng mặc định'}</option>
                      {selectedLocation.rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="pt-2">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => setManuallySendLocation(!manuallySendLocation)}
                      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer mt-0.5 ${
                        manuallySendLocation ? 'bg-[#5850ec]' : 'bg-[var(--border-strong)]'
                      }`}
                    >
                      <div
                        className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                          manuallySendLocation ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <div className="flex-1">
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {isEn ? 'Manually Send Location' : 'Gửi địa điểm thủ công'}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                        {isEn
                          ? 'Select if this is a private location. You will be responsible for manually sending out the location to people who sign up.'
                          : 'Bật tùy chọn này nếu đây là địa điểm bảo mật. Bạn sẽ chủ động gửi địa chỉ riêng cho học viên đã đăng ký.'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4 pt-1">
                {/* Automatic Zoom link toggle */}
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => setAutomaticZoomLink(!automaticZoomLink)}
                    className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer mt-0.5 ${
                      automaticZoomLink ? 'bg-[#5850ec]' : 'bg-[var(--border-strong)]'
                    }`}
                  >
                    <div
                      className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                        automaticZoomLink ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                  <div className="flex-1">
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {isEn ? 'Automatic Zoom link' : 'Tự động tạo link Zoom'}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                      {isEn
                        ? 'A Zoom link and password will be created for this class and any recurring occurrence of this class. See Zoom Integration section for details.'
                        : 'Link Zoom và mật khẩu sẽ tự động được khởi tạo cho lớp học này và các buổi học lặp lại. Xem thêm cấu hình tích hợp Zoom.'}
                    </div>
                  </div>
                </div>

                {/* Stream link (eg Zoom) */}
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Stream link (eg Zoom)' : 'Link phát sóng trực tiếp (ví dụ: Zoom)'}
                  </label>
                  <input
                    type="url"
                    value={onlineMeetingUrl}
                    onChange={(e) => setOnlineMeetingUrl(e.target.value)}
                    placeholder="https://zoom.us/j/86458984"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                </div>

                {/* Stream password */}
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Stream password' : 'Mật khẩu phát sóng'}
                  </label>
                  <input
                    type="text"
                    value={streamPassword}
                    onChange={(e) => setStreamPassword(e.target.value)}
                    placeholder="Tn2GfsUL"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                  <div className="text-xs text-[var(--text-muted)]">
                    {isEn ? 'Leave it empty if there is no password' : 'Để trống nếu không có mật khẩu'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Card: Tags */}
          <div className="bg-[var(--bg-surface)] p-6 rounded-2xl border border-[var(--border-default)] shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--text-primary)]">{isEn ? 'Tags' : 'Thẻ phân loại (Tags)'}</h2>
              <button
                type="button"
                onClick={() => router.push('/customers?tab=tags')}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
              >
                {isEn ? 'Manage tags' : 'Quản lý thẻ'}
              </button>
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              {isEn
                ? 'Optionally, you can add a tag to help you filter reports.'
                : 'Thêm thẻ phân loại để lọc báo cáo doanh thu và lịch học.'}
            </div>

            {/* Select from existing studio tags */}
            {availableTags.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isEn ? 'Select from studio tags:' : 'Chọn từ các thẻ đã tạo trong studio:'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {availableTags.map((t) => {
                    const isSelected = tags.includes(t.name)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            setTags(tags.filter((tag) => tag !== t.name))
                          } else {
                            setTags([...tags, t.name])
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--brand-surface)] border-[#6366f1] text-[var(--brand-text)] font-semibold shadow-xs'
                            : 'bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        {t.color && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: t.color }}
                          />
                        )}
                        <span>{t.name}</span>
                        {isSelected && <Check size={13} weight="bold" className="text-[var(--brand-text)]" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Manual Tag Input */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddTag()
                  }
                }}
                placeholder={isEn ? 'Or type a custom tag...' : 'Nhập thẻ mới (Yoga, Pilates, Sáng...)'}
                className="flex-1 px-3.5 py-2 rounded-xl border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              />
              <button
                type="button"
                onClick={handleAddTag}
                className="p-2.5 border border-[var(--border-strong)] rounded-xl hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition-colors cursor-pointer"
              >
                <Plus size={18} weight="bold" />
              </button>
            </div>

            {/* Selected Tags Pills */}
            {tags.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                  {isEn ? 'Selected tags for this class:' : 'Các thẻ đã chọn cho lớp này:'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border border-[var(--border-default)]"
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        className="hover:text-[var(--state-danger-text)] cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="text-xs text-[var(--text-muted)]">
              {isEn
                ? 'Assigned tags can be used for filtering and for creating custom sales categories in reports.'
                : 'Các thẻ được gắn sẽ hỗ trợ lọc nhanh và gom nhóm doanh thu trong báo cáo tài chính.'}
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-3 pt-4">
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Hủy bỏ'}
            </button>
            <button
              type="button"
              onClick={handleNextFromStep1}
              className="px-6 py-2.5 bg-[#5850ec] hover:bg-[#4338ca] text-white rounded-xl text-sm font-semibold transition-all shadow-xs flex items-center gap-2 cursor-pointer"
            >
              <span>{isEn ? 'Next' : 'Tiếp theo'}</span>
              <span className="font-bold">→</span>
            </button>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          STEP 2: PAYMENT SETTINGS (STUVIN SCREENSHOT 5)
      ───────────────────────────────────────────────────────────── */}
      {currentStep === 2 && (
        <div className="space-y-5">
          <div className="bg-[var(--bg-surface)] p-6 sm:p-8 rounded-2xl border border-[var(--border-default)] shadow-xs space-y-6">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              {isEn ? 'Payment settings' : 'Thiết lập thanh toán'}
            </h2>

            {/* Class payment type: Paid vs Free */}
            <div className="space-y-2">
              <label className="block text-sm font-semibold text-[var(--text-primary)]">
                {isEn ? 'Class payment type' : 'Hình thức thu phí lớp học'}
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentType('PAID')}
                  className={`px-5 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                    paymentType === 'PAID'
                      ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {isEn ? 'Paid' : 'Có phí'}
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentType('FREE')}
                  className={`px-5 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                    paymentType === 'FREE'
                      ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {isEn ? 'Free' : 'Miễn phí'}
                </button>
              </div>
            </div>

            {paymentType === 'PAID' && (
              <>
                {/* Allow book for free and pay later bookings */}
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-[var(--text-primary)]">
                    {isEn
                      ? 'Allow book for free and pay later bookings'
                      : 'Cho phép đặt chỗ trước và thanh toán sau'}
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAllowPayLater(true)}
                      className={`px-5 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                        allowPayLater
                          ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {isEn ? 'Yes' : 'Có'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllowPayLater(false)}
                      className={`px-5 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer border ${
                        !allowPayLater
                          ? 'border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {isEn ? 'No' : 'Không'}
                    </button>
                  </div>
                  <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                    {isEn
                      ? 'If enabled, customers will be able to choose to not have to pay when making their booking. You will be able to pay for their booking using the Point of Sale.'
                      : 'Nếu bật, học viên có thể đặt chỗ mà chưa cần thanh toán ngay. Bạn có thể thu phí sau tại quầy thông qua hệ thống POS.'}
                  </div>
                </div>

                {/* Price type */}
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-[var(--text-primary)]">
                    {isEn ? 'Price type' : 'Loại giá vé'}
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="px-5 py-2 rounded-xl text-sm font-medium border border-[#6366f1] bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs cursor-default"
                    >
                      {isEn ? 'Fixed price' : 'Giá cố định'}
                    </button>
                  </div>
                  <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                    {isEn
                      ? 'Fixed price: You set the price of a ticket for this class. Customers pick price: You set the price range within which customers select their drop-in price.'
                      : 'Giá cố định: Bạn ấn định mức giá vé buổi lẻ cho lớp này. Học viên thanh toán đúng số tiền quy định.'}
                  </div>
                </div>

                {/* Drop-in price */}
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-[var(--text-primary)]">
                    {isEn ? 'Drop-in price' : 'Giá vé buổi lẻ (Drop-in)'}
                  </label>
                  <div className="relative w-48">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[var(--text-muted)] font-semibold">
                      ₫
                    </span>
                    <input
                      type="text"
                      value={dropInPrice}
                      onChange={(e) => setDropInPrice(e.target.value)}
                      placeholder="250000"
                      className="w-full pl-8 pr-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    />
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {isEn
                      ? "The price if the customer isn't using a membership to book."
                      : 'Giá áp dụng nếu học viên không dùng gói hội viên / thẻ tập để đặt chỗ.'}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-3 pt-4">
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Hủy bỏ'}
            </button>
            <button
              type="button"
              onClick={() => setCurrentStep(1)}
              className="px-4 py-2.5 border border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] rounded-xl text-sm font-medium transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <span>←</span>
              <span>{isEn ? 'Back' : 'Quay lại'}</span>
            </button>
            <button
              type="button"
              onClick={handleNextFromStep2}
              className="px-6 py-2.5 bg-[#5850ec] hover:bg-[#4338ca] text-white rounded-xl text-sm font-semibold transition-all shadow-xs flex items-center gap-2 cursor-pointer"
            >
              <span>{isEn ? 'Next' : 'Tiếp theo'}</span>
              <span className="font-bold">→</span>
            </button>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          STEP 3: ADDITIONAL SETTINGS & SUMMARY REVIEW
      ───────────────────────────────────────────────────────────── */}
      {currentStep === 3 && (
        <div className="space-y-5">
          {/* Card: Booking & Cancellation rules */}
          <div className="bg-[var(--bg-surface)] p-6 rounded-2xl border border-[var(--border-default)] shadow-xs space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Booking & Cancellation policy' : 'Chính sách đặt chỗ & Hủy lịch'}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {isEn ? 'Booking window' : 'Mở đặt chỗ trước'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    value={bookingWindowDays}
                    onChange={(e) => setBookingWindowDays(parseInt(e.target.value, 10) || 14)}
                    className="w-24 px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm text-center focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                  <span className="text-sm text-[var(--text-secondary)] font-medium">
                    {isEn ? 'days before class' : 'ngày trước buổi học'}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {isEn ? 'Late cancellation cutoff' : 'Thời hạn hủy không phạt'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    value={cancellationCutoffHours}
                    onChange={(e) => setCancellationCutoffHours(parseInt(e.target.value, 10) || 2)}
                    className="w-24 px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm text-center focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                  <span className="text-sm text-[var(--text-secondary)] font-medium">
                    {isEn ? 'hours before start' : 'tiếng trước giờ học'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Card: Target Audience & Notes */}
          <div className="bg-[var(--bg-surface)] p-6 rounded-2xl border border-[var(--border-default)] shadow-xs space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Requirements & Details' : 'Yêu cầu & Hướng dẫn học viên'}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {isEn ? 'Skill level' : 'Trình độ phù hợp'}
                </label>
                <select
                  value={skillLevel}
                  onChange={(e) => setSkillLevel(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] text-[var(--text-primary)]"
                >
                  <option value="ALL_LEVELS">{isEn ? 'All levels' : 'Tất cả trình độ'}</option>
                  <option value="BEGINNER">{isEn ? 'Beginner' : 'Cơ bản / Người mới'}</option>
                  <option value="INTERMEDIATE">{isEn ? 'Intermediate' : 'Trung cấp'}</option>
                  <option value="ADVANCED">{isEn ? 'Advanced' : 'Nâng cao / Chuyên sâu'}</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {isEn ? 'Age restriction' : 'Độ tuổi'}
                </label>
                <select
                  value={ageRestriction}
                  onChange={(e) => setAgeRestriction(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] text-[var(--text-primary)]"
                >
                  <option value="ALL_AGES">{isEn ? 'All ages' : 'Mọi lứa tuổi'}</option>
                  <option value="KIDS">{isEn ? 'Kids only (3 - 12)' : 'Trẻ em (3 - 12 tuổi)'}</option>
                  <option value="TEENS">{isEn ? 'Teens (13 - 17)' : 'Thiếu niên (13 - 17 tuổi)'}</option>
                  <option value="ADULTS_18">{isEn ? 'Adults only (18+)' : 'Người lớn (18+)'}</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                {isEn ? 'Special instructions / What to bring' : 'Lưu ý khi tham gia / Đồ dùng cần mang theo'}
              </label>
              <textarea
                rows={2}
                value={specialInstructions}
                onChange={(e) => setSpecialInstructions(e.target.value)}
                placeholder={isEn ? 'e.g. Please bring a water bottle and yoga mat' : 'Ví dụ: Mang theo thảm tập cá nhân, khăn lau và bình nước'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[#6366f1]/20 focus:border-[#6366f1] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              />
            </div>
          </div>

          {/* Card: Summary Review */}
          <div className="bg-[var(--bg-surface-muted)] p-6 rounded-2xl border border-[var(--border-default)] shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wide">
              {isEn ? 'Summary Review' : 'Tổng quan lớp học chuẩn bị tạo'}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)]">
                <span className="text-[var(--text-muted)] block">{isEn ? 'Kind' : 'Phân loại'}</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {classCategory === 'CLASS'
                    ? (isEn ? 'Class' : 'Lớp học')
                    : classCategory === 'WORKSHOP'
                    ? (isEn ? 'Workshop' : 'Workshop')
                    : classCategory === 'COURSE'
                    ? (isEn ? 'Course' : 'Khóa học')
                    : classCategory === 'SEMESTER'
                    ? (isEn ? 'Semester' : 'Học kỳ')
                    : (isEn ? 'Private Class' : 'Lớp riêng tư')}
                </span>
              </div>
              <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)]">
                <span className="text-[var(--text-muted)] block">{isEn ? 'Type' : 'Hình thức'}</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {scheduleType === 'ONE_OFF'
                    ? (isEn ? 'One-off' : 'Một buổi')
                    : (isEn ? 'Recurring' : 'Định kỳ')}
                </span>
              </div>
              <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)]">
                <span className="text-[var(--text-muted)] block">{isEn ? 'Price' : 'Giá vé'}</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {paymentType === 'PAID' ? `${dropInPrice} ₫` : isEn ? 'Free' : 'Miễn phí'}
                </span>
              </div>
              <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)]">
                <span className="text-[var(--text-muted)] block">{isEn ? 'Capacity' : 'Sĩ số'}</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {maxParticipants || '∞'} {isEn ? 'spots' : 'chỗ'}
                </span>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-3 pt-4">
            <button
              type="button"
              onClick={onBack}
              disabled={createClassMutation.isPending}
              className="px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Hủy bỏ'}
            </button>
            <button
              type="button"
              onClick={() => setCurrentStep(2)}
              disabled={createClassMutation.isPending}
              className="px-4 py-2.5 border border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] rounded-xl text-sm font-medium transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <span>←</span>
              <span>{isEn ? 'Back' : 'Quay lại'}</span>
            </button>
            <button
              type="button"
              onClick={() => createClassMutation.mutate()}
              disabled={createClassMutation.isPending}
              className="px-6 py-2.5 bg-[#5850ec] hover:bg-[#4338ca] text-white rounded-xl text-sm font-semibold transition-all shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {createClassMutation.isPending ? (
                <>
                  <CircleNotch size={18} className="animate-spin" />
                  <span>{isEn ? 'Creating...' : 'Đang tạo lớp...'}</span>
                </>
              ) : (
                <>
                  <Check size={18} weight="bold" />
                  <span>{isEn ? 'Create Class' : 'Hoàn tất & Tạo lớp'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
