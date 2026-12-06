'use client'

import { useState, useEffect, useRef } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import {
  Info,
  Check,
  CircleNotch,
  CaretDown,
  ShieldCheck,
  X,
  Key,
  Copy,
  CheckCircle,
} from '@phosphor-icons/react'
import { authClient } from '@/lib/auth-client'

const TIMEZONES = [
  {
    id: 'Asia/Bangkok',
    label: 'Indochina Time - Bangkok',
    sublabel: 'Bangkok, Hanoi, Jakarta, Phnom Penh, Vientiane',
  },
  {
    id: 'Asia/Ho_Chi_Minh',
    label: 'Indochina Time - Ho Chi Minh',
    sublabel: 'Ho Chi Minh City, Hanoi, Da Nang',
  },
  {
    id: 'Asia/Singapore',
    label: 'Singapore Time - Singapore',
    sublabel: 'Singapore, Kuala Lumpur, Manila, Perth',
  },
  {
    id: 'Asia/Tokyo',
    label: 'Japan Standard Time - Tokyo',
    sublabel: 'Tokyo, Seoul, Osaka, Sapporo',
  },
  {
    id: 'America/New_York',
    label: 'Eastern Time - New York',
    sublabel: 'New York, Toronto, Miami, Atlanta',
  },
  {
    id: 'America/Los_Angeles',
    label: 'Pacific Time - Los Angeles',
    sublabel: 'Los Angeles, San Francisco, Vancouver, Seattle',
  },
  {
    id: 'Europe/London',
    label: 'Greenwich Mean Time - London',
    sublabel: 'London, Dublin, Lisbon',
  },
  {
    id: 'Europe/Paris',
    label: 'Central European Time - Paris',
    sublabel: 'Paris, Berlin, Rome, Madrid, Amsterdam',
  },
  {
    id: 'Australia/Sydney',
    label: 'Australian Eastern Time - Sydney',
    sublabel: 'Sydney, Melbourne, Brisbane',
  },
]

const DATE_TIME_PREVIEWS = {
  en: {
    condensed: 'Thu, Aug 20, 2026 11:52 PM',
    verbose: 'August 20, 2026 11:52 PM',
    dateCondensed: 'August 20, 2026',
    date: '08/20/2026',
    time: '11:52 PM',
  },
  vi: {
    condensed: 'T5, 20 Th08, 2026 23:52',
    verbose: '20 Tháng 8, 2026 23:52',
    dateCondensed: '20 Tháng 8, 2026',
    date: '20/08/2026',
    time: '23:52',
  },
}

