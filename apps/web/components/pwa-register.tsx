'use client'

import React, { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'

interface PwaRegisterProps {
  featurePwaEnabled?: boolean
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface CustomNavigator extends Navigator {
  standalone?: boolean
}

export function PwaRegister({ featurePwaEnabled = true }: PwaRegisterProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [showIosPrompt, setShowIosPrompt] = useState<boolean>(false)
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [showInstallBanner, setShowInstallBanner] = useState<boolean>(false)

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return
    }

    // In development mode, ensure Service Worker is unregistered and caches are cleared
    // so it cannot cause stale UI or cached chunks during local testing.
    if (process.env.NODE_ENV === 'development' || !featurePwaEnabled) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          registration.unregister()
        }
      })
      if ('caches' in window) {
        caches.keys().then((keys) => {
          for (const key of keys) {
            caches.delete(key)
          }
        })
      }
      return
    }

    // Register Service Worker when feature is enabled
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        // Listen for updates
        registration.addEventListener('updatefound', () => {
          const installingWorker = registration.installing
          if (installingWorker) {
            installingWorker.addEventListener('statechange', () => {
              if (
                installingWorker.state === 'installed' &&
                navigator.serviceWorker.controller &&
                process.env.NODE_ENV === 'development'
              ) {
                console.log('[STUVIN PWA] New version available')
              }
            })
          }
        })
      })
      .catch((err) => {
        console.warn('[STUVIN PWA] Service Worker registration failed:', err)
      })

    // Listen for beforeinstallprompt (Chromium / Android)
    function handleBeforeInstallPrompt(e: Event) {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
      setShowInstallBanner(true)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)

    // Detect iOS Safari (not in standalone mode)
    const ua = window.navigator.userAgent.toLowerCase()
    const isIos = /iphone|ipad|ipod/.test(ua)
    const customNav = window.navigator as CustomNavigator
    const isStandalone =
      customNav.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches

    if (isIos && !isStandalone) {
      // Check if user previously dismissed prompt
      const dismissed = sessionStorage.getItem('stuvin_pwa_ios_dismissed')
      if (!dismissed) {
        setShowIosPrompt(true)
      }
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    }
  }, [featurePwaEnabled])

  async function handleInstallClick() {
    if (!deferredPrompt) return
    deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    if (outcome === 'accepted' && process.env.NODE_ENV === 'development') {
      console.log('[STUVIN PWA] User accepted installation')
    }
    setDeferredPrompt(null)
    setShowInstallBanner(false)
  }

  function dismissIosPrompt() {
    sessionStorage.setItem('stuvin_pwa_ios_dismissed', 'true')
    setShowIosPrompt(false)
  }

  return (
    <>
      {/* Chromium / Android Install Banner */}
      {showInstallBanner && (
        <aside
          aria-label={isVi ? 'Cài đặt ứng dụng STUVIN' : 'Install STUVIN App'}
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl shadow-xl flex items-center justify-between gap-3 text-sm animate-fade-in"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shrink-0 font-bold">
              S
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {isVi ? 'Cài đặt ứng dụng STUVIN' : 'Install STUVIN App'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {isVi ? 'Trải nghiệm mượt mà hơn trên di động' : 'Faster, smoother mobile experience'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleInstallClick}
              className="px-3 py-2 min-h-[44px] min-w-[44px] bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors"
            >
              {isVi ? 'Cài đặt' : 'Install'}
            </button>
            <button
              type="button"
              onClick={() => setShowInstallBanner(false)}
              className="p-2 min-h-[44px] min-w-[44px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              aria-label={isVi ? 'Đóng thông báo' : 'Dismiss banner'}
            >
              ✕
            </button>
          </div>
        </aside>
      )}

      {/* iOS Safari "Add to Home Screen" Instructional Modal/Banner */}
      {showIosPrompt && (
        <aside
          aria-label={isVi ? 'Thêm vào Màn hình chính trên iOS' : 'Add to Home Screen on iOS'}
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-md z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl shadow-xl text-sm"
        >
          <div className="flex items-start justify-between gap-3 mb-2">
            <div className="flex items-center gap-2">
              <span className="text-lg" role="img" aria-label="iPhone icon">📱</span>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {isVi ? 'Thêm STUVIN vào Màn hình chính' : 'Add STUVIN to Home Screen'}
              </p>
            </div>
            <button
              type="button"
              onClick={dismissIosPrompt}
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label={isVi ? 'Đóng hướng dẫn' : 'Dismiss instructions'}
            >
              ✕
            </button>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mb-3 leading-relaxed">
            {isVi ? (
              <>
                Để truy cập nhanh ứng dụng trên iOS: Nhấn biểu tượng <strong className="text-slate-800 dark:text-slate-200">Chia sẻ</strong> (biểu tượng mũi tên hướng lên) ở thanh dưới cùng Safari, sau đó chọn <strong className="text-slate-800 dark:text-slate-200">&ldquo;Thêm vào MH chính&rdquo;</strong>.
              </>
            ) : (
              <>
                For quick access on iOS: tap the <strong className="text-slate-800 dark:text-slate-200">Share</strong> button at the bottom of Safari, then select <strong className="text-slate-800 dark:text-slate-200">&ldquo;Add to Home Screen&rdquo;</strong>.
              </>
            )}
          </p>
          <button
            type="button"
            onClick={dismissIosPrompt}
            className="w-full py-2 min-h-[44px] text-center text-xs font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
          >
            {isVi ? 'Đã hiểu' : 'Got it'}
          </button>
        </aside>
      )}
    </>
  )
}
