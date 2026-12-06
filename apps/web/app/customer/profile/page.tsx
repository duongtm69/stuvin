'use client'

import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { authClient } from '@/lib/auth-client'
import { switchLocale } from '@/lib/locale-client'
import { AccountTwoFactorDialog } from './account-two-factor-dialog'
import {
  User,
  EnvelopeSimple,
  X,
  CaretDown,
  CaretLeft,
  CaretRight,
  Question,
  SpinnerGap,
  CheckCircle,
  WarningCircle,
} from '@phosphor-icons/react'

interface AccountDetailsResponse {
  user: {
    id: string
    firstName: string
    lastName: string
    name: string
    email: string
    image: string | null
    language: string
    dateFormat: string
    twoFactorEnabled: boolean
    createdAt: string
  }
  parentAccounts: Array<{
    id: string
    name: string
    email: string
    since: string
    avatar: string | null
  }>
  feedNotification: boolean
  hosts: Array<{
    organizationId: string
    name: string
    slug: string
    logo: string | null
    email: string
    marketingEnabled: boolean
    transactionalEnabled: boolean
  }>
  openMemberAccounts: Array<{
    organizationId: string
    name: string
    logo: string | null
    email: string
  }>
}

function getFormatPreviews(format: string, isVi: boolean, date = new Date()) {
  const labels = isVi
    ? {
        condensed: 'Rút gọn',
        verbose: 'Đầy đủ',
        dateCondensed: 'Ngày rút gọn',
        date: 'Ngày',
        time: 'Giờ',
      }
    : {
        condensed: 'Condensed',
        verbose: 'Verbose',
        dateCondensed: 'Date condensed',
        date: 'Date',
        time: 'Time',
      }

  if (format === 'vi') {
    const d = date.getDate().toString().padStart(2, '0')
    const m = (date.getMonth() + 1).toString().padStart(2, '0')
    const y = date.getFullYear()
    const hours = date.getHours().toString().padStart(2, '0')
    const minutes = date.getMinutes().toString().padStart(2, '0')
    const dayNames = ['CN', 'Th 2', 'Th 3', 'Th 4', 'Th 5', 'Th 6', 'Th 7']
    const weekday = dayNames[date.getDay()]

    return [
      { label: labels.condensed, value: `${weekday}, ${date.getDate()} thg ${date.getMonth() + 1}, ${y} ${hours}:${minutes}` },
      { label: labels.verbose, value: `${date.getDate()} tháng ${date.getMonth() + 1}, ${y} ${hours}:${minutes}` },
      { label: labels.dateCondensed, value: `${date.getDate()} tháng ${date.getMonth() + 1}, ${y}` },
      { label: labels.date, value: `${d}/${m}/${y}` },
      { label: labels.time, value: `${hours}:${minutes}` },
    ]
  }

  // English preview matching STUVIN screenshot
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ]
  const shortMonthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const weekday = dayNames[date.getDay()]
  const monthShort = shortMonthNames[date.getMonth()]
  const monthLong = monthNames[date.getMonth()]
  const day = date.getDate()
  const year = date.getFullYear()

  let hours = date.getHours()
  const ampm = hours >= 12 ? 'PM' : 'AM'
  hours = hours % 12
  hours = hours ? hours : 12
  const minutes = date.getMinutes().toString().padStart(2, '0')
  const timeStr = `${hours}:${minutes} ${ampm}`
  const monthNum = (date.getMonth() + 1).toString().padStart(2, '0')
  const dayNum = day.toString().padStart(2, '0')

  return [
    { label: labels.condensed, value: `${weekday}, ${monthShort} ${day}, ${year} ${timeStr}` },
    { label: labels.verbose, value: `${monthLong} ${day}, ${year} ${timeStr}` },
    { label: labels.dateCondensed, value: `${monthLong} ${day}, ${year}` },
    { label: labels.date, value: `${monthNum}/${dayNum}/${year}` },
    { label: labels.time, value: timeStr },
  ]
}

function formatDateSince(isoString: string, isVi: boolean) {
  try {
    const d = new Date(isoString)
    const month = (d.getMonth() + 1).toString().padStart(2, '0')
    const day = d.getDate().toString().padStart(2, '0')
    const year = d.getFullYear()
    if (isVi) {
      const hh = d.getHours().toString().padStart(2, '0')
      const mm = d.getMinutes().toString().padStart(2, '0')
      return `Từ ${day}/${month}/${year}, ${hh}:${mm}`
    }
    let hours = d.getHours()
    const ampm = hours >= 12 ? 'PM' : 'AM'
    hours = hours % 12
    hours = hours ? hours : 12
    const minutes = d.getMinutes().toString().padStart(2, '0')
    return `Since ${month}/${day}/${year}, ${hours}:${minutes} ${ampm}`
  } catch {
    return isVi ? 'Gần đây' : 'Since recently'
  }
}

