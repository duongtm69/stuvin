'use client'

import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Plus,
  DotsThreeVertical,
  Trash,
  Check,
  X,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

interface CustomFieldItem {
  id: string
  key: string
  label: string
  fieldType: string
  options: string[]
  isRequired: boolean
}

export default function CustomerFieldsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [showAddModal, setShowAddModal] = useState(false)
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null)

  // Form State
  const [fieldName, setFieldName] = useState('')
  const [fieldKey, setFieldKey] = useState('')
  const [fieldType, setFieldType] = useState('TEXT')
  const [isRequired, setIsRequired] = useState(false)
  const [optionsStr, setOptionsStr] = useState('')

  const { data: fieldsRes, isLoading } = useQuery<{
    data: CustomFieldItem[]
  }>({
    queryKey: ['customers-custom-fields'],
    queryFn: async () => {
      const res = await fetch('/api/customers/custom-fields')
      if (!res.ok) return { data: [] }
      return res.json()
    },
  })

  const customFields = fieldsRes?.data || []

  const createMutation = useMutation({
    mutationFn: async (payload: {
      name: string
      key: string
      type: string
      required: boolean
      options?: string[]
    }) => {
      const res = await fetch('/api/customers/custom-fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to create field' : 'Không thể tạo trường thông tin'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers-custom-fields'] })
      setShowAddModal(false)
      setFieldName('')
      setFieldKey('')
      setFieldType('TEXT')
      setIsRequired(false)
      setOptionsStr('')
    },
    onError: (err: Error) => alert(err.message),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/customers/custom-fields/${id}`, { method: 'DELETE' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to delete field' : 'Không thể xóa trường thông tin'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers-custom-fields'] })
      setActiveMenuId(null)
    },
    onError: (err: Error) => alert(err.message),
  })

  const handleNameChange = (val: string) => {
    setFieldName(val)
    if (!fieldKey || fieldKey === fieldName.toLowerCase().replace(/[^a-z0-9]+/g, '_')) {
      setFieldKey(val.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_'))
    }
  }

  const formatTypeLabel = (type: string) => {
    switch (type) {
      case 'TEXT': return isEn ? 'Text' : 'Văn bản'
      case 'NUMBER': return isEn ? 'Number' : 'Số'
      case 'DATE': return isEn ? 'Date' : 'Ngày tháng'
      case 'SINGLE_SELECT':
      case 'SELECT': return isEn ? 'Dropdown' : 'Danh sách chọn 1'
      case 'MULTI_SELECT': return isEn ? 'Multi-Select' : 'Chọn nhiều'
      case 'BOOLEAN':
      case 'CHECKBOX': return isEn ? 'Checkbox' : 'Hộp kiểm'
      default: return type
    }
  }

  return (
    <div className="font-inter space-y-6 max-w-6xl mx-auto pb-12">
      {/* ── Page Header (STUVIN Image 2 Parity) ── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-primary)] font-manrope tracking-tight">
            {isEn ? 'Customer information fields' : 'Trường thông tin khách hàng'}
          </h1>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-2 max-w-3xl leading-relaxed">
            {isEn
              ? 'Create customer information fields that will be associated with each of your customers. This could include customers birthdays, height/weight, personal best, etc. Once you create a information field, you will be able to add its value for each customer in their profile. Customers will also be able to add their own values.'
              : 'Tạo các trường thông tin khách hàng gắn với từng hồ sơ khách hàng (ngày sinh, chiều cao/cân nặng, chỉ số cá nhân, mục tiêu tập luyện,...). Sau khi tạo trường, bạn có thể nhập giá trị cho từng khách hàng hoặc khách hàng tự cập nhật qua hồ sơ.'}
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          icon={<Plus size={16} weight="bold" />}
          onClick={() => setShowAddModal(true)}
          className="shrink-0 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-xl font-semibold shadow-xs"
        >
          {isEn ? 'Add field' : 'Thêm trường'}
        </Button>
      </div>

      {/* ── Main Fields Table Card (STUVIN Image 2 Parity) ── */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-xs overflow-hidden">
        <table className="w-full text-[13px] text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-semibold bg-[var(--bg-surface)]">
              <th className="py-3.5 px-6 font-semibold">{isEn ? 'Label' : 'Nhãn'}</th>
              <th className="py-3.5 px-6 font-semibold">{isEn ? 'Type' : 'Kiểu dữ liệu'}</th>
              <th className="py-3.5 px-6 font-semibold">
                {isEn ? 'Ask at checkout and when creating a customer' : 'Hỏi khi thanh toán & tạo khách hàng'}
              </th>
              <th className="py-3.5 px-6 text-right w-16"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {isLoading ? (
              <tr>
                <td colSpan={4} className="py-12 text-center text-xs text-[var(--text-muted)]">
                  {isEn ? 'Loading information fields...' : 'Đang tải danh sách trường...'}
                </td>
              </tr>
            ) : customFields.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-12 text-center text-xs text-[var(--text-muted)]">
                  {isEn ? 'No customer information fields configured.' : 'Chưa có trường thông tin nào.'}
                </td>
              </tr>
            ) : (
              customFields.map((field) => (
                <tr key={field.id} className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                  <td className="py-3.5 px-6 font-medium text-[var(--text-primary)]">
                    {field.label}
                  </td>
                  <td className="py-3.5 px-6 text-[var(--text-secondary)]">
                    {formatTypeLabel(field.fieldType)}
                  </td>
                  <td className="py-3.5 px-6 text-[var(--text-muted)]">
                    {field.isRequired ? (
                      <Check size={16} weight="bold" className="text-[var(--state-success-text)]" />
                    ) : (
                      <X size={15} weight="bold" className="text-[var(--text-muted)]" />
                    )}
                  </td>
                  <td className="py-3.5 px-6 text-right relative">
                    <button
                      type="button"
                      onClick={() => setActiveMenuId(activeMenuId === field.id ? null : field.id)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
                      title={isEn ? 'Actions' : 'Thao tác'}
                    >
                      <DotsThreeVertical size={18} weight="bold" />
                    </button>

                    {activeMenuId === field.id && (
                      <div className="absolute right-6 top-10 w-36 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-lg py-1 z-30 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(isEn ? `Delete field "${field.label}"?` : `Xác nhận xóa trường "${field.label}"?`)) {
                              deleteMutation.mutate(field.id)
                            }
                          }}
                          className="w-full text-left px-3 py-2 text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] flex items-center gap-2 cursor-pointer font-medium"
                        >
                          <Trash size={14} />
                          <span>{isEn ? 'Delete' : 'Xóa trường'}</span>
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* ── Add Field Modal ── */}
      {showAddModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Add customer information field' : 'Thêm trường thông tin khách hàng'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!fieldName.trim() || !fieldKey.trim()) return
                const opts = optionsStr.split(',').map((s) => s.trim()).filter(Boolean)
                createMutation.mutate({
                  name: fieldName.trim(),
                  key: fieldKey.trim(),
                  type: fieldType,
                  required: isRequired,
                  options: opts,
                })
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="font-semibold block mb-1.5 text-[var(--text-secondary)]">
                  {isEn ? 'Field label *' : 'Tên trường hiển thị *'}
                </label>
                <input
                  required
                  placeholder={isEn ? 'e.g. Birthday, Fitness Goal' : 'VD: Ngày sinh, Mục tiêu rèn luyện'}
                  value={fieldName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1.5 text-[var(--text-secondary)]">
                  {isEn ? 'Field key *' : 'Mã thuộc tính *'}
                </label>
                <input
                  required
                  placeholder={isEn ? 'e.g. birthday, personal_best' : 'VD: ngay_sinh, chi_so_ca_nhan'}
                  value={fieldKey}
                  onChange={(e) => setFieldKey(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1.5 text-[var(--text-secondary)]">
                  {isEn ? 'Data type *' : 'Kiểu dữ liệu *'}
                </label>
                <select
                  value={fieldType}
                  onChange={(e) => setFieldType(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
                >
                  <option value="TEXT">{isEn ? 'Text' : 'Văn bản'}</option>
                  <option value="NUMBER">{isEn ? 'Number' : 'Số'}</option>
                  <option value="DATE">{isEn ? 'Date' : 'Ngày tháng'}</option>
                  <option value="SINGLE_SELECT">{isEn ? 'Dropdown (Single select)' : 'Danh sách chọn (Chọn 1)'}</option>
                  <option value="MULTI_SELECT">{isEn ? 'Multi-Select' : 'Chọn nhiều'}</option>
                  <option value="BOOLEAN">{isEn ? 'Checkbox (Yes / No)' : 'Hộp kiểm (Có / Không)'}</option>
                </select>
              </div>

              {(fieldType === 'SINGLE_SELECT' || fieldType === 'MULTI_SELECT') && (
                <div>
                  <label className="font-semibold block mb-1.5 text-[var(--text-secondary)]">
                    {isEn ? 'Options (comma separated)' : 'Các tùy chọn (phân cách bằng dấu phẩy)'}
                  </label>
                  <input
                    placeholder={isEn ? 'e.g. Beginner, Intermediate, Advanced' : 'VD: Người mới, Trung bình, Nâng cao'}
                    value={optionsStr}
                    onChange={(e) => setOptionsStr(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
                  />
                </div>
              )}

              <label className="flex items-center gap-2.5 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={isRequired}
                  onChange={(e) => setIsRequired(e.target.checked)}
                  className="rounded text-[var(--brand-primary)] w-4 h-4"
                />
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {isEn
                    ? 'Ask at checkout and when creating a customer'
                    : 'Yêu cầu khi thanh toán và khi tạo mới khách hàng'}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-strong)] text-[var(--text-secondary)] font-semibold cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="px-5 py-2 rounded-xl bg-[#4F46E5] text-white font-bold cursor-pointer hover:bg-[#4338CA] disabled:opacity-50"
                >
                  {createMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save field' : 'Lưu trường')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
