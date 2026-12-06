'use client'

import React, { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'

export default function OfflinePage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [isOnline, setIsOnline] = useState<boolean>(false)
  const [isRetrying, setIsRetrying] = useState<boolean>(false)

  useEffect(() => {
    if (typeof navigator !== 'undefined') {
      setIsOnline(navigator.onLine)
    }
    function handleOnline() {
      setIsOnline(true)
    }
    function handleOffline() {
      setIsOnline(false)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  function handleRetry() {
    setIsRetrying(true)
    if (typeof window !== 'undefined') {
      window.location.reload()
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md mx-auto bg-white dark:bg-slate-900 rounded-2xl p-6 sm:p-8 shadow-sm border border-slate-200 dark:border-slate-800 text-center">
        {/* Offline Status Badge */}
        <div className="w-16 h-16 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 rounded-full flex items-center justify-center mx-auto mb-5">
          <svg
            className="w-8 h-8"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M18.364 5.636a9 9 0 010 12.728m0 0l-2.829-2.828m2.829 2.828L3 3m5.636 5.636a9 9 0 0112.728 0M12 12v.01M8.464 15.536a5 5 0 007.072 0M6 18L18 6"
            />
          </svg>
        </div>

        <h1 className="text-xl sm:text-2xl font-bold tracking-tight mb-2">
          {isVi ? 'Bạn đang ngoại tuyến' : 'You are offline'}
        </h1>

        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mb-6 leading-relaxed">
          {isVi
            ? 'Không thể kết nối đến máy chủ STUVIN. Vui lòng kiểm tra lại đường truyền internet của bạn.'
            : 'Unable to connect to STUVIN servers. Please check your internet connection.'}
        </p>

        {isOnline && (
          <div className="mb-4 p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-emerald-800 dark:text-emerald-300 text-sm font-medium animate-pulse">
            {isVi ? 'Đã phát hiện kết nối mạng! Nhấn thử lại để tiếp tục.' : 'Connection detected! Click retry to continue.'}
          </div>
        )}

        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={handleRetry}
            disabled={isRetrying}
            className="w-full inline-flex items-center justify-center px-4 py-3 min-h-[44px] min-w-[44px] rounded-xl font-semibold text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:opacity-50 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
          >
            {isRetrying ? (
              <span className="inline-flex items-center gap-2">
                <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                {isVi ? 'Đang kết nối lại...' : 'Reconnecting...'}
              </span>
            ) : (
              isVi ? 'Thử lại kết nối' : 'Retry connection'
            )}
          </button>

          <a
            href="/portal"
            className="w-full inline-flex items-center justify-center px-4 py-3 min-h-[44px] min-w-[44px] rounded-xl font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors text-sm"
          >
            {isVi ? 'Quay về Cổng học viên' : 'Back to Student Portal'}
          </a>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-400 dark:text-slate-500">
          {isVi
            ? 'Chế độ an toàn ngoại tuyến — Không lưu trữ dữ liệu cá nhân cục bộ'
            : 'Safe offline mode — No personal data is stored locally'}
        </div>
      </div>
    </main>
  )
}
