import type { Metadata } from 'next'
import { HoursClient } from './hours-client'

export const metadata: Metadata = {
  title: 'Staff Timesheets | STUVIN Studio',
  description: 'Nhật ký giờ làm việc, chấm công và ca trực của đội ngũ nhân sự studio.',
}

export default function StaffHoursPage() {
  return <HoursClient />
}
