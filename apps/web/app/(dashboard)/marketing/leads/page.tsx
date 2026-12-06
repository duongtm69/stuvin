import { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { PageHeader } from '@/components/ui/shared'
import { LeadBoardClient } from './lead-board-client'

export const metadata: Metadata = {
  title: 'Leads & Pipeline | STUVIN',
  description: 'Manage sales pipelines, nurture prospective students, and convert leads into members.',
}

export default async function LeadsPage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title={isVi ? 'Khách tiềm năng & Phễu tư vấn (CRM)' : 'Leads & Sales Pipeline (CRM)'}
        subtitle={
          isVi
            ? 'Theo dõi các giai đoạn chuyển đổi, tiếp nhận thông tin và chăm sóc học viên tiềm năng'
            : 'Track conversion stages, capture inquiries, and nurture prospective students'
        }
      />
      <LeadBoardClient />
    </div>
  )
}