export default function CustomerAccountProfilePage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const { data: sessionData } = authClient.useSession()
  const sessionUser = sessionData?.user

  // 1. Fetch real account details
  const { data: res, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: AccountDetailsResponse }>({
    queryKey: ['customer-account-details'],
    queryFn: async () => {
      const resp = await fetch('/api/customer/account')
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}))
        throw new Error(errJson.error || 'Failed to fetch account details')
      }
      return resp.json()
    },
    staleTime: 5000,
    retry: 2,
  })

  const account = res?.data

  // Form states - General info
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [dateFormat, setDateFormat] = useState('en')
  const [language, setLanguage] = useState('en')
  const [savingGeneral, setSavingGeneral] = useState(false)
  const [generalSuccess, setGeneralSuccess] = useState(false)
  const [generalError, setGeneralError] = useState<string | null>(null)

  // Form states - Change Password
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [retypePassword, setRetypePassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordSuccess, setPasswordSuccess] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  // Forgot Password / Reset State
  const [resettingPassword, setResettingPassword] = useState(false)
  const [resetMessage, setResetMessage] = useState<string | null>(null)

  // Change Email Modal State
  const [emailModalOpen, setEmailModalOpen] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [emailConfirmPassword, setEmailConfirmPassword] = useState('')
  const [savingEmail, setSavingEmail] = useState(false)
  const [emailModalError, setEmailModalError] = useState<string | null>(null)

  const [twoFactorMode, setTwoFactorMode] = useState<'setup' | 'disable' | null>(null)

  // Delete Account Modal State
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)

  // Notification settings local state
  const [feedNotification, setFeedNotification] = useState(true)
  const [hostPrefs, setHostPrefs] = useState<Record<string, { marketing: boolean; transactional: boolean }>>({})
  const [savingNotificationPreference, setSavingNotificationPreference] = useState(false)
  const [notificationPreferenceError, setNotificationPreferenceError] = useState<string | null>(null)
  const notificationSaveInFlight = useRef(false)
  const [hostPage, setHostPage] = useState(1)
  const hostsPerPage = 5

  // Immediate prefill from active session
  useEffect(() => {
    if (sessionUser && !firstName && !lastName) {
      const cleanName = (sessionUser.name || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim()
      const parts = cleanName.split(/\s+/).filter(Boolean)
      if (parts.length === 1) {
        setFirstName(parts[0] || '')
      } else if (parts.length > 1) {
        setFirstName(parts[0] || '')
        setLastName(parts.slice(1).join(' ') || '')
      }
    }
  }, [sessionUser, firstName, lastName])

  // Populate state on account load
  useEffect(() => {
    if (account?.user) {
      setFirstName(account.user.firstName || '')
      setLastName(account.user.lastName || '')
      setDateFormat(account.user.dateFormat || 'en')
      setLanguage(account.user.language || 'en')
      setFeedNotification(account.feedNotification ?? true)

      const map: Record<string, { marketing: boolean; transactional: boolean }> = {}
      for (const h of account.hosts || []) {
        map[h.organizationId] = {
          marketing: h.marketingEnabled ?? true,
          transactional: h.transactionalEnabled ?? true,
        }
      }
      setHostPrefs(map)
    }
  }, [account])

  // Is general info dirty
  const isGeneralDirty = useMemo(() => {
    if (!account?.user) return false
    return (
      firstName !== (account.user.firstName || '') ||
      lastName !== (account.user.lastName || '') ||
      dateFormat !== (account.user.dateFormat || 'en') ||
      language !== (account.user.language || 'en')
    )
  }, [account, firstName, lastName, dateFormat, language])

  // Save General Info handler
  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingGeneral(true)
    setGeneralError(null)
    setGeneralSuccess(false)

    try {
      const resp = await fetch('/api/customer/account/general', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName,
          lastName,
          dateFormat,
          language,
        }),
      })

      const json = await resp.json()
      if (!resp.ok) {
        throw new Error(json.error || (isVi ? 'Không thể cập nhật thông tin chung' : 'Failed to update general info'))
      }

      setGeneralSuccess(true)
      queryClient.invalidateQueries({ queryKey: ['customer-account-details'] })
      if ((language === 'vi' || language === 'en') && language !== locale) {
        switchLocale(language)
        return
      }
      setTimeout(() => setGeneralSuccess(false), 4000)
    } catch (err: unknown) {
      setGeneralError(err instanceof Error ? err.message : (isVi ? 'Đã xảy ra lỗi' : 'An error occurred'))
    } finally {
      setSavingGeneral(false)
    }
  }

  // Change Password handler
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordError(null)
    setPasswordSuccess(false)

    if (!oldPassword) {
      setPasswordError(isVi ? 'Vui lòng nhập mật khẩu cũ' : 'Please enter your old password')
      return
    }

    if (newPassword.length < 8) {
      setPasswordError(isVi ? 'Mật khẩu mới phải có ít nhất 8 ký tự' : 'New password must be at least 8 characters')
      return
    }

    if (newPassword !== retypePassword) {
      setPasswordError(isVi ? 'Mật khẩu nhập lại không khớp với mật khẩu mới' : 'Retyped password does not match new password')
      return
    }

    setSavingPassword(true)
    try {
      const resp = await fetch('/api/me/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: oldPassword,
          newPassword,
        }),
      })

      const json = await resp.json()
      if (!resp.ok) {
        throw new Error(json.error || (isVi ? 'Không thể đổi mật khẩu' : 'Failed to change password'))
      }

      setPasswordSuccess(true)
      setOldPassword('')
      setNewPassword('')
      setRetypePassword('')
      setTimeout(() => setPasswordSuccess(false), 5000)
    } catch (err: unknown) {
      setPasswordError(err instanceof Error ? err.message : (isVi ? 'Đã xảy ra lỗi' : 'An error occurred'))
    } finally {
      setSavingPassword(false)
    }
  }

  // Forgot / Reset Password handler
  const handleResetPassword = async () => {
    setResettingPassword(true)
    setResetMessage(null)
    try {
      const resp = await fetch('/api/customer/account/reset-password', {
        method: 'POST',
      })
      const json = await resp.json()
      if (!resp.ok || json.success !== true) {
        throw new Error(json.error || (isVi ? 'Không thể gửi liên kết đặt lại mật khẩu' : 'Failed to send reset link'))
      }
      setResetMessage(typeof json.message === 'string' ? json.message : (isVi ? 'Đã gửi yêu cầu đặt lại mật khẩu. Vui lòng kiểm tra email của bạn.' : 'Password reset requested. Please check your email.'))
      setTimeout(() => setResetMessage(null), 6000)
    } catch (err: unknown) {
      setResetMessage(err instanceof Error ? err.message : (isVi ? 'Không thể gửi yêu cầu đặt lại mật khẩu' : 'Could not send reset password request'))
      setTimeout(() => setResetMessage(null), 6000)
    } finally {
      setResettingPassword(false)
    }
  }

  // Change Email Submit handler
  const handleChangeEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setEmailModalError(null)

    if (!newEmail || !newEmail.includes('@')) {
      setEmailModalError(isVi ? 'Vui lòng nhập địa chỉ email hợp lệ' : 'Please enter a valid email address')
      return
    }

    if (!emailConfirmPassword) {
      setEmailModalError(isVi ? 'Vui lòng nhập mật khẩu để xác nhận' : 'Please enter your password to confirm')
      return
    }

    setSavingEmail(true)
    try {
      const resp = await fetch('/api/me/change-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newEmail,
          password: emailConfirmPassword,
        }),
      })

      const json = await resp.json()
      if (!resp.ok) {
        throw new Error(json.error || (isVi ? 'Không thể đổi email' : 'Failed to change email'))
      }

      setEmailModalOpen(false)
      setNewEmail('')
      setEmailConfirmPassword('')
      queryClient.invalidateQueries({ queryKey: ['customer-account-details'] })
    } catch (err: unknown) {
      setEmailModalError(err instanceof Error ? err.message : (isVi ? 'Không thể đổi email' : 'Failed to change email'))
    } finally {
      setSavingEmail(false)
    }
  }

  // Toggle Global Feed Notification
  const handleToggleFeedNotification = async () => {
    if (notificationSaveInFlight.current) return
    notificationSaveInFlight.current = true
    setSavingNotificationPreference(true)
    setNotificationPreferenceError(null)
    const nextVal = !feedNotification

    try {
      const response = await fetch('/api/customer/account/notifications', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feedNotification: nextVal }),
      })
      if (!response.ok) throw new Error(isVi ? 'Không thể lưu tùy chọn email. Vui lòng thử lại.' : 'Unable to save email preference. Please try again.')
      setFeedNotification(nextVal)
      await queryClient.invalidateQueries({ queryKey: ['customer-account-details'] })
    } catch (error) {
      setNotificationPreferenceError(error instanceof Error ? error.message : (isVi ? 'Không thể lưu tùy chọn thông báo.' : 'Unable to save notification preference.'))
    } finally {
      notificationSaveInFlight.current = false
      setSavingNotificationPreference(false)
    }
  }

  // Toggle Host Notification
  const handleToggleHostPref = async (orgId: string, type: 'MARKETING' | 'TRANSACTIONAL') => {
    if (notificationSaveInFlight.current) return
    notificationSaveInFlight.current = true
    setSavingNotificationPreference(true)
    setNotificationPreferenceError(null)
    const currentHost = hostPrefs[orgId] || { marketing: true, transactional: true }
    const currentVal = type === 'MARKETING' ? currentHost.marketing : currentHost.transactional
    const nextVal = !currentVal

    const updated = {
      ...hostPrefs,
      [orgId]: {
        ...currentHost,
        [type === 'MARKETING' ? 'marketing' : 'transactional']: nextVal,
      },
    }

    try {
      const response = await fetch('/api/customer/account/notifications', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: orgId,
          notificationType: type,
          enabled: nextVal,
        }),
      })
      if (!response.ok) throw new Error(isVi ? 'Không thể lưu tùy chọn của studio. Vui lòng thử lại.' : 'Unable to save studio preference. Please try again.')
      setHostPrefs(updated)
      await queryClient.invalidateQueries({ queryKey: ['customer-account-details'] })
    } catch (error) {
      setNotificationPreferenceError(error instanceof Error ? error.message : (isVi ? 'Không thể lưu tùy chọn thông báo.' : 'Unable to save notification preference.'))
    } finally {
      notificationSaveInFlight.current = false
      setSavingNotificationPreference(false)
    }
  }

  // Date format previews
  const previews = useMemo(() => getFormatPreviews(dateFormat, isVi), [dateFormat, isVi])

  // Hosts list for notification table pagination
  const allHosts = account?.hosts || []
  const totalHostPages = Math.max(1, Math.ceil(allHosts.length / hostsPerPage))
  const paginatedHosts = allHosts.slice((hostPage - 1) * hostsPerPage, hostPage * hostsPerPage)

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="flex flex-col items-center gap-3">
          <SpinnerGap size={32} className="animate-spin text-indigo-600" />
          <p className="text-sm text-gray-500 font-medium">{isVi ? 'Đang tải thông tin tài khoản...' : 'Loading account details...'}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-[880px] mx-auto py-2 px-1 font-inter">
      {/* ── Page Title ── */}
      <h1 className="text-2xl md:text-3xl font-bold text-gray-900 tracking-tight mb-6">
        {isVi ? 'Tài khoản người dùng' : 'User account'}
      </h1>

      {isError && (
        <div className="mb-6 p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-rose-800 text-sm shadow-sm">
          <div className="flex items-center gap-2">
            <WarningCircle size={20} className="text-rose-600 shrink-0" />
            <span>{error instanceof Error ? error.message : (isVi ? 'Không thể tải thông tin tài khoản' : 'Could not load account details')}</span>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-3 py-1.5 bg-white border border-rose-300 rounded-lg text-xs font-semibold hover:bg-rose-100 transition-colors"
          >
            {isVi ? 'Thử lại' : 'Retry'}
          </button>
        </div>
      )}

      {/* ── ROW 1: General info & Account e-mail ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        {/* Card 1: General info */}
        <div className="bg-white rounded-xl border border-gray-200/90 p-6 flex flex-col justify-between shadow-sm">
          <form onSubmit={handleSaveGeneral} className="flex-1 flex flex-col justify-between">
            <div>
              <h2 className="text-base font-semibold text-gray-900 mb-4">{isVi ? 'Thông tin chung' : 'General info'}</h2>

              {/* First name */}
              <div className="mb-4">
                <label className="block text-xs font-medium text-gray-700 mb-1.5">{isVi ? 'Tên' : 'First name'}</label>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
                  placeholder={isVi ? 'Tên' : 'First name'}
                />
              </div>

              {/* Last name */}
              <div className="mb-4">
                <label className="block text-xs font-medium text-gray-700 mb-1.5">{isVi ? 'Họ' : 'Last name'}</label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
                  placeholder={isVi ? 'Họ' : 'Last name'}
                />
              </div>

              {/* Date/time formats */}
              <div className="mb-3">
                <label className="block text-xs font-medium text-gray-700 mb-1.5">{isVi ? 'Định dạng ngày/giờ' : 'Date/time formats'}</label>
                <div className="relative">
                  <select
                    value={dateFormat}
                    onChange={(e) => setDateFormat(e.target.value)}
                    className="w-full appearance-none border border-gray-300 rounded-lg px-3.5 py-2 text-sm text-gray-900 bg-white pr-9 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
                  >
                    <option value="en">{isVi ? 'Tiếng Anh (MM/DD/YYYY)' : 'English'}</option>
                    <option value="vi">{isVi ? 'Tiếng Việt (DD/MM/YYYY)' : 'Vietnamese'}</option>
                  </select>
                  <CaretDown size={14} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                </div>
              </div>

              {/* Previews List */}
              <div className="space-y-1 mb-5">
                {previews.map((item) => (
                  <div key={item.label} className="flex items-center justify-between text-xs py-0.5">
                    <span className="text-gray-600">{item.label}</span>
                    <span className="text-gray-900 font-medium text-right">{item.value}</span>
                  </div>
                ))}
              </div>

              {/* Language with Tooltip icon */}
              <div className="mb-2">
                <div className="flex items-center gap-1 mb-1.5">
                  <label className="text-xs font-medium text-gray-700">{isVi ? 'Ngôn ngữ' : 'Language'}</label>
                  <span title={isVi ? 'Chọn ngôn ngữ hiển thị mặc định của bạn' : 'Set your default display language'} className="cursor-help">
                    <Question size={13} className="text-gray-400 hover:text-gray-600" />
                  </span>
                </div>
                <div className="relative flex items-center">
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full appearance-none border border-gray-300 rounded-lg pl-3.5 pr-14 py-2 text-sm text-gray-900 bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
                  >
                    <option value="en">🇺🇸 English</option>
                    <option value="vi">🇻🇳 Tiếng Việt</option>
                  </select>
                  <div className="absolute right-3 flex items-center gap-1.5 text-gray-400 pointer-events-none">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setLanguage('vi')
                      }}
                      className="pointer-events-auto hover:text-gray-600"
                    >
                      <X size={13} />
                    </button>
                    <CaretDown size={13} />
                  </div>
                </div>
              </div>

              {generalError && (
                <div className="mt-2 text-xs text-rose-600 flex items-center gap-1">
                  <WarningCircle size={14} />
                  <span>{generalError}</span>
                </div>
              )}
              {generalSuccess && (
                <div className="mt-2 text-xs text-emerald-600 flex items-center gap-1">
                  <CheckCircle size={14} />
                  <span>{isVi ? 'Đã lưu thay đổi thành công' : 'Changes saved successfully'}</span>
                </div>
              )}
            </div>

            {/* Save changes button */}
            <div className="mt-6 flex justify-end">
              <button
                type="submit"
                disabled={savingGeneral || !isGeneralDirty}
                className="bg-[#5046E5] hover:bg-[#4338CA] disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium px-4 py-2 rounded-lg text-sm transition-colors flex items-center gap-1.5 shadow-sm"
              >
                {savingGeneral && <SpinnerGap size={14} className="animate-spin" />}
                <span>{isVi ? 'Lưu thay đổi' : 'Save changes'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* Card 2: Account e-mail */}
        <div className="bg-white rounded-xl border border-gray-200/90 p-6 flex flex-col justify-between shadow-sm">
          <div>
            <h2 className="text-base font-semibold text-gray-900 mb-4">{isVi ? 'Email tài khoản' : 'Account e-mail'}</h2>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1.5">{isVi ? 'Email' : 'E-mail'}</label>
              <input
                type="email"
                value={account?.user?.email || sessionUser?.email || ''}
                readOnly
                className="w-full border border-gray-300 rounded-lg px-3.5 py-2 text-sm text-gray-900 bg-gray-50/50 cursor-default"
              />
            </div>
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={() => {
                setNewEmail('')
                setEmailConfirmPassword('')
                setEmailModalError(null)
                setEmailModalOpen(true)
              }}
              className="bg-[#5046E5] hover:bg-[#4338CA] text-white font-medium px-4 py-2 rounded-lg text-sm transition-colors shadow-sm"
            >
              {isVi ? 'Đổi email' : 'Change e-mail'}
            </button>
          </div>
        </div>
      </div>

      {/* ── SECTION: Parent account(s) ── */}
      <div className="mb-6">
        <h2 className="text-lg font-bold text-gray-900 mb-3.5">{isVi ? 'Tài khoản phụ huynh' : 'Parent account(s)'}</h2>
        {account?.parentAccounts && account.parentAccounts.length > 0 ? (
          <div className="flex flex-wrap gap-4">
            {account.parentAccounts.map((parent) => (
              <div
                key={parent.id}
                className="bg-white rounded-xl border border-gray-200/90 p-4 min-w-[300px] max-w-sm flex items-center gap-3.5 shadow-sm"
              >
                <div className="w-11 h-11 rounded-full bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center shrink-0 overflow-hidden">
                  {parent.avatar ? (
                    <img src={parent.avatar} alt={parent.name} className="w-full h-full object-cover" />
                  ) : (
                    <User size={22} weight="regular" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-gray-900 truncate">{parent.name}</div>
                  <div className="text-xs text-gray-500 truncate">{parent.email}</div>
                  <div className="text-xs text-gray-400 mt-0.5">{formatDateSince(parent.since, isVi)}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200/90 p-5 text-sm text-gray-500 max-w-md shadow-sm">
            {isVi
              ? 'Hiện chưa có tài khoản phụ huynh hoặc người giám hộ nào liên kết với hồ sơ của bạn.'
              : 'No parent or guardian account is currently linked to your profile.'}
          </div>
        )}
      </div>

      {/* ── ROW 2: Account password & Forgot password? ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        {/* Card 3: Account password */}
        <div className="bg-white rounded-xl border border-gray-200/90 p-6 flex flex-col justify-between shadow-sm">
          <form onSubmit={handleChangePassword} className="flex-1 flex flex-col justify-between">
            <div>
              <h2 className="text-base font-semibold text-gray-900 mb-4">{isVi ? 'Mật khẩu tài khoản' : 'Account password'}</h2>

              {/* Old password */}
              <div className="mb-4">
                <label className="block text-xs font-medium text-gray-700 mb-1.5">{isVi ? 'Mật khẩu cũ' : 'Old password'}</label>
                <input
                  type="password"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
                  placeholder="••••••••"
                />
              </div>

              {/* New password with (?) */}
              <div className="mb-4">
                <div className="flex items-center gap-1 mb-1.5">
                  <label className="text-xs font-medium text-gray-700">{isVi ? 'Mật khẩu mới' : 'New password'}</label>
                  <span title={isVi ? 'Mật khẩu phải có ít nhất 8 ký tự' : 'Password must be at least 8 characters long'} className="cursor-help">
                    <Question size={13} className="text-gray-400 hover:text-gray-600" />
                  </span>
                </div>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
                  placeholder="••••••••"
                />
              </div>

              {/* Retype new password */}
              <div className="mb-2">
                <label className="block text-xs font-medium text-gray-700 mb-1.5">{isVi ? 'Nhập lại mật khẩu mới' : 'Retype new password'}</label>
                <input
                  type="password"
                  value={retypePassword}
                  onChange={(e) => setRetypePassword(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
                  placeholder="••••••••"
                />
              </div>

              {passwordError && (
                <div className="mt-2 text-xs text-rose-600 flex items-center gap-1">
                  <WarningCircle size={14} />
                  <span>{passwordError}</span>
                </div>
              )}
              {passwordSuccess && (
                <div className="mt-2 text-xs text-emerald-600 flex items-center gap-1">
                  <CheckCircle size={14} />
                  <span>{isVi ? 'Đổi mật khẩu thành công' : 'Password changed successfully'}</span>
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="submit"
                disabled={savingPassword}
                className="bg-[#5046E5] hover:bg-[#4338CA] disabled:opacity-50 text-white font-medium px-4 py-2 rounded-lg text-sm transition-colors flex items-center gap-1.5 shadow-sm"
              >
                {savingPassword && <SpinnerGap size={14} className="animate-spin" />}
                <span>{isVi ? 'Đổi mật khẩu' : 'Change password'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* Card 4: Forgot password? */}
        <div className="bg-white rounded-xl border border-gray-200/90 p-6 flex flex-col justify-between shadow-sm">
          <div>
            <h2 className="text-base font-semibold text-gray-900 mb-4">{isVi ? 'Quên mật khẩu?' : 'Forgot password?'}</h2>
            {resetMessage && (
              <div className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 p-3 rounded-lg mb-4 flex items-center gap-2">
                <CheckCircle size={16} className="text-indigo-600 shrink-0" />
                <span>{resetMessage}</span>
              </div>
            )}
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={handleResetPassword}
              disabled={resettingPassword}
              className="bg-[#5046E5] hover:bg-[#4338CA] disabled:opacity-50 text-white font-medium px-4 py-2 rounded-lg text-sm transition-colors flex items-center gap-1.5 shadow-sm"
            >
              {resettingPassword && <SpinnerGap size={14} className="animate-spin" />}
              <span>{isVi ? 'Đặt lại mật khẩu' : 'Reset password'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── ROW 3: Two-step Verification setup ── */}
      <div className="bg-white rounded-xl border border-gray-200/90 p-6 mb-8 flex items-center justify-between shadow-sm">
        <div>
          <h2 className="text-base font-semibold text-gray-900 mb-2">{isVi ? 'Thiết lập xác thực hai bước' : 'Two-step Verification setup'}</h2>
          <div>
            {account?.user?.twoFactorEnabled ? (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                {isVi ? 'Đã bật' : 'Enabled'}
              </span>
            ) : (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700">
                {isVi ? 'Chưa thiết lập' : 'Not setup'}
              </span>
            )}
          </div>
        </div>

        <div>
          {account?.user?.twoFactorEnabled ? (
            <button
              type="button"
              onClick={() => setTwoFactorMode('disable')}
              className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium px-4 py-2 rounded-lg text-sm transition-colors"
            >
              {isVi ? 'Tắt 2FA' : 'Disable 2FA'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setTwoFactorMode('setup')}
              className="bg-[#5046E5] hover:bg-[#4338CA] text-white font-medium px-4 py-2 rounded-lg text-sm transition-colors shadow-sm"
            >
              {isVi ? 'Hoàn tất thiết lập' : 'Finish setup'}
            </button>
          )}
        </div>
      </div>

      {/* ── SECTION: Notification settings ── */}
      <div className="mb-8">
        <h2 className="text-lg font-bold text-gray-900 mb-3.5">{isVi ? 'Cài đặt thông báo' : 'Notification settings'}</h2>
        {notificationPreferenceError ? <p role="alert" className="text-sm text-red-600 mb-3">{notificationPreferenceError}</p> : null}
        {savingNotificationPreference ? <p role="status" className="text-sm text-gray-500 mb-3">{isVi ? 'Đang lưu tùy chọn thông báo…' : 'Saving notification preferences…'}</p> : null}

        {/* Global Feed Email Toggle */}
        <div className="flex items-center gap-3 mb-4">
          <button
            type="button"
            role="switch"
            aria-checked={feedNotification}
            aria-label={isVi ? 'Gửi email khi có bài viết mới trên bảng tin' : 'Email for new post in my feed'}
            disabled={savingNotificationPreference}
            onClick={handleToggleFeedNotification}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              feedNotification ? 'bg-[#5046E5]' : 'bg-gray-200'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                feedNotification ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
          <span className="text-sm font-medium text-gray-800">{isVi ? 'Nhận email khi có bài viết mới trên bảng tin' : 'Email for new post in my feed'}</span>
        </div>

        {/* Host Table */}
        <div className="bg-white rounded-xl border border-gray-200/90 overflow-hidden shadow-sm">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-gray-200 text-left">
                <th className="py-3.5 px-6 text-sm font-semibold text-gray-800 w-1/2">{isVi ? 'Studio' : 'Host'}</th>
                <th className="py-3.5 px-6 text-sm font-semibold text-gray-800 text-center w-1/4">{isVi ? 'Tiếp thị' : 'Marketing'}</th>
                <th className="py-3.5 px-6 text-sm font-semibold text-gray-800 text-center w-1/4">{isVi ? 'Giao dịch' : 'Transactional'}</th>
              </tr>
            </thead>
            <tbody>
              {paginatedHosts.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-sm text-gray-500">
                    {isVi ? 'Không tìm thấy studio nào.' : 'No studio hosts found.'}
                  </td>
                </tr>
              ) : (
                paginatedHosts.map((host) => {
                  const prefs = hostPrefs[host.organizationId] || { marketing: true, transactional: true }
                  return (
                    <tr key={host.organizationId} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50/50 transition-colors">
                      <td className="py-4 px-6 text-sm font-medium text-gray-900">{host.name}</td>
                      <td className="py-4 px-6 text-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={prefs.marketing}
                          aria-label={isVi ? `Thông báo tiếp thị cho ${host.name}` : `Marketing notifications for ${host.name}`}
                          disabled={savingNotificationPreference}
                          onClick={() => handleToggleHostPref(host.organizationId, 'MARKETING')}
                          className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            prefs.marketing ? 'bg-[#5046E5]' : 'bg-gray-200'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              prefs.marketing ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </td>
                      <td className="py-4 px-6 text-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={prefs.transactional}
                          aria-label={isVi ? `Thông báo giao dịch cho ${host.name}` : `Transactional notifications for ${host.name}`}
                          disabled={savingNotificationPreference}
                          onClick={() => handleToggleHostPref(host.organizationId, 'TRANSACTIONAL')}
                          className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            prefs.transactional ? 'bg-[#5046E5]' : 'bg-gray-200'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              prefs.transactional ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>

          {/* Table Pagination */}
          {totalHostPages > 1 && (
            <div className="flex items-center justify-end gap-3 px-6 py-3 border-t border-gray-100 text-xs text-gray-500">
              <button
                type="button"
                disabled={hostPage <= 1}
                onClick={() => setHostPage((p) => Math.max(1, p - 1))}
                className="p-1 hover:text-gray-900 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <CaretLeft size={14} />
              </button>
              <span>
                {hostPage} / {totalHostPages}
              </span>
              <button
                type="button"
                disabled={hostPage >= totalHostPages}
                onClick={() => setHostPage((p) => Math.min(totalHostPages, p + 1))}
                className="p-1 hover:text-gray-900 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <CaretRight size={14} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── SECTION: Delete account ── */}
      <div className="bg-white rounded-xl border border-gray-200/90 p-6 mb-12 shadow-sm">
        <button
          type="button"
          onClick={() => setDeleteModalOpen(true)}
          className="bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#4F46E5] font-semibold text-sm px-4 py-2 rounded-lg transition-colors inline-block"
        >
          {isVi ? 'Xóa tài khoản' : 'Delete account'}
        </button>

        <p className="text-sm text-gray-600 mt-3 mb-6 leading-relaxed">
          {isVi
            ? 'Bạn vẫn còn tài khoản thành viên đang hoạt động tại các studio. Vui lòng yêu cầu studio xóa tài khoản của bạn trước để xác nhận không còn nghĩa vụ tồn đọng (như khoản thanh toán chưa hoàn tất). Sau khi hoàn tất, bạn có thể xóa hoàn toàn tài khoản của mình.'
            : 'You still have active member accounts open with hosts. Please ask them to delete your account first to confirm there are no pending obligations, e.g. unsettled payments. Once completed, you will be able to remove your account completely.'}
        </p>

        {/* Sub-card: Open member accounts */}
        <div className="border border-gray-200/90 rounded-xl p-5 bg-white">
          <h3 className="text-base font-semibold text-gray-900 mb-4">{isVi ? 'Tài khoản thành viên đang mở' : 'Open member accounts'}</h3>

          <div className="space-y-1">
            {account?.openMemberAccounts && account.openMemberAccounts.length > 0 ? (
              account.openMemberAccounts.map((m) => (
                <div
                  key={m.organizationId}
                  className="flex items-center justify-between py-3.5 border-b border-gray-100 last:border-b-0"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full border border-gray-200 flex items-center justify-center overflow-hidden bg-gray-50 text-xs font-bold text-gray-700 shrink-0">
                      {m.logo ? (
                        <img src={m.logo} alt={m.name} className="w-full h-full object-contain" />
                      ) : (
                        <span>{m.name.slice(0, 2).toUpperCase()}</span>
                      )}
                    </div>
                    <span className="text-sm font-medium text-gray-900">{m.name}</span>
                  </div>

                  <a
                    href={`mailto:${m.email}`}
                    className="flex items-center gap-1.5 text-sm text-gray-600 hover:text-indigo-600 transition-colors"
                  >
                    <EnvelopeSimple size={16} className="text-gray-500" />
                    <span>{m.email}</span>
                  </a>
                </div>
              ))
            ) : (
              <div className="py-4 text-center text-sm text-gray-500">
                {isVi
                  ? 'Bạn không có tài khoản thành viên nào đang hoạt động tại các studio.'
                  : 'You have no active member accounts open with any hosts.'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── MODAL: Change E-mail ── */}
      {emailModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-gray-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-gray-900">{isVi ? 'Đổi email' : 'Change e-mail'}</h3>
              <button
                type="button"
                onClick={() => setEmailModalOpen(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleChangeEmailSubmit}>
              <div className="mb-4">
                <label className="block text-xs font-medium text-gray-700 mb-1.5">{isVi ? 'Email mới' : 'New e-mail'}</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="your-new-email@example.com"
                  className="w-full border border-gray-300 rounded-lg px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
                />
              </div>

              <div className="mb-4">
                <label className="block text-xs font-medium text-gray-700 mb-1.5">{isVi ? 'Mật khẩu hiện tại' : 'Current password'}</label>
                <input
                  type="password"
                  value={emailConfirmPassword}
                  onChange={(e) => setEmailConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full border border-gray-300 rounded-lg px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
                />
              </div>

              {emailModalError && (
                <div className="mb-4 text-xs text-rose-600 flex items-center gap-1">
                  <WarningCircle size={14} />
                  <span>{emailModalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 mt-6">
                <button
                  type="button"
                  onClick={() => setEmailModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  {isVi ? 'Hủy' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingEmail}
                  className="bg-[#5046E5] hover:bg-[#4338CA] disabled:opacity-50 text-white font-medium px-4 py-2 rounded-lg text-sm transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  {savingEmail && <SpinnerGap size={14} className="animate-spin" />}
                  <span>{isVi ? 'Lưu' : 'Save'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: 2FA Setup ── */}
      {twoFactorMode && <AccountTwoFactorDialog mode={twoFactorMode} onClose={() => setTwoFactorMode(null)} onChanged={() => { void queryClient.invalidateQueries({ queryKey: ['customer-account-details'] }) }} />}

      {/* ── MODAL: Delete Account Confirmation / Guard ── */}
      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-gray-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-gray-900">{isVi ? 'Xóa tài khoản' : 'Delete Account'}</h3>
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            {account?.openMemberAccounts && account.openMemberAccounts.length > 0 ? (
              <div>
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-xs mb-4">
                  {isVi ? (
                    <>Bạn đang có <strong>{account.openMemberAccounts.length}</strong> tài khoản thành viên hoạt động tại các studio.</>
                  ) : (
                    <>You have <strong>{account.openMemberAccounts.length}</strong> active member account(s) open with studio hosts.</>
                  )}
                </div>
                <p className="text-xs text-gray-600 leading-relaxed mb-6">
                  {isVi
                    ? 'Vui lòng yêu cầu họ xóa tài khoản của bạn trước để xác nhận không còn nghĩa vụ tồn đọng (như thanh toán chưa hoàn tất). Sau khi hoàn tất, bạn sẽ có thể xóa hoàn toàn tài khoản.'
                    : 'Please ask them to delete your account first to confirm there are no pending obligations, e.g. unsettled payments. Once completed, you will be able to remove your account completely.'}
                </p>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setDeleteModalOpen(false)}
                    className="bg-[#5046E5] text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-[#4338CA]"
                  >
                    {isVi ? 'Đã hiểu' : 'Understood'}
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <p className="text-xs text-gray-600 mb-6">
                  {isVi
                    ? 'Bạn có chắc chắn muốn xóa vĩnh viễn tài khoản của mình? Hành động này không thể hoàn tác.'
                    : 'Are you sure you want to permanently delete your account? This action cannot be undone.'}
                </p>
                <div className="flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setDeleteModalOpen(false)}
                    className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
                  >
                    {isVi ? 'Hủy' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const resp = await fetch('/api/customer/account/delete', { method: 'POST' })
                        const json = await resp.json()
                        if (!resp.ok) throw new Error(json.error || (isVi ? 'Không thể xóa tài khoản' : 'Failed to delete account'))
                        window.location.href = '/login'
                      } catch (err: unknown) {
                        alert(err instanceof Error ? err.message : (isVi ? 'Không thể xóa tài khoản' : 'Failed to delete account'))
                      }
                    }}
                    className="bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 rounded-lg text-sm font-medium"
                  >
                    {isVi ? 'Xác nhận xóa' : 'Confirm Delete'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