export default function UserAccountPage() {
  const currentLocale = useLocale()
  const isEn = currentLocale === 'en'

  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: sessionData } = authClient.useSession()
  const user = sessionData?.user

  // Profile Form States
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [timezone, setTimezone] = useState('Asia/Bangkok')
  const [dateFormat, setDateFormat] = useState<'en' | 'vi'>('en')
  const [language, setLanguage] = useState<'en' | 'vi'>('en')
  const [generalSaveSuccess, setGeneralSaveSuccess] = useState(false)
  const [generalSaveError, setGeneralSaveError] = useState<string | null>(null)

  // Email States & Dialog
  const [email, setEmail] = useState('')
  const [changeEmailOpen, setChangeEmailOpen] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [emailPassword, setEmailPassword] = useState('')
  const [emailError, setEmailError] = useState<string | null>(null)
  const [emailSuccess, setEmailSuccess] = useState(false)

  // Password Form States
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [retypePassword, setRetypePassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordSuccess, setPasswordSuccess] = useState(false)

  // Reset Password State
  const [resetPwdSuccess, setResetPwdSuccess] = useState<string | null>(null)

  // 2FA States & Modal
  const [twoFactorModalOpen, setTwoFactorModalOpen] = useState(false)
  const [twoFactorCode, setTwoFactorCode] = useState('')
  const [twoFactorSetupData, setTwoFactorSetupData] = useState<{ secret: string; otpauthUrl: string; backupCodes: string[] } | null>(null)
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null)
  const [copiedSecret, setCopiedSecret] = useState(false)

  // Toast Notification State
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 4000)
  }

  // Dropdown States
  const [tzDropdownOpen, setTzDropdownOpen] = useState(false)
  const [langDropdownOpen, setLangDropdownOpen] = useState(false)
  const [dateFormatDropdownOpen, setDateFormatDropdownOpen] = useState(false)

  const dateFormatRef = useRef<HTMLDivElement>(null)
  const langRef = useRef<HTMLDivElement>(null)
  const tzRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dateFormatRef.current && !dateFormatRef.current.contains(e.target as Node)) {
        setDateFormatDropdownOpen(false)
      }
      if (langRef.current && !langRef.current.contains(e.target as Node)) {
        setLangDropdownOpen(false)
      }
      if (tzRef.current && !tzRef.current.contains(e.target as Node)) {
        setTzDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // 1. Fetch Profile Data
  const { data: profileData } = useQuery({
    queryKey: ['user-profile'],
    queryFn: async () => {
      const res = await fetch('/api/me/profile')
      if (!res.ok) throw new Error('Failed to load profile')
      return res.json()
    },
  })

  // 2. Fetch 2FA Status
  const { data: twoFactorStatus, refetch: refetch2FA } = useQuery({
    queryKey: ['2fa-status'],
    queryFn: async () => {
      const res = await fetch('/api/me/2fa/status')
      if (!res.ok) return { enabled: false }
      return res.json()
    },
  })

  useEffect(() => {
    if (profileData?.data) {
      const p = profileData.data
      setFirstName(p.firstName || '')
      setLastName(p.lastName || '')
      setEmail(p.email || '')
      if (p.timezone) setTimezone(p.timezone)
      if (p.dateFormat) setDateFormat(p.dateFormat as 'en' | 'vi')
      if (p.language) setLanguage(p.language as 'en' | 'vi')
    } else if (user) {
      const parts = (user.name || '').trim().split(/\s+/)
      const last = parts.length > 1 ? parts.pop() || '' : ''
      const first = parts.join(' ') || user.name || ''
      setFirstName(first)
      setLastName(last)
      setEmail(user.email || '')
    }
  }, [profileData, user])

  // Save General Info Mutation
  const saveProfileMutation = useMutation({
    mutationFn: async (data: {
      firstName: string
      lastName: string
      timezone: string
      dateFormat: string
      language: string
    }) => {
      const res = await fetch('/api/me/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!res.ok) {
        const json = await res.json()
        throw new Error(json.error || (isEn ? 'Failed to update profile' : 'Không thể cập nhật thông tin'))
      }
      return res.json()
    },
    onSuccess: () => {
      setGeneralSaveSuccess(true)
      setGeneralSaveError(null)
      queryClient.invalidateQueries({ queryKey: ['user-profile'] })
      setTimeout(() => setGeneralSaveSuccess(false), 4000)
      router.refresh()
    },
    onError: (err: Error) => {
      setGeneralSaveError(err.message || (isEn ? 'Error saving profile' : 'Có lỗi xảy ra khi lưu thông tin'))
      setGeneralSaveSuccess(false)
    },
  })

  // Change Password Mutation
  const changePasswordMutation = useMutation({
    mutationFn: async (data: { currentPassword: string; newPassword: string }) => {
      const res = await fetch('/api/me/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!res.ok) {
        const json = await res.json()
        throw new Error(json.error || (isEn ? 'Failed to change password' : 'Đổi mật khẩu thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      setPasswordSuccess(true)
      setPasswordError(null)
      setOldPassword('')
      setNewPassword('')
      setRetypePassword('')
      setTimeout(() => setPasswordSuccess(false), 4000)
    },
    onError: (err: Error) => {
      setPasswordError(err.message || (isEn ? 'Current password is incorrect' : 'Mật khẩu cũ không chính xác'))
      setPasswordSuccess(false)
    },
  })

  // Change Email Mutation
  const changeEmailMutation = useMutation({
    mutationFn: async (data: { newEmail: string; password: string }) => {
      const res = await fetch('/api/me/change-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!res.ok) {
        const json = await res.json()
        throw new Error(json.error || (isEn ? 'Failed to change email' : 'Không thể đổi email'))
      }
      return res.json()
    },
    onSuccess: (res) => {
      setEmailSuccess(true)
      setEmailError(null)
      setEmail(res.data?.email || newEmail)
      setNewEmail('')
      setEmailPassword('')
      queryClient.invalidateQueries({ queryKey: ['user-profile'] })
      setTimeout(() => {
        setEmailSuccess(false)
        setChangeEmailOpen(false)
      }, 2500)
    },
    onError: (err: Error) => {
      setEmailError(err.message || (isEn ? 'Cannot change email' : 'Không thể đổi email'))
    },
  })

  // Reset Password Mutation
  const resetPasswordMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/me/reset-password', { method: 'POST' })
      const json: unknown = await res.json()
      if (!res.ok || !json || typeof json !== 'object' || !('success' in json) || json.success !== true) {
        throw new Error(json && typeof json === 'object' && 'error' in json && typeof json.error === 'string'
          ? json.error : (isEn ? 'Failed to request password reset' : 'Không thể yêu cầu đặt lại mật khẩu'))
      }
      return { message: 'message' in json && typeof json.message === 'string' ? json.message
        : (isEn ? 'Password reset instructions requested.' : 'Hướng dẫn đặt lại mật khẩu đã được yêu cầu.') }
    },
    onSuccess: (res) => {
      setResetPwdSuccess(res.message)
      showToast(res.message)
      setTimeout(() => setResetPwdSuccess(null), 6000)
    },
    onError: (err: Error) => {
      showToast(err.message || (isEn ? 'Could not send reset password request.' : 'Không thể gửi yêu cầu đặt lại mật khẩu.'))
    },
  })

  // 2FA Setup Flow
  const start2FASetup = async () => {
    try {
      setTwoFactorError(null)
      setTwoFactorCode('')
      const res = await fetch('/api/me/2fa/setup', { method: 'POST' })
      if (!res.ok) throw new Error(isEn ? 'Failed to initialize 2FA' : 'Không thể khởi tạo 2FA')
      const json = await res.json()
      setTwoFactorSetupData(json.data)
      setTwoFactorModalOpen(true)
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : (isEn ? 'An error occurred starting 2FA setup' : 'Có lỗi xảy ra khi bắt đầu cài đặt 2FA'))
    }
  }

  const verify2FAMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await fetch('/api/me/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
      if (!res.ok) {
        const json = await res.json()
        throw new Error(json.error || (isEn ? 'Invalid verification code' : 'Mã xác thực không hợp lệ'))
      }
      return res.json()
    },
    onSuccess: () => {
      refetch2FA()
      setTwoFactorModalOpen(false)
      showToast(isEn ? 'Two-step verification (2FA) has been enabled successfully!' : 'Xác thực 2 bước (2FA) đã được kích hoạt thành công!')
    },
    onError: (err: Error) => {
      setTwoFactorError(err.message || (isEn ? 'Invalid verification code' : 'Mã xác thực không hợp lệ'))
    },
  })

  const disable2FAMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/me/2fa/disable', { method: 'POST' })
      if (!res.ok) throw new Error(isEn ? 'Failed to disable 2FA' : 'Không thể tắt 2FA')
      return res.json()
    },
    onSuccess: () => {
      refetch2FA()
      showToast(isEn ? 'Two-step verification has been disabled.' : 'Đã tắt xác thực 2 bước thành công.')
    },
    onError: (err: Error) => {
      showToast(err.message || (isEn ? 'Failed to disable 2FA.' : 'Không thể tắt 2FA.'))
    },
  })

  const handleSaveGeneral = (e: React.FormEvent) => {
    e.preventDefault()
    if (!firstName.trim()) {
      setGeneralSaveError(isEn ? 'Please enter first name' : 'Vui lòng nhập First name')
      return
    }
    saveProfileMutation.mutate({
      firstName,
      lastName,
      timezone,
      dateFormat,
      language,
    })
  }

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault()
    if (!oldPassword) {
      setPasswordError(isEn ? 'Please enter old password' : 'Vui lòng nhập mật khẩu hiện tại')
      return
    }
    if (!newPassword || newPassword.length < 8) {
      setPasswordError(isEn ? 'New password must have at least 8 characters' : 'Mật khẩu mới phải có ít nhất 8 ký tự')
      return
    }
    if (newPassword !== retypePassword) {
      setPasswordError(isEn ? 'Retyped password does not match' : 'Mật khẩu nhập lại không khớp')
      return
    }
    changePasswordMutation.mutate({
      currentPassword: oldPassword,
      newPassword,
    })
  }

  const selectedTz = TIMEZONES.find((t) => t.id === timezone) || TIMEZONES[0]
  const preview = DATE_TIME_PREVIEWS[dateFormat] || DATE_TIME_PREVIEWS.en
  const is2FAEnabled = Boolean(twoFactorStatus?.enabled)

  return (
    <div
      style={{
        maxWidth: '1120px',
        margin: '0 auto',
        padding: '8px 4px 60px',
        fontFamily: 'var(--font-inter, -apple-system, BlinkMacSystemFont, sans-serif)',
      }}
    >
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
            padding: '12px 20px',
            borderRadius: '10px',
            boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
            zIndex: 2000,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13.5px',
            fontWeight: 500,
          }}
        >
          <CheckCircle size={18} weight="fill" color="#10B981" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Page Title */}
      <h1
        style={{
          fontSize: '26px',
          fontWeight: 700,
          fontFamily: 'var(--font-manrope, var(--font-inter))',
          color: 'var(--color-text-primary, #0F172A)',
          margin: '0 0 24px 0',
          letterSpacing: '-0.02em',
        }}
      >
        User account
      </h1>

      {/* Main Grid: 2 Columns */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: '24px',
          alignItems: 'start',
        }}
      >
        {/* ============================================================ */}
        {/* LEFT COLUMN: General Info & Password */}
        {/* ============================================================ */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* 1. General info Card */}
          <div
            style={{
              backgroundColor: 'var(--color-surface, #FFFFFF)',
              border: '1px solid var(--color-border, #E2E8F0)',
              borderRadius: '12px',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2
              style={{
                fontSize: '16px',
                fontWeight: 700,
                color: 'var(--color-text-primary, #0F172A)',
                margin: '0 0 20px 0',
              }}
            >
              General info
            </h2>

            <form onSubmit={handleSaveGeneral} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* First name */}
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: 'var(--color-text-secondary, #475569)',
                    marginBottom: '6px',
                  }}
                >
                  First name
                </label>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Anh"
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    color: 'var(--color-text-primary, #0F172A)',
                    fontSize: '14px',
                    outline: 'none',
                    transition: 'border-color 150ms, box-shadow 150ms',
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = '#4F46E5'
                    e.currentTarget.style.boxShadow = '0 0 0 3px rgba(79, 70, 229, 0.1)'
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = 'var(--color-border, #CBD5E1)'
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                />
              </div>

              {/* Last name */}
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: 'var(--color-text-secondary, #475569)',
                    marginBottom: '6px',
                  }}
                >
                  Last name
                </label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Tuan"
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    color: 'var(--color-text-primary, #0F172A)',
                    fontSize: '14px',
                    outline: 'none',
                    transition: 'border-color 150ms, box-shadow 150ms',
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = '#4F46E5'
                    e.currentTarget.style.boxShadow = '0 0 0 3px rgba(79, 70, 229, 0.1)'
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = 'var(--color-border, #CBD5E1)'
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                />
              </div>

              {/* Timezone */}
              <div ref={tzRef} style={{ position: 'relative' }}>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: 'var(--color-text-secondary, #475569)',
                    marginBottom: '6px',
                  }}
                >
                  Timezone
                </label>
                <div
                  onClick={() => setTzDropdownOpen(!tzDropdownOpen)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    cursor: 'pointer',
                    minHeight: '44px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <span style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-text-primary, #0F172A)' }}>
                      {selectedTz?.label}
                    </span>
                    <span style={{ fontSize: '11.5px', color: 'var(--color-text-muted, #94A3B8)' }}>
                      {selectedTz?.sublabel}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#94A3B8' }}>
                    <CaretDown size={14} weight="bold" />
                  </div>
                </div>

                {tzDropdownOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 4px)',
                      left: 0,
                      right: 0,
                      backgroundColor: 'var(--color-surface, #FFFFFF)',
                      border: '1px solid var(--color-border, #E2E8F0)',
                      borderRadius: '8px',
                      boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
                      zIndex: 50,
                      maxHeight: '220px',
                      overflowY: 'auto',
                      padding: '4px',
                    }}
                  >
                    {TIMEZONES.map((tz) => (
                      <div
                        key={tz.id}
                        onClick={() => {
                          setTimezone(tz.id)
                          setTzDropdownOpen(false)
                        }}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          backgroundColor: timezone === tz.id ? 'var(--color-primary-light, #EEF2FF)' : 'transparent',
                        }}
                        onMouseEnter={(e) => {
                          if (timezone !== tz.id) e.currentTarget.style.backgroundColor = 'var(--color-surface-raised, #F8FAFC)'
                        }}
                        onMouseLeave={(e) => {
                          if (timezone !== tz.id) e.currentTarget.style.backgroundColor = 'transparent'
                        }}
                      >
                        <div style={{ fontSize: '13px', fontWeight: timezone === tz.id ? 600 : 500, color: 'var(--color-text-primary)' }}>
                          {tz.label}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted, #94A3B8)' }}>
                          {tz.sublabel}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <span style={{ display: 'block', fontSize: '11.5px', color: 'var(--color-text-muted, #94A3B8)', marginTop: '4px' }}>
                  If empty, all dates/times will be displayed in host time zone.
                </span>
              </div>

              {/* Date/time formats */}
              <div>
                <div ref={dateFormatRef} style={{ position: 'relative' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '13px',
                      fontWeight: 500,
                      color: 'var(--color-text-secondary, #475569)',
                      marginBottom: '6px',
                    }}
                  >
                    Date/time formats
                  </label>

                  <div
                    onClick={() => setDateFormatDropdownOpen(!dateFormatDropdownOpen)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '9px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--color-border, #CBD5E1)',
                      backgroundColor: 'var(--color-surface, #FFFFFF)',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: '13.5px', color: 'var(--color-text-primary, #0F172A)' }}>
                      {dateFormat === 'en' ? '🇺🇸 English (US)' : '🇻🇳 Vietnamese (vi-VN)'}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#94A3B8' }}>
                      <CaretDown size={14} weight="bold" />
                    </div>
                  </div>

                  {dateFormatDropdownOpen && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 4px)',
                        left: 0,
                        right: 0,
                        backgroundColor: 'var(--color-surface, #FFFFFF)',
                        border: '1px solid var(--color-border, #E2E8F0)',
                        borderRadius: '8px',
                        boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
                        zIndex: 50,
                        padding: '4px',
                      }}
                    >
                      <div
                        onClick={() => {
                          setDateFormat('en')
                          setDateFormatDropdownOpen(false)
                        }}
                        style={{
                          padding: '8px 12px',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          fontSize: '13.5px',
                          backgroundColor: dateFormat === 'en' ? 'var(--color-primary-light, #EEF2FF)' : 'transparent',
                          color: 'var(--color-text-primary)',
                        }}
                        onMouseEnter={(e) => {
                          if (dateFormat !== 'en') e.currentTarget.style.backgroundColor = 'var(--color-surface-raised, #F8FAFC)'
                        }}
                        onMouseLeave={(e) => {
                          if (dateFormat !== 'en') e.currentTarget.style.backgroundColor = 'transparent'
                        }}
                      >
                        🇺🇸 English (US)
                      </div>
                      <div
                        onClick={() => {
                          setDateFormat('vi')
                          setDateFormatDropdownOpen(false)
                        }}
                        style={{
                          padding: '8px 12px',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          fontSize: '13.5px',
                          backgroundColor: dateFormat === 'vi' ? 'var(--color-primary-light, #EEF2FF)' : 'transparent',
                          color: 'var(--color-text-primary)',
                        }}
                        onMouseEnter={(e) => {
                          if (dateFormat !== 'vi') e.currentTarget.style.backgroundColor = 'var(--color-surface-raised, #F8FAFC)'
                        }}
                        onMouseLeave={(e) => {
                          if (dateFormat !== 'vi') e.currentTarget.style.backgroundColor = 'transparent'
                        }}
                      >
                        🇻🇳 Vietnamese (vi-VN)
                      </div>
                    </div>
                  )}
                </div>

                {/* Preview table */}
                <div
                  style={{
                    marginTop: '10px',
                    padding: '12px 14px',
                    backgroundColor: 'var(--color-surface-raised, #F8FAFC)',
                    border: '1px solid var(--color-border-subtle, #F1F5F9)',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: 'var(--color-text-secondary, #475569)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-muted, #64748B)' }}>Condensed</span>
                    <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{preview.condensed}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-muted, #64748B)' }}>Verbose</span>
                    <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{preview.verbose}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-muted, #64748B)' }}>Date condensed</span>
                    <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{preview.dateCondensed}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-muted, #64748B)' }}>Date</span>
                    <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{preview.date}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-muted, #64748B)' }}>Time</span>
                    <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{preview.time}</span>
                  </div>
                </div>
              </div>

              {/* Language */}
              <div ref={langRef} style={{ position: 'relative' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '6px' }}>
                  <label
                    style={{
                      fontSize: '13px',
                      fontWeight: 500,
                      color: 'var(--color-text-secondary, #475569)',
                    }}
                  >
                    Language
                  </label>
                  <Info size={14} color="#94A3B8" />
                </div>

                <div
                  onClick={() => setLangDropdownOpen(!langDropdownOpen)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ fontSize: '13.5px', color: 'var(--color-text-primary, #0F172A)' }}>
                    {language === 'en' ? '🇺🇸 English' : '🇻🇳 Tiếng Việt'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#94A3B8' }}>
                    <CaretDown size={14} weight="bold" />
                  </div>
                </div>

                {langDropdownOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 4px)',
                      left: 0,
                      right: 0,
                      backgroundColor: 'var(--color-surface, #FFFFFF)',
                      border: '1px solid var(--color-border, #E2E8F0)',
                      borderRadius: '8px',
                      boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
                      zIndex: 50,
                      padding: '4px',
                    }}
                  >
                    <div
                      onClick={() => {
                        setLanguage('en')
                        setLangDropdownOpen(false)
                      }}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        fontSize: '13.5px',
                        backgroundColor: language === 'en' ? 'var(--color-primary-light, #EEF2FF)' : 'transparent',
                        color: 'var(--color-text-primary)',
                      }}
                      onMouseEnter={(e) => {
                        if (language !== 'en') e.currentTarget.style.backgroundColor = 'var(--color-surface-raised, #F8FAFC)'
                      }}
                      onMouseLeave={(e) => {
                        if (language !== 'en') e.currentTarget.style.backgroundColor = 'transparent'
                      }}
                    >
                      🇺🇸 English
                    </div>
                    <div
                      onClick={() => {
                        setLanguage('vi')
                        setLangDropdownOpen(false)
                      }}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        fontSize: '13.5px',
                        backgroundColor: language === 'vi' ? 'var(--color-primary-light, #EEF2FF)' : 'transparent',
                        color: 'var(--color-text-primary)',
                      }}
                      onMouseEnter={(e) => {
                        if (language !== 'vi') e.currentTarget.style.backgroundColor = 'var(--color-surface-raised, #F8FAFC)'
                      }}
                      onMouseLeave={(e) => {
                        if (language !== 'vi') e.currentTarget.style.backgroundColor = 'transparent'
                      }}
                    >
                      🇻🇳 Tiếng Việt
                    </div>
                  </div>
                )}
              </div>

              {/* Status messages */}
              {generalSaveSuccess && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--state-success-bg)',
                    color: 'var(--state-success-text)',
                    border: '1px solid var(--state-success-border)',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <Check size={16} weight="bold" />
                  <span>{isEn ? 'Account profile saved successfully!' : 'Đã lưu thông tin tài khoản thành công!'}</span>
                </div>
              )}

              {generalSaveError && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--state-danger-bg)',
                    color: 'var(--state-danger-text)',
                    border: '1px solid var(--state-danger-border)',
                    fontSize: '13px',
                  }}
                >
                  {generalSaveError}
                </div>
              )}

              {/* Save changes button */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                <button
                  type="submit"
                  disabled={saveProfileMutation.isPending}
                  style={{
                    backgroundColor: '#4F46E5',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '9px 18px',
                    fontSize: '13.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 1px 2px rgba(79, 70, 229, 0.2)',
                    transition: 'background-color 150ms',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#4338CA' }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#4F46E5' }}
                >
                  {saveProfileMutation.isPending && <CircleNotch size={15} className="animate-spin" />}
                  <span>{isEn ? 'Save changes' : 'Lưu thay đổi'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* 2. Account password Card */}
          <div
            style={{
              backgroundColor: 'var(--color-surface, #FFFFFF)',
              border: '1px solid var(--color-border, #E2E8F0)',
              borderRadius: '12px',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2
              style={{
                fontSize: '16px',
                fontWeight: 700,
                color: 'var(--color-text-primary, #0F172A)',
                margin: '0 0 20px 0',
              }}
            >
              {isEn ? 'Account password' : 'Mật khẩu tài khoản'}
            </h2>

            <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Old password */}
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: 'var(--color-text-secondary, #475569)',
                    marginBottom: '6px',
                  }}
                >
                  {isEn ? 'Current password' : 'Mật khẩu hiện tại'}
                </label>
                <input
                  type="password"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    color: 'var(--color-text-primary, #0F172A)',
                    fontSize: '14px',
                    outline: 'none',
                  }}
                />
              </div>

              {/* New password */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '6px' }}>
                  <label
                    style={{
                      fontSize: '13px',
                      fontWeight: 500,
                      color: 'var(--color-text-secondary, #475569)',
                    }}
                  >
                    {isEn ? 'New password' : 'Mật khẩu mới'}
                  </label>
                  <Info size={14} color="#94A3B8" />
                </div>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    color: 'var(--color-text-primary, #0F172A)',
                    fontSize: '14px',
                    outline: 'none',
                  }}
                />
              </div>

              {/* Retype new password */}
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: 'var(--color-text-secondary, #475569)',
                    marginBottom: '6px',
                  }}
                >
                  {isEn ? 'Confirm new password' : 'Nhập lại mật khẩu mới'}
                </label>
                <input
                  type="password"
                  value={retypePassword}
                  onChange={(e) => setRetypePassword(e.target.value)}
                  placeholder="••••••••"
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    color: 'var(--color-text-primary, #0F172A)',
                    fontSize: '14px',
                    outline: 'none',
                  }}
                />
              </div>

              {/* Messages */}
              {passwordSuccess && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--state-success-bg)',
                    color: 'var(--state-success-text)',
                    border: '1px solid var(--state-success-border)',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <Check size={16} weight="bold" />
                  <span>{isEn ? 'Password changed successfully!' : 'Đổi mật khẩu thành công!'}</span>
                </div>
              )}

              {passwordError && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--state-danger-bg)',
                    color: 'var(--state-danger-text)',
                    border: '1px solid var(--state-danger-border)',
                    fontSize: '13px',
                  }}
                >
                  {passwordError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                <button
                  type="submit"
                  disabled={changePasswordMutation.isPending}
                  style={{
                    backgroundColor: '#4F46E5',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '9px 18px',
                    fontSize: '13.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 1px 2px rgba(79, 70, 229, 0.2)',
                  }}
                >
                  {changePasswordMutation.isPending && <CircleNotch size={15} className="animate-spin" />}
                  <span>{isEn ? 'Change password' : 'Đổi mật khẩu'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* ============================================================ */}
        {/* RIGHT COLUMN: Account e-mail & Forgot password */}
        {/* ============================================================ */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* 3. Account e-mail Card */}
          <div
            style={{
              backgroundColor: 'var(--color-surface, #FFFFFF)',
              border: '1px solid var(--color-border, #E2E8F0)',
              borderRadius: '12px',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2
              style={{
                fontSize: '16px',
                fontWeight: 700,
                color: 'var(--color-text-primary, #0F172A)',
                margin: '0 0 20px 0',
              }}
            >
              {isEn ? 'Account e-mail' : 'Email tài khoản'}
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: 'var(--color-text-secondary, #475569)',
                    marginBottom: '6px',
                  }}
                >
                  E-mail
                </label>
                <input
                  type="email"
                  value={email}
                  disabled
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    backgroundColor: 'var(--color-surface-raised, #F8FAFC)',
                    color: 'var(--color-text-primary, #0F172A)',
                    fontSize: '14px',
                    cursor: 'not-allowed',
                  }}
                />
              </div>

              {changeEmailOpen && (
                <div
                  style={{
                    padding: '16px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    backgroundColor: 'var(--color-surface-raised, #F8FAFC)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                    {isEn ? 'Enter new email address' : 'Nhập địa chỉ email mới'}
                  </span>
                  <div>
                    <input
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder={isEn ? 'new_email@example.com' : 'email_moi@example.com'}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--color-border, #CBD5E1)',
                        backgroundColor: 'var(--color-surface, #FFFFFF)',
                        fontSize: '13.5px',
                        outline: 'none',
                      }}
                    />
                  </div>
                  <div>
                    <input
                      type="password"
                      value={emailPassword}
                      onChange={(e) => setEmailPassword(e.target.value)}
                      placeholder={isEn ? 'Confirm password' : 'Mật khẩu xác nhận'}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--color-border, #CBD5E1)',
                        backgroundColor: 'var(--color-surface, #FFFFFF)',
                        fontSize: '13.5px',
                        outline: 'none',
                      }}
                    />
                  </div>

                  {emailError && (
                    <div style={{ fontSize: '12px', color: '#DC2626' }}>
                      {emailError}
                    </div>
                  )}

                  {emailSuccess && (
                    <div style={{ fontSize: '12px', color: '#16A34A', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Check size={14} weight="bold" />
                      <span>{isEn ? 'Email updated successfully!' : 'Email đã được cập nhật thành công!'}</span>
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setChangeEmailOpen(false)
                        setEmailError(null)
                      }}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--color-border)',
                        backgroundColor: 'transparent',
                        fontSize: '12.5px',
                        cursor: 'pointer',
                      }}
                    >
                      {isEn ? 'Cancel' : 'Huỷ'}
                    </button>
                    <button
                      type="button"
                      disabled={changeEmailMutation.isPending}
                      onClick={() => {
                        if (!newEmail) {
                          setEmailError(isEn ? 'Please enter new email' : 'Vui lòng nhập email mới')
                          return
                        }
                        if (!emailPassword) {
                          setEmailError(isEn ? 'Please enter password to confirm' : 'Vui lòng nhập mật khẩu xác nhận')
                          return
                        }
                        changeEmailMutation.mutate({ newEmail, password: emailPassword })
                      }}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: '#4F46E5',
                        color: 'white',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      {changeEmailMutation.isPending && <CircleNotch size={13} className="animate-spin" />}
                      <span>{isEn ? 'Save new email' : 'Lưu email mới'}</span>
                    </button>
                  </div>
                </div>
              )}

              {!changeEmailOpen && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setChangeEmailOpen(true)
                      setNewEmail('')
                      setEmailPassword('')
                      setEmailError(null)
                    }}
                    style={{
                      backgroundColor: '#4F46E5',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '8px',
                      padding: '9px 18px',
                      fontSize: '13.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      boxShadow: '0 1px 2px rgba(79, 70, 229, 0.2)',
                    }}
                  >
                    {isEn ? 'Change e-mail' : 'Đổi email'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 4. Forgot password? Card */}
          <div
            style={{
              backgroundColor: 'var(--color-surface, #FFFFFF)',
              border: '1px solid var(--color-border, #E2E8F0)',
              borderRadius: '12px',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2
              style={{
                fontSize: '16px',
                fontWeight: 700,
                color: 'var(--color-text-primary, #0F172A)',
                margin: '0 0 20px 0',
              }}
            >
              {isEn ? 'Forgot password?' : 'Quên mật khẩu?'}
            </h2>

            {resetPwdSuccess && (
              <div
                style={{
                  marginBottom: '16px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--state-success-bg)',
                  color: 'var(--state-success-text)',
                  border: '1px solid var(--state-success-border)',
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <Check size={16} weight="bold" />
                <span>{resetPwdSuccess}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                disabled={resetPasswordMutation.isPending}
                onClick={() => resetPasswordMutation.mutate()}
                style={{
                  backgroundColor: '#4F46E5',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '9px 18px',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 1px 2px rgba(79, 70, 229, 0.2)',
                }}
              >
                {resetPasswordMutation.isPending && <CircleNotch size={14} className="animate-spin" />}
                <span>{isEn ? 'Reset password' : 'Đặt lại mật khẩu'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* BOTTOM: Two-step Verification setup Card */}
      {/* ============================================================ */}
      <div
        style={{
          marginTop: '24px',
          backgroundColor: 'var(--color-surface, #FFFFFF)',
          border: '1px solid var(--color-border, #E2E8F0)',
          borderRadius: '12px',
          padding: '20px 24px',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <h2
          style={{
            fontSize: '16px',
            fontWeight: 700,
            color: 'var(--color-text-primary, #0F172A)',
            margin: 0,
          }}
        >
          {isEn ? 'Two-step Verification setup' : 'Cài đặt Xác thực 2 bước (2FA)'}
        </h2>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                padding: '4px 10px',
                borderRadius: '20px',
                backgroundColor: is2FAEnabled ? '#ECFDF5' : 'var(--color-surface-raised, #F1F5F9)',
                color: is2FAEnabled ? '#059669' : 'var(--color-text-secondary, #64748B)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              {is2FAEnabled && <ShieldCheck size={14} weight="bold" color="#059669" />}
              <span>{is2FAEnabled ? (isEn ? 'Enabled' : 'Đã kích hoạt') : (isEn ? 'Not setup' : 'Chưa cài đặt')}</span>
            </span>
          </div>

          {is2FAEnabled ? (
            <button
              type="button"
              disabled={disable2FAMutation.isPending}
              onClick={() => {
                if (confirm(isEn ? 'Are you sure you want to disable two-step verification?' : 'Bạn có chắc chắn muốn tắt xác thực 2 bước không?')) {
                  disable2FAMutation.mutate()
                }
              }}
              style={{
                backgroundColor: 'transparent',
                color: '#DC2626',
                border: '1px solid #FECACA',
                borderRadius: '8px',
                padding: '8px 16px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isEn ? 'Disable 2FA' : 'Tắt 2FA'}
            </button>
          ) : (
            <button
              type="button"
              onClick={start2FASetup}
              style={{
                backgroundColor: '#4F46E5',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '9px 18px',
                fontSize: '13.5px',
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(79, 70, 229, 0.2)',
              }}
            >
              {isEn ? 'Finish setup' : 'Bắt đầu cài đặt'}
            </button>
          )}
        </div>
      </div>

      {/* ============================================================ */}
      {/* 2FA SETUP MODAL */}
      {/* ============================================================ */}
      {twoFactorModalOpen && twoFactorSetupData && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--color-surface, #FFFFFF)',
              border: '1px solid var(--color-border, #E2E8F0)',
              borderRadius: '16px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Key size={20} color="#4F46E5" weight="bold" />
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                  {isEn ? 'Two-step Verification (2FA) Setup' : 'Cài đặt Xác thực 2 bước (2FA)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTwoFactorModalOpen(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94A3B8' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary, #64748B)', lineHeight: 1.5 }}>
              {isEn
                ? 'Scan the code or enter the Secret Key into Google Authenticator or Authy to activate 2FA.'
                : 'Quét mã hoặc nhập Secret Key vào ứng dụng Google Authenticator hoặc Authy để kích hoạt 2FA.'}
            </p>

            {/* Secret Key Display */}
            <div
              style={{
                padding: '12px 14px',
                backgroundColor: 'var(--color-surface-raised, #F8FAFC)',
                border: '1px solid var(--color-border, #E2E8F0)',
                borderRadius: '8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <span style={{ display: 'block', fontSize: '11px', color: '#94A3B8', textTransform: 'uppercase', fontWeight: 600 }}>
                  Secret Key
                </span>
                <span style={{ fontSize: '15px', fontWeight: 700, letterSpacing: '0.05em', color: '#0F172A' }}>
                  {twoFactorSetupData.secret}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(twoFactorSetupData.secret)
                  setCopiedSecret(true)
                  setTimeout(() => setCopiedSecret(false), 2000)
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '6px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface, #FFFFFF)',
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
              >
                {copiedSecret ? <Check size={13} color="#16A34A" /> : <Copy size={13} />}
                <span>{copiedSecret ? (isEn ? 'Copied' : 'Đã chép') : (isEn ? 'Copy' : 'Sao chép')}</span>
              </button>
            </div>

            {/* Verification Code Input */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}>
                {isEn ? 'Enter 6-digit code from authenticator app:' : 'Nhập mã 6 chữ số từ ứng dụng:'}
              </label>
              <input
                type="text"
                maxLength={6}
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid var(--color-border, #CBD5E1)',
                  fontSize: '18px',
                  fontWeight: 700,
                  letterSpacing: '0.2em',
                  textAlign: 'center',
                  outline: 'none',
                }}
              />
            </div>

            {twoFactorError && (
              <div style={{ fontSize: '12.5px', color: '#DC2626' }}>
                {twoFactorError}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => setTwoFactorModalOpen(false)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'transparent',
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                {isEn ? 'Cancel' : 'Huỷ'}
              </button>
              <button
                type="button"
                disabled={twoFactorCode.length !== 6 || verify2FAMutation.isPending}
                onClick={() => verify2FAMutation.mutate(twoFactorCode)}
                style={{
                  padding: '8px 18px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#4F46E5',
                  color: 'white',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: twoFactorCode.length === 6 ? 'pointer' : 'not-allowed',
                  opacity: twoFactorCode.length === 6 ? 1 : 0.6,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {verify2FAMutation.isPending && <CircleNotch size={14} className="animate-spin" />}
                <span>{isEn ? 'Verify & Activate' : 'Xác nhận & Kích hoạt'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
