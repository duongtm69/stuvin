'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocale } from 'next-intl'

export function AccountTwoFactorDialog({ mode, onClose, onChanged }: {
  mode: 'setup' | 'disable'
  onClose: () => void
  onChanged: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const dialog = useRef<HTMLDialogElement>(null)
  const inFlight = useRef(false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [secret, setSecret] = useState('')
  const [backupCodes, setBackupCodes] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [complete, setComplete] = useState(false)
  const [saved, setSaved] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      const action = mode === 'disable' ? 'disable' : secret ? 'verify' : 'setup'
      const response = await fetch(`/api/me/2fa/${action}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(action === 'verify' ? { code } : { password }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? (isVi ? 'Không thể cập nhật xác thực hai bước.' : 'Unable to update two-step verification.'))
      setPassword('')
      if (action === 'setup') {
        setSecret(body.data.secret)
        setBackupCodes(body.data.backupCodes)
      } else {
        setSecret('')
        setCode('')
        setComplete(true)
        onChanged()
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (isVi ? 'Không thể cập nhật xác thực hai bước.' : 'Unable to update two-step verification.'))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  const inputClass = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900'
  return (
    <dialog ref={dialog} aria-labelledby="two-factor-title" className="w-full max-w-md rounded-xl border border-gray-200 p-6 shadow-xl backdrop:bg-black/40" onCancel={event => {
      if (busy || (complete && mode === 'setup' && !saved)) event.preventDefault()
      else onClose()
    }}>
      <h3 id="two-factor-title" className="mb-4 text-base font-semibold text-gray-900">
        {mode === 'disable'
          ? (isVi ? 'Tắt xác thực hai bước' : 'Disable two-step verification')
          : (isVi ? 'Thiết lập xác thực hai bước' : 'Set up two-step verification')}
      </h3>
      {complete ? (
        <div className="space-y-4">
          <p role="status" className="text-sm text-gray-700">
            {mode === 'disable'
              ? (isVi ? 'Đã tắt xác thực hai bước.' : 'Two-step verification is disabled.')
              : (isVi ? 'Đã bật xác thực hai bước. Hãy lưu mã dự phòng trước khi đóng cửa sổ này.' : 'Two-step verification is enabled. Save your backup codes before closing this window.')}
          </p>
          {mode === 'setup' && <>
            <BackupCodes codes={backupCodes} isVi={isVi} />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={saved} onChange={event => setSaved(event.target.checked)} />
              {isVi ? 'Tôi đã lưu các mã này ở nơi an toàn.' : 'I have saved these codes securely.'}
            </label>
          </>}
          <button type="button" disabled={mode === 'setup' && !saved} onClick={onClose} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50">
            {isVi ? 'Hoàn tất' : 'Done'}
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {secret ? <>
            <p className="text-sm text-gray-600">
              {isVi
                ? 'Nhập khóa thiết lập này vào ứng dụng xác thực của bạn, sau đó nhập mã 6 chữ số. Phiên thiết lập hết hạn sau 15 phút.'
                : 'Enter this setup key in your authenticator app, then enter its 6-digit code. Setup expires after 15 minutes.'}
            </p>
            <code className="block break-all rounded-lg bg-gray-50 p-3 font-mono text-sm text-indigo-900 select-all">{secret}</code>
            <label className="block text-sm text-gray-700">
              {isVi ? 'Mã xác thực' : 'Authenticator code'}
              <input autoFocus autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))} className={inputClass} />
            </label>
          </> : <>
            <p className="text-sm text-gray-600">
              {mode === 'disable'
                ? (isVi ? 'Xác nhận mật khẩu hiện tại. Các phiên đăng nhập hiện có sẽ bị đăng xuất khi bạn tắt xác thực hai bước.' : 'Confirm your current password. Existing sessions will be signed out when you disable two-step verification.')
                : (isVi ? 'Xác nhận mật khẩu hiện tại để tạo khóa ứng dụng xác thực.' : 'Confirm your current password to create an authenticator key.')}
            </p>
            <label className="block text-sm text-gray-700">
              {isVi ? 'Mật khẩu hiện tại' : 'Current password'}
              <input autoFocus autoComplete="current-password" type="password" required maxLength={1024} value={password} onChange={event => setPassword(event.target.value)} className={inputClass} />
            </label>
          </>}
          {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm">
              {isVi ? 'Hủy' : 'Cancel'}
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50">
              {busy
                ? (isVi ? 'Đang xác minh…' : 'Verifying…')
                : mode === 'disable'
                  ? (isVi ? 'Tắt 2FA' : 'Disable 2FA')
                  : secret
                    ? (isVi ? 'Xác minh & bật' : 'Verify & enable')
                    : (isVi ? 'Tiếp tục' : 'Continue')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}

function BackupCodes({ codes, isVi }: { codes: string[]; isVi: boolean }) {
  return (
    <div>
      <p className="mb-2 text-sm text-gray-600">
        {isVi
          ? 'Mỗi mã chỉ được dùng một lần nếu bạn mất quyền truy cập ứng dụng xác thực. Các mã này sẽ không hiển thị lại.'
          : 'Each code can be used once if you lose access to your authenticator. These codes will not be shown again.'}
      </p>
      <div className="grid grid-cols-2 gap-2 rounded-lg bg-gray-50 p-3">
        {codes.map(code => <code key={code} className="select-all text-sm">{code}</code>)}
      </div>
    </div>
  )
}
