import type { Metadata, Viewport } from 'next'
import { manrope, inter } from '../lib/fonts'
import './globals.css'
import '@/lib/env'
import { NextIntlClientProvider } from 'next-intl'
import { getMessages, getLocale } from 'next-intl/server'
import { ThemeProvider } from '@/components/theme-provider'
import { PwaRegister } from '@/components/pwa-register'
import { TawkChat } from '@/components/support/tawk-chat'
import { StuvinQueryProvider } from '@/lib/query-client'
import { LocaleAutoDetector } from '@/components/i18n/locale-auto-detector'
import { registerAuditSubscriber } from '@stuvin/events'
import { prisma } from '@stuvin/db'

// Khởi tạo Event Bus subscribers — chỉ chạy 1 lần khi module được load
// Phải ở module scope để Next.js không reset mỗi request
if (typeof registerAuditSubscriber === 'function') {
  registerAuditSubscriber(prisma as unknown as Parameters<typeof registerAuditSubscriber>[0])
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isEn = locale === 'en'

  return {
    title: {
      default: isEn ? 'STUVIN — Studio Management' : 'STUVIN — Quản lý Studio',
      template: '%s | STUVIN',
    },
    description: isEn
      ? 'Smart studio management platform — Classes, members, instructors, and finance in one product.'
      : 'Nền tảng quản lý studio thông minh — Lịch học, học viên, giáo viên, tài chính trong một sản phẩm.',
    metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:4000'),
    manifest: '/manifest.webmanifest',
    appleWebApp: {
      capable: true,
      statusBarStyle: 'default',
      title: 'STUVIN',
    },
    icons: {
      icon: [
        { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { url: '/logo-icon.png', type: 'image/png' },
        { url: '/favicon.ico', type: 'image/x-icon' },
      ],
      shortcut: '/logo-icon.png',
      apple: '/icon-192.png',
    },
  }
}

export const viewport: Viewport = {
  themeColor: '#4F46E5',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const locale = await getLocale()
  const messages = await getMessages()

  return (
    <html lang={locale} className={`${manrope.variable} ${inter.variable}`} suppressHydrationWarning>
      <body className="font-inter antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <LocaleAutoDetector />
          <ThemeProvider>
            <StuvinQueryProvider>
              {children}
              <PwaRegister />
              <TawkChat />
            </StuvinQueryProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
