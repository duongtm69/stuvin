'use client'

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import {
  DownloadSimple,
  FileCsv,
  FileCode,
  Users,
  Receipt,
  CalendarCheck,
  ChalkboardTeacher,
  ShieldCheck,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'
import { Button } from '@/components/ui/button'

export default function DataExportSettingsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [downloading, setDownloading] = useState<string | null>(null)

  const handleExport = async (entity: string, format: 'csv' | 'json') => {
    const key = `${entity}_${format}`
    try {
      setDownloading(key)
      const res = await fetch(`/api/organization/export?entity=${entity}&format=${format}`)
      if (!res.ok) throw new Error(isEn ? 'Unable to download data' : 'Không thể tải xuống dữ liệu')

      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `stuvin_export_${entity}_${new Date().toISOString().slice(0, 10)}.${format}`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (isEn ? 'Error exporting data' : 'Lỗi khi xuất dữ liệu')
      alert(msg)
    } finally {
      setDownloading(null)
    }
  }

  const exportModules = [
    {
      id: 'customers',
      name: isEn ? 'Customers' : 'Danh sách Khách hàng',
      description: isEn ? 'Full name, email, phone, date of birth, gender, tags, booking status and customer segmentation' : 'Họ tên, email, SĐT, ngày sinh, giới tính, nhãn, trạng thái đặt lịch và phân nhóm khách hàng',
      icon: Users,
    },
    {
      id: 'attendance',
      name: isEn ? 'Attendance Records' : 'Lịch sử Điểm danh',
      description: isEn ? 'Check-in timestamp, class session, present/absent status, instructor notes' : 'Thời gian check-in, lớp học, trạng thái có mặt/vắng, ghi chú giáo viên',
      icon: CalendarCheck,
    },
    {
      id: 'invoices',
      name: isEn ? 'Ledger & Invoices' : 'Hóa đơn & Doanh thu',
      description: isEn ? 'Invoice number, total amount, paid amount, payment method, settlement date' : 'Mã đơn, tổng tiền, số tiền đã trả, phương thức thanh toán, thời gian thanh toán',
      icon: Receipt,
    },
    {
      id: 'classes',
      name: isEn ? 'Class Catalog' : 'Danh mục Lớp học',
      description: isEn ? 'Class name, code, capacity limit, room location, active status' : 'Tên lớp, mã lớp, sức chứa, địa điểm phòng tập, trạng thái mở lớp',
      icon: ChalkboardTeacher,
    },
  ]

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">
      <PageHeader
        title={isEn ? 'Data Export & Portability' : 'Sao lưu & Xuất dữ liệu (Data Export & Portability)'}
        subtitle={isEn ? 'Export your full studio dataset to CSV/Excel or JSON at any time' : 'Toàn quyền sở hữu và xuất dữ liệu studio của bạn sang định dạng CSV/Excel hoặc JSON bất kỳ lúc nào'}
      />

      {/* Security & Ownership Banner */}
      <div className="p-5 bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200/60 dark:border-indigo-800/60 rounded-2xl flex items-start gap-4 text-indigo-900 dark:text-indigo-200">
        <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-xs shrink-0">
          <ShieldCheck size={24} weight="duotone" />
        </div>
        <div className="space-y-1">
          <h4 className="text-sm font-bold">{isEn ? 'Full Data Ownership Guarantee' : 'Cam kết toàn quyền sở hữu dữ liệu (Data Ownership)'}</h4>
          <p className="text-xs text-indigo-700/80 dark:text-indigo-300/80 leading-relaxed">
            {isEn
              ? 'Your studio data belongs 100% to you. CSV exports are embedded with UTF-8 BOM encoding for seamless opening in Microsoft Excel.'
              : 'Dữ liệu của Studio thuộc về bạn 100%. Định dạng CSV đã được nhúng UTF-8 BOM, đảm bảo mở trực tiếp trên Microsoft Excel (tiếng Việt có dấu) mà không bị lỗi font chữ.'}
          </p>
        </div>
      </div>

      {/* Full Studio Backup */}
      <div className="p-6 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <DownloadSimple size={20} className="text-indigo-600" />
            {isEn ? 'Full Studio Snapshot (JSON)' : 'Sao lưu toàn bộ Studio (Full JSON Snapshot)'}
          </h3>
          <p className="text-xs text-zinc-500 mt-1">
            {isEn
              ? 'Bundle all students, customers, schedules, attendance, and financial invoices into a single JSON file.'
              : 'Gói trọn gói toàn bộ học viên, khách hàng, lớp học, điểm danh và hóa đơn trong một file JSON duy nhất.'}
          </p>
        </div>

        <Button
          variant="primary"
          onClick={() => handleExport('all', 'json')}
          disabled={downloading === 'all_json'}
        >
          <FileCode size={16} className="mr-1.5" />
          {downloading === 'all_json' ? (isEn ? 'Exporting JSON...' : 'Đang xuất JSON...') : (isEn ? 'Download Full JSON' : 'Tải Full JSON')}
        </Button>
      </div>

      {/* Modular Exports */}
      <div className="space-y-4">
        <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          {isEn ? 'Module-by-Module Exports (CSV / Excel)' : 'Xuất theo từng phân hệ dữ liệu (CSV / Excel)'}
        </h3>

        <div className="grid grid-cols-1 gap-3">
          {exportModules.map((mod) => {
            const Icon = mod.icon
            const isCsvLoading = downloading === `${mod.id}_csv`
            return (
              <div
                key={mod.id}
                className="p-5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5">
                  <div className="p-2.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-xl">
                    <Icon size={22} weight="duotone" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      {mod.name}
                    </h4>
                    <p className="text-xs text-zinc-500 mt-0.5">{mod.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outlined"
                    size="sm"
                    onClick={() => handleExport(mod.id, 'csv')}
                    disabled={isCsvLoading}
                  >
                    <FileCsv size={16} className="mr-1.5 text-emerald-600" />
                    {isCsvLoading ? (isEn ? 'Generating CSV...' : 'Đang tạo CSV...') : (isEn ? 'Export CSV' : 'Xuất CSV')}
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
