'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  House,
  CalendarCheck,
  QrCode,
  CreditCard,
  Bell,
  X,
  CheckCircle,
  Sparkle,
} from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'

export function MobileCustomerAppShell() {
  const pathname = usePathname()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [showQR, setShowQR] = useState(false)

  const { data: memberData } = useQuery({
    queryKey: ['customer-memberships'],
    queryFn: async () => {
      const res = await fetch('/api/customer/memberships')
      return res.json()
    },
  })

  const activePass = memberData?.activeMemberships?.[0]

  return (
    <>
      {/* Mobile Bottom Navigation Bar (Visible on mobile/tablet screens) */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-slate-900/95 backdrop-blur-xl border-t border-slate-800 px-2 py-2 flex items-center justify-around shadow-2xl">
        <Link
          href="/customer/dashboard"
          className={`flex flex-col items-center gap-1 py-1 px-2 rounded-xl text-[10px] font-semibold transition-colors ${
            pathname === '/customer/dashboard' ? 'text-teal-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <House size={20} weight={pathname === '/customer/dashboard' ? 'fill' : 'regular'} />
          <span>{isVi ? 'Tổng quan' : 'Home'}</span>
        </Link>

        <Link
          href="/customer/classes"
          className={`flex flex-col items-center gap-1 py-1 px-2 rounded-xl text-[10px] font-semibold transition-colors ${
            pathname === '/customer/classes' ? 'text-teal-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <CalendarCheck size={20} weight={pathname === '/customer/classes' ? 'fill' : 'regular'} />
          <span>{isVi ? 'Đặt lớp' : 'Classes'}</span>
        </Link>

        {/* Center Floating QR Pass Button */}
        <button
          onClick={() => setShowQR(true)}
          className="-mt-5 w-12 h-12 rounded-full bg-teal-500 hover:bg-teal-400 text-slate-950 flex items-center justify-center shadow-lg shadow-teal-500/30 font-bold transition-transform active:scale-95"
          title={isVi ? 'Mã QR Check-in' : 'Check-in QR Code'}
        >
          <QrCode size={24} weight="bold" />
        </button>

        <Link
          href="/customer/memberships"
          className={`flex flex-col items-center gap-1 py-1 px-2 rounded-xl text-[10px] font-semibold transition-colors ${
            pathname === '/customer/memberships' ? 'text-teal-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <CreditCard size={20} weight={pathname === '/customer/memberships' ? 'fill' : 'regular'} />
          <span>{isVi ? 'Thẻ & Ví' : 'Passes'}</span>
        </Link>

        <Link
          href="/customer/profile"
          className={`flex flex-col items-center gap-1 py-1 px-2 rounded-xl text-[10px] font-semibold transition-colors ${
            pathname === '/customer/profile' ? 'text-teal-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Bell size={20} weight={pathname === '/customer/profile' ? 'fill' : 'regular'} />
          <span>{isVi ? 'Hồ sơ' : 'Profile'}</span>
        </Link>
      </div>

      {/* Dynamic QR Check-in Modal */}
      {showQR && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="relative w-full max-w-sm rounded-3xl bg-slate-900 border border-teal-500/40 p-6 text-center space-y-5 shadow-2xl shadow-teal-500/10">
            <button
              onClick={() => setShowQR(false)}
              className="absolute top-4 right-4 p-2 rounded-full bg-slate-800 text-slate-400 hover:text-white"
            >
              <X size={16} />
            </button>

            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-500/15 text-teal-300 text-[11px] font-bold">
                <Sparkle size={13} weight="fill" />
                <span>{isVi ? 'Mã Hội Viên STUVIN Pass' : 'STUVIN Member Pass'}</span>
              </div>
              <h3 className="text-lg font-extrabold text-white mt-1">
                {isVi ? 'Check-in Tại Quầy Kiosk' : 'Kiosk Check-in'}
              </h3>
              <p className="text-xs text-slate-400">
                {isVi
                  ? 'Đưa mã QR này vào camera máy quét check-in trước giờ học 10 phút.'
                  : 'Scan this QR code at the kiosk camera 10 minutes before class.'}
              </p>
            </div>

            {/* QR Visual */}
            <div className="p-4 rounded-2xl bg-white mx-auto w-48 h-48 flex items-center justify-center shadow-inner">
              <QrCode size={160} className="text-slate-950" weight="bold" />
            </div>

            <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700/80 text-left flex items-center justify-between text-xs">
              <div>
                <p className="text-slate-400 text-[10px]">{isVi ? 'Gói tập đang dùng' : 'Active pass'}</p>
                <p className="font-bold text-white truncate">
                  {activePass?.name || (isVi ? 'Gói Hội Viên Tiêu Chuẩn' : 'Standard Membership')}
                </p>
              </div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold text-[11px]">
                  <CheckCircle size={13} weight="fill" />
                  <span>{isVi ? 'Sẵn sàng' : 'Ready'}</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
