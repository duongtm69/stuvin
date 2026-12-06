import type { Metadata } from 'next'
import { PayRatesClient } from './pay-rates-client'

export const metadata: Metadata = {
  title: 'Teacher Pay Rates | STUVIN Studio',
  description: 'Cấu hình mức thù lao, phụ cấp sĩ số và lương cứng tối thiểu của giáo viên.',
}

export default function TeacherPayRatesPage() {
  return <PayRatesClient />
}
