import type { Metadata } from 'next'
import { HourlyRatesClient } from './hourly-rates-client'

export const metadata: Metadata = {
  title: 'Hourly Roles & Wages | STUVIN Studio',
  description: 'Thiết lập định mức lương theo giờ và hệ số ca trực của nhân viên.',
}

export default function HourlyRatesPage() {
  return <HourlyRatesClient />
}
