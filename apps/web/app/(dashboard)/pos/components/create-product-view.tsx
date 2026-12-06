'use client'

import React, { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Plus,
  X,
  CaretDown,
  Info,
  UploadSimple,
  SpinnerGap,
} from '@phosphor-icons/react'

interface LocationRecord {
  id: string
  name: string
  address?: string
}

interface CreateProductViewProps {
  onBack?: () => void
  onSuccess?: () => void
  isEn?: boolean
}

export function CreateProductView({ onBack, onSuccess, isEn = true }: CreateProductViewProps) {
  const router = useRouter()
  const queryClient = useQueryClient()

  // ── 1. Basic Information ──────────────────────────────────────────────
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [isUploadingImage, setIsUploadingImage] = useState(false)
  const [imageUploadError, setImageUploadError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Categories
  const [categories, setCategories] = useState<string[]>([
    'Merchandise',
    'Apparel',
    'Equipment',
    'Supplements',
    'Accessories',
    'Beverages',
    'Snacks',
    'Other',
  ])
  const [selectedCategory, setSelectedCategory] = useState('Merchandise')
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false)
  const [newCategoryInput, setNewCategoryInput] = useState('')

  // Toggles
  const [displayInOnlineStore, setDisplayInOnlineStore] = useState(false)
  const [allowShipping, setAllowShipping] = useState(false)

  // ── 2. Pricing ────────────────────────────────────────────────────────
  const [retailPrice, setRetailPrice] = useState<string>('')
  const [wholesalePrice, setWholesalePrice] = useState<string>('')
  const [taxRates, setTaxRates] = useState<Array<{ label: string; value: number }>>([
    { label: 'No tax (0%)', value: 0 },
    { label: 'Standard VAT (8%)', value: 8 },
    { label: 'Standard VAT (10%)', value: 10 },
  ])
  const [selectedTaxRate, setSelectedTaxRate] = useState<number>(0)
  const [showAddTaxModal, setShowAddTaxModal] = useState(false)
  const [newTaxRateInput, setNewTaxRateInput] = useState('')
  const [newTaxLabelInput, setNewTaxLabelInput] = useState('')

  // ── 3. Inventory ──────────────────────────────────────────────────────
  const [manageInventoryPerLocation, setManageInventoryPerLocation] = useState(false)

  // Fetch real locations from DB
  const { data: locationsData = [] } = useQuery<LocationRecord[]>({
    queryKey: ['pos-locations'],
    queryFn: async () => {
      const res = await fetch('/api/locations')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data || []) as LocationRecord[]
    },
    staleTime: 60000,
  })

  const [selectedLocationId, setSelectedLocationId] = useState<string>('')
  useEffect(() => {
    if (locationsData.length > 0 && !selectedLocationId) {
      setSelectedLocationId(locationsData[0]?.id ?? '')
    }
  }, [locationsData, selectedLocationId])

  // Suppliers
  const [suppliers, setSuppliers] = useState<string[]>([
    'Brand',
    'In-house Studio',
    'Nike',
    'Lululemon',
    'Alo Yoga',
    'Manduka',
  ])
  const [selectedSupplier, setSelectedSupplier] = useState<string>('Brand')
  const [showAddSupplierModal, setShowAddSupplierModal] = useState(false)
  const [newSupplierInput, setNewSupplierInput] = useState('')

  // SKU & Barcode
  const [sku, setSku] = useState('')
  const [barcode, setBarcode] = useState('')
  const [unitsInStock, setUnitsInStock] = useState<string>('')

  // ── 4. Tags ───────────────────────────────────────────────────────────
  const [availableTags, setAvailableTags] = useState<string[]>([
    'Apparel',
    'Equipment',
    'Summer',
    'Bestseller',
    'Featured',
    'New Arrival',
  ])
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [tagSelectValue, setTagSelectValue] = useState('')
  const [showAddTagModal, setShowAddTagModal] = useState(false)
  const [newTagInput, setNewTagInput] = useState('')

  // Status & Submission feedback
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const categoryLabel = (cat: string) => {
    if (isEn) return cat
    const map: Record<string, string> = {
      Merchandise: 'Đồ lưu niệm',
      Apparel: 'Trang phục',
      Equipment: 'Dụng cụ tập',
      Supplements: 'Thực phẩm bổ sung',
      Accessories: 'Phụ kiện',
      Beverages: 'Đồ uống',
      Snacks: 'Đồ ăn nhẹ',
      Other: 'Khác',
    }
    return map[cat] ?? cat
  }

  const taxRateLabel = (tr: { label: string; value: number }) => {
    if (isEn) return tr.label
    if (tr.label === 'No tax (0%)') return 'Không thuế (0%)'
    if (tr.label === 'Standard VAT (8%)') return 'Thuế GTGT (8%)'
    if (tr.label === 'Standard VAT (10%)') return 'Thuế GTGT (10%)'
    return tr.label
  }

  const supplierLabel = (s: string) => {
    if (isEn) return s
    if (s === 'Brand') return 'Thương hiệu studio'
    if (s === 'In-house Studio') return 'Nội bộ studio'
    return s
  }

  const tagLabel = (t: string) => {
    if (isEn) return t
    const map: Record<string, string> = {
      Apparel: 'Trang phục',
      Equipment: 'Dụng cụ tập',
      Summer: 'Mùa hè',
      Bestseller: 'Bán chạy',
      Featured: 'Nổi bật',
      'New Arrival': 'Hàng mới về',
    }
    return map[t] ?? t
  }

  // ── Auto-generation helpers ───────────────────────────────────────────
  const handleAutoGenerateSku = () => {
    const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    let res = ''
    for (let i = 0; i < 12; i++) {
      res += chars.charAt(Math.floor(Math.random() * chars.length))
    }
    setSku(res)
  }

  const handleAutoGenerateBarcode = () => {
    let code = '893'
    for (let i = 0; i < 9; i++) {
      code += Math.floor(Math.random() * 10).toString()
    }
    let sum = 0
    for (let i = 0; i < 12; i++) {
      sum += parseInt(code[i]!, 10) * (i % 2 === 0 ? 1 : 3)
    }
    const check = (10 - (sum % 10)) % 10
    setBarcode(code + check)
  }

  // ── Image Upload handler ──────────────────────────────────────────────
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    await uploadImageFile(file)
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    await uploadImageFile(file)
  }

  const uploadImageFile = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      setImageUploadError(isEn ? 'File size exceeds 10 MB limit' : 'File vượt quá kích thước 10 MB')
      return
    }

    try {
      setIsUploadingImage(true)
      setImageUploadError(null)

      const formData = new FormData()
      formData.append('file', file)

      const res = await fetch('/api/inventory/images/upload', {
        method: 'POST',
        body: formData,
      })

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || (isEn ? 'Failed to upload image' : 'Tải ảnh lên thất bại'))
      }

      const json = await res.json()
      setImageUrl(json.url)
    } catch (err: unknown) {
      setImageUploadError(err instanceof Error ? err.message : (isEn ? 'Upload failed' : 'Tải ảnh lên thất bại'))
    } finally {
      setIsUploadingImage(false)
    }
  }

  // ── Add to tag selection ──────────────────────────────────────────────
  const handleAddTagFromSelect = (val: string) => {
    if (!val) return
    if (!selectedTags.includes(val)) {
      setSelectedTags([...selectedTags, val])
    }
    setTagSelectValue('')
  }

  const handleRemoveTag = (tagToRemove: string) => {
    setSelectedTags(selectedTags.filter((t) => t !== tagToRemove))
  }

  // ── Form submission ───────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    if (!name.trim()) {
      setFormError(isEn ? 'Please provide a product name' : 'Vui lòng nhập tên sản phẩm')
      return
    }

    const targetLocationId = selectedLocationId || locationsData[0]?.id
    if (!targetLocationId) {
      setFormError(isEn ? 'Please create at least one location in Studio settings first' : 'Vui lòng thiết lập ít nhất một cơ sở/chi nhánh trước')
      return
    }

    const generatedOrEnteredSku = sku.trim() || `SKU-${Date.now().toString(36).toUpperCase()}`
    const parsedRetail = parseFloat(retailPrice.replace(/,/g, '')) || 0
    const parsedCost = parseFloat(wholesalePrice.replace(/,/g, '')) || 0
    const parsedStock = parseInt(unitsInStock, 10) || 0

    try {
      setIsSubmitting(true)

      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        locationId: targetLocationId,
        sku: generatedOrEnteredSku,
        barcode: barcode.trim() || undefined,
        unit: 'cái',
        retailPrice: parsedRetail,
        costPrice: parsedCost,
        initialStock: parsedStock,
        imageUrl: imageUrl || undefined,
        category: selectedCategory,
        displayInOnlineStore,
        allowShipping,
        taxRate: selectedTaxRate,
        manageInventoryPerLocation,
        supplier: selectedSupplier,
        tags: selectedTags,
      }

      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        const errorJson = await res.json().catch(() => ({}))
        throw new Error(errorJson.error || errorJson.message || (isEn ? 'Failed to create product' : 'Không thể tạo sản phẩm'))
      }

      // Invalidate queries so POS and inventory lists update immediately
      await queryClient.invalidateQueries({ queryKey: ['pos-inventory'] })

      if (onSuccess) {
        onSuccess()
      } else {
        router.push('/pos')
      }
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : (isEn ? 'Error creating product' : 'Đã xảy ra lỗi khi tạo sản phẩm'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    if (onBack) {
      onBack()
    } else {
      router.push('/pos')
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-surface-muted)] py-6 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* ── Top Header: Back Arrow + Title ── */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleCancel}
            className="p-2 -ml-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
            title={isEn ? 'Back to POS' : 'Quay lại POS'}
          >
            <ArrowLeft size={20} weight="bold" />
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight font-manrope">
            {isEn ? 'Create new product' : 'Tạo sản phẩm mới'}
          </h1>
        </div>

        {formError && (
          <div className="p-4 rounded-xl bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] text-[var(--state-danger-text)] text-xs sm:text-sm font-medium animate-in fade-in">
            {formError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* ── CARD 1: Basic Information ── */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-5">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {isEn ? 'Basic information' : 'Thông tin cơ bản'}
            </h2>

            {/* Name */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                {isEn ? 'Name' : 'Tên sản phẩm'} <span className="text-[var(--state-danger-text)]">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isEn ? 'Custom hat' : 'VD: Nón lưỡi trai studio'}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] text-[var(--text-primary)]"
              />
            </div>

            {/* Description */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                {isEn ? 'Description' : 'Mô tả'}
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={isEn ? 'Add a product description...' : 'Nhập mô tả sản phẩm...'}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] resize-y text-[var(--text-primary)]"
              />
            </div>

            {/* Product image */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                {isEn ? 'Product image' : 'Hình ảnh sản phẩm'}
              </label>

              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept="image/*"
                className="hidden"
              />

              {imageUrl ? (
                <div className="relative inline-block border border-[var(--border-default)] rounded-xl overflow-hidden bg-[var(--bg-surface-muted)] p-2 group">
                  <img
                    src={imageUrl}
                    alt="Product preview"
                    className="w-36 h-36 object-cover rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setImageUrl(null)}
                    className="absolute top-3 right-3 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 transition cursor-pointer"
                    title={isEn ? 'Remove image' : 'Xóa ảnh'}
                  >
                    <X size={14} weight="bold" />
                  </button>
                </div>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  className="border border-dashed border-[var(--border-strong)] rounded-xl p-8 text-center bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] transition cursor-pointer flex flex-col items-center justify-center gap-2 group"
                >
                  {isUploadingImage ? (
                    <div className="flex items-center gap-2 text-xs font-medium text-[var(--brand-text)]">
                      <SpinnerGap size={18} className="animate-spin" />
                      <span>{isEn ? 'Uploading image...' : 'Đang tải ảnh lên...'}</span>
                    </div>
                  ) : (
                    <>
                      <div className="p-2.5 rounded-full bg-[var(--bg-surface-muted)] text-[var(--text-muted)] group-hover:bg-[var(--brand-surface)] group-hover:text-[var(--brand-text)] transition">
                        <UploadSimple size={20} />
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">
                        {isEn
                          ? "Drag 'n' drop some file here, or click to select file (10 MB limit per file)"
                          : "Kéo thả file vào đây, hoặc nhấn để chọn file (tối đa 10 MB mỗi file)"}
                      </p>
                    </>
                  )}
                </div>
              )}

              {imageUploadError && (
                <p className="text-xs text-[var(--state-danger-text)] mt-1.5">{imageUploadError}</p>
              )}
            </div>

            {/* Product category */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                {isEn ? 'Product category' : 'Danh mục sản phẩm'}
              </label>
              <div className="relative">
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full appearance-none px-3.5 py-2.5 pr-10 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8]"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {categoryLabel(cat)}
                    </option>
                  ))}
                </select>
                <CaretDown
                  size={16}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowAddCategoryModal(true)}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline flex items-center gap-1 mt-1.5 cursor-pointer"
              >
                <Plus size={14} weight="bold" />
                <span>{isEn ? 'Add new category' : 'Thêm danh mục mới'}</span>
              </button>
            </div>

            {/* Toggle: Display in online store */}
            <div className="pt-2">
              <label className="flex items-start gap-3.5 cursor-pointer select-none">
                <div
                  onClick={() => setDisplayInOnlineStore((prev) => !prev)}
                  className={`w-11 h-6 rounded-full transition-colors relative mt-0.5 shrink-0 ${
                    displayInOnlineStore ? 'bg-[#5B51D8]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform shadow-xs absolute top-0.5 left-0.5 ${
                      displayInOnlineStore ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)] leading-tight">
                    {isEn ? 'Display in online store' : 'Hiển thị trên cửa hàng online'}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {isEn
                      ? 'Choose if customers can see this product in your online store.'
                      : 'Cho phép khách hàng xem và mua sản phẩm này trên cửa hàng trực tuyến.'}
                  </p>
                </div>
              </label>
            </div>

            {/* Toggle: Allow shipping */}
            <div>
              <label className="flex items-start gap-3.5 cursor-pointer select-none">
                <div
                  onClick={() => setAllowShipping((prev) => !prev)}
                  className={`w-11 h-6 rounded-full transition-colors relative mt-0.5 shrink-0 ${
                    allowShipping ? 'bg-[#5B51D8]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform shadow-xs absolute top-0.5 left-0.5 ${
                      allowShipping ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)] leading-tight">
                    {isEn ? 'Allow shipping' : 'Cho phép giao hàng tận nơi'}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {isEn
                      ? 'Choose if customers who purchase this product online can have it shipped to their address.'
                      : 'Cho phép khách mua trực tuyến chọn hình thức vận chuyển giao hàng tận nhà.'}
                  </p>
                </div>
              </label>
            </div>
          </div>

          {/* ── CARD 2: Pricing ── */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-5">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {isEn ? 'Pricing' : 'Giá bán'}
            </h2>

            {/* Price ($) */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                {isEn ? 'Price ($)' : 'Giá bán (₫)'}
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={retailPrice}
                onChange={(e) => setRetailPrice(e.target.value)}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] text-[var(--text-primary)]"
              />
            </div>

            {/* Wholesale price ($) */}
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Wholesale price ($)' : 'Giá vốn / Giá nhập (₫)'}
                </label>
                <div className="relative group">
                  <Info size={14} className="text-[var(--text-muted)] cursor-pointer" />
                  <div className="absolute left-1/2 -translate-x-1/2 -top-8 px-2 py-1 bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-default)] shadow-md text-[11px] rounded-lg opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                    {isEn ? 'The cost you paid to acquire this product' : 'Chi phí nhập hàng'}
                  </div>
                </div>
              </div>
              <input
                type="number"
                min="0"
                step="any"
                value={wholesalePrice}
                onChange={(e) => setWholesalePrice(e.target.value)}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] text-[var(--text-primary)]"
              />
            </div>

            {/* Tax rate */}
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Tax rate' : 'Thuế suất'}
                </label>
                <div className="relative group">
                  <Info size={14} className="text-[var(--text-muted)] cursor-pointer" />
                  <div className="absolute left-1/2 -translate-x-1/2 -top-8 px-2 py-1 bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-default)] shadow-md text-[11px] rounded-lg opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                    {isEn ? 'Applicable sales tax or VAT rate' : 'Mức thuế VAT áp dụng cho sản phẩm này'}
                  </div>
                </div>
              </div>

              <div className="relative">
                <select
                  value={selectedTaxRate}
                  onChange={(e) => setSelectedTaxRate(Number(e.target.value))}
                  className="w-full appearance-none px-3.5 py-2.5 pr-10 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8]"
                >
                  {taxRates.map((tr) => (
                    <option key={tr.label} value={tr.value}>
                      {taxRateLabel(tr)}
                    </option>
                  ))}
                </select>
                <CaretDown
                  size={16}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowAddTaxModal(true)}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline flex items-center gap-1 mt-1.5 cursor-pointer"
              >
                <Plus size={14} weight="bold" />
                <span>{isEn ? 'Add tax rate' : 'Thêm mức thuế mới'}</span>
              </button>
            </div>
          </div>

          {/* ── CARD 3: Inventory ── */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-5">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {isEn ? 'Inventory' : 'Kho hàng & Tồn kho'}
            </h2>

            {/* Toggle: Manage inventory per location */}
            <div>
              <label className="flex items-start gap-3.5 cursor-pointer select-none">
                <div
                  onClick={() => setManageInventoryPerLocation((prev) => !prev)}
                  className={`w-11 h-6 rounded-full transition-colors relative mt-0.5 shrink-0 ${
                    manageInventoryPerLocation ? 'bg-[#5B51D8]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform shadow-xs absolute top-0.5 left-0.5 ${
                      manageInventoryPerLocation ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)] leading-tight">
                    {isEn ? 'Manage inventory per location' : 'Quản lý tồn kho theo từng cơ sở / chi nhánh'}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
                    {isEn
                      ? "If you toggle this on, you will be able to manage the inventory (stock levels) per location for this product. This means that you will have one product created (you won't need to create a product per location) and when you sell the product through the POS, you will be able to select which location the inventory should be pulled from. Customers will select the location they will be purchasing the product from when making purchases online and in the mobile app, if you allow for the product to be displayed online."
                      : "Bật tính năng này để quản lý số lượng tồn kho riêng biệt cho từng chi nhánh. Bạn chỉ cần tạo một sản phẩm duy nhất và khi bán qua POS, hệ thống sẽ tự động trừ kho tại chi nhánh đó."}
                  </p>
                </div>
              </label>
            </div>

            {/* Location (with '+' button) */}
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Location' : 'Cơ sở / Chi nhánh'}
                </label>
                <div className="relative group">
                  <Info size={14} className="text-[var(--text-muted)] cursor-pointer" />
                  <div className="absolute left-1/2 -translate-x-1/2 -top-8 px-2 py-1 bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-default)] shadow-md text-[11px] rounded-lg opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                    {isEn ? 'The studio location where this product is stocked' : 'Chi nhánh lưu kho sản phẩm'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <select
                    value={selectedLocationId}
                    onChange={(e) => setSelectedLocationId(e.target.value)}
                    className="w-full appearance-none px-3.5 py-2.5 pr-10 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8]"
                  >
                    {locationsData.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} {loc.address ? `(${loc.address})` : ''}
                      </option>
                    ))}
                  </select>
                  <CaretDown
                    size={16}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => router.push('/settings?tab=locations')}
                  className="p-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition cursor-pointer shrink-0"
                  title={isEn ? 'Add new location' : 'Thêm cơ sở mới'}
                >
                  <Plus size={18} weight="bold" />
                </button>
              </div>
            </div>

            {/* Supplier */}
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Supplier' : 'Nhà cung cấp / Thương hiệu'}
                </label>
                <div className="relative group">
                  <Info size={14} className="text-[var(--text-muted)] cursor-pointer" />
                  <div className="absolute left-1/2 -translate-x-1/2 -top-8 px-2 py-1 bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-default)] shadow-md text-[11px] rounded-lg opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                    {isEn ? 'Brand or manufacturer of the product' : 'Thương hiệu hoặc nhà cung cấp'}
                  </div>
                </div>
              </div>

              <div className="relative">
                <select
                  value={selectedSupplier}
                  onChange={(e) => setSelectedSupplier(e.target.value)}
                  className="w-full appearance-none px-3.5 py-2.5 pr-10 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8]"
                >
                  {suppliers.map((s) => (
                    <option key={s} value={s}>
                      {supplierLabel(s)}
                    </option>
                  ))}
                </select>
                <CaretDown
                  size={16}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowAddSupplierModal(true)}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline flex items-center gap-1 mt-1.5 cursor-pointer"
              >
                <Plus size={14} weight="bold" />
                <span>{isEn ? 'Add new supplier' : 'Thêm nhà cung cấp mới'}</span>
              </button>
            </div>

            {/* Product SKU */}
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Product SKU' : 'Mã SKU sản phẩm'}
                </label>
                <div className="relative group">
                  <Info size={14} className="text-[var(--text-muted)] cursor-pointer" />
                  <div className="absolute left-1/2 -translate-x-1/2 -top-8 px-2 py-1 bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-default)] shadow-md text-[11px] rounded-lg opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                    {isEn ? 'Stock Keeping Unit unique identifier' : 'Mã định danh quản lý tồn kho'}
                  </div>
                </div>
              </div>

              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
                placeholder="A8VC54307D5F"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] font-mono text-[var(--text-primary)]"
              />

              <button
                type="button"
                onClick={handleAutoGenerateSku}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline flex items-center gap-1 mt-1.5 cursor-pointer"
              >
                <Plus size={14} weight="bold" />
                <span>{isEn ? 'Use auto-generated SKU' : 'Sử dụng mã SKU tự tạo ngẫu nhiên'}</span>
              </button>
            </div>

            {/* Barcode */}
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Barcode' : 'Mã vạch'}
                </label>
                <div className="relative group">
                  <Info size={14} className="text-[var(--text-muted)] cursor-pointer" />
                  <div className="absolute left-1/2 -translate-x-1/2 -top-8 px-2 py-1 bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-default)] shadow-md text-[11px] rounded-lg opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                    {isEn ? 'Scan barcode code at POS' : 'Mã quét đầu đọc mã vạch tại quầy POS'}
                  </div>
                </div>
              </div>

              <input
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="1234567890123"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] font-mono text-[var(--text-primary)]"
              />

              <button
                type="button"
                onClick={handleAutoGenerateBarcode}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline flex items-center gap-1 mt-1.5 cursor-pointer"
              >
                <Plus size={14} weight="bold" />
                <span>{isEn ? 'Use auto-generated barcode' : 'Sử dụng mã vạch tự động'}</span>
              </button>
            </div>

            {/* Units in stock */}
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Units in stock' : 'Số lượng tồn kho ban đầu'}
                </label>
                <div className="relative group">
                  <Info size={14} className="text-[var(--text-muted)] cursor-pointer" />
                  <div className="absolute left-1/2 -translate-x-1/2 -top-8 px-2 py-1 bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-default)] shadow-md text-[11px] rounded-lg opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                    {isEn ? 'Available quantity in stock' : 'Số lượng hàng hiện có'}
                  </div>
                </div>
              </div>

              <input
                type="number"
                min="0"
                value={unitsInStock}
                onChange={(e) => setUnitsInStock(e.target.value)}
                placeholder="0"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] text-[var(--text-primary)]"
              />
            </div>
          </div>

          {/* ── CARD 4: Tags ── */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {isEn ? 'Tags' : 'Thẻ phân loại'}
              </h2>
              <button
                type="button"
                onClick={() => setShowAddTagModal(true)}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
              >
                {isEn ? 'Manage tags' : 'Quản lý thẻ'}
              </button>
            </div>

            <p className="text-xs text-[var(--text-muted)]">
              {isEn
                ? 'Optionally, you can add a tag to help you filter reports.'
                : 'Thêm thẻ phân loại để lọc và theo dõi báo cáo bán hàng chi tiết hơn.'}
            </p>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <select
                  value={tagSelectValue}
                  onChange={(e) => handleAddTagFromSelect(e.target.value)}
                  className="w-full appearance-none px-3.5 py-2.5 pr-10 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8]"
                >
                  <option value="">{isEn ? 'Select...' : 'Chọn thẻ...'}</option>
                  {availableTags
                    .filter((t) => !selectedTags.includes(t))
                    .map((t) => (
                      <option key={t} value={t}>
                        {tagLabel(t)}
                      </option>
                    ))}
                </select>
                <CaretDown
                  size={16}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowAddTagModal(true)}
                className="p-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition cursor-pointer shrink-0"
                title={isEn ? 'Add new tag' : 'Thêm thẻ mới'}
              >
                <Plus size={18} weight="bold" />
              </button>
            </div>

            {/* Selected Tags Chips */}
            {selectedTags.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {selectedTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--brand-surface)] text-[var(--brand-text)] text-xs font-medium border border-[var(--brand-primary)]/25"
                  >
                    <span>{tagLabel(tag)}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      className="p-0.5 hover:text-[var(--brand-primary)] cursor-pointer"
                    >
                      <X size={12} weight="bold" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <p className="text-[11px] text-[var(--text-muted)]">
              {isEn
                ? 'Assigned tags can be used for filtering and for creating custom sales categories in reports.'
                : 'Thẻ được chỉ định có thể sử dụng để lọc và tạo các danh mục báo cáo doanh thu tùy chỉnh.'}
            </p>
          </div>

          {/* ── Bottom Action Buttons: Cancel & Create ── */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleCancel}
              className="px-5 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-xl bg-[#5B51D8] hover:bg-[#4F46E5] text-white text-sm font-semibold transition cursor-pointer shadow-xs disabled:opacity-50 flex items-center gap-2"
            >
              {isSubmitting && <SpinnerGap size={16} className="animate-spin" />}
              <span>{isEn ? 'Create' : 'Tạo sản phẩm'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* ── MODAL: Add Category ── */}
      {showAddCategoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-sm p-6 space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isEn ? 'Add new category' : 'Thêm danh mục mới'}
            </h3>
            <input
              type="text"
              autoFocus
              value={newCategoryInput}
              onChange={(e) => setNewCategoryInput(e.target.value)}
              placeholder={isEn ? 'e.g. Footwear' : 'VD: Giày tập'}
              className="w-full px-3.5 py-2 text-xs rounded-xl border border-[var(--border-strong)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddCategoryModal(false)
                  setNewCategoryInput('')
                }}
                className="px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (newCategoryInput.trim()) {
                    const cat = newCategoryInput.trim()
                    if (!categories.includes(cat)) {
                      setCategories([...categories, cat])
                    }
                    setSelectedCategory(cat)
                    setShowAddCategoryModal(false)
                    setNewCategoryInput('')
                  }
                }}
                className="px-4 py-1.5 rounded-xl bg-[#5B51D8] text-white text-xs font-semibold hover:bg-[#4F46E5] cursor-pointer"
              >
                {isEn ? 'Add' : 'Thêm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Add Tax Rate ── */}
      {showAddTaxModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-sm p-6 space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isEn ? 'Add tax rate' : 'Thêm mức thuế mới'}
            </h3>
            <div>
              <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                {isEn ? 'Tax rate name' : 'Tên mức thuế'}
              </label>
              <input
                type="text"
                value={newTaxLabelInput}
                onChange={(e) => setNewTaxLabelInput(e.target.value)}
                placeholder={isEn ? 'e.g. Reduced VAT' : 'VD: Thuế GTGT giảm'}
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                {isEn ? 'Percentage (%)' : 'Tỷ lệ phần trăm (%)'}
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={newTaxRateInput}
                onChange={(e) => setNewTaxRateInput(e.target.value)}
                placeholder="5"
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddTaxModal(false)
                  setNewTaxLabelInput('')
                  setNewTaxRateInput('')
                }}
                className="px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const val = parseFloat(newTaxRateInput)
                  if (!isNaN(val) && val >= 0) {
                    const label = `${newTaxLabelInput.trim() || (isEn ? 'Custom tax' : 'Thuế tùy chỉnh')} (${val}%)`
                    setTaxRates([...taxRates, { label, value: val }])
                    setSelectedTaxRate(val)
                    setShowAddTaxModal(false)
                    setNewTaxLabelInput('')
                    setNewTaxRateInput('')
                  }
                }}
                className="px-4 py-1.5 rounded-xl bg-[#5B51D8] text-white text-xs font-semibold hover:bg-[#4F46E5] cursor-pointer"
              >
                {isEn ? 'Add' : 'Thêm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Add Supplier ── */}
      {showAddSupplierModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-sm p-6 space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isEn ? 'Add new supplier' : 'Thêm nhà cung cấp mới'}
            </h3>
            <input
              type="text"
              autoFocus
              value={newSupplierInput}
              onChange={(e) => setNewSupplierInput(e.target.value)}
              placeholder={isEn ? 'e.g. Under Armour' : 'VD: Under Armour'}
              className="w-full px-3.5 py-2 text-xs rounded-xl border border-[var(--border-strong)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddSupplierModal(false)
                  setNewSupplierInput('')
                }}
                className="px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (newSupplierInput.trim()) {
                    const sup = newSupplierInput.trim()
                    if (!suppliers.includes(sup)) {
                      setSuppliers([...suppliers, sup])
                    }
                    setSelectedSupplier(sup)
                    setShowAddSupplierModal(false)
                    setNewSupplierInput('')
                  }
                }}
                className="px-4 py-1.5 rounded-xl bg-[#5B51D8] text-white text-xs font-semibold hover:bg-[#4F46E5] cursor-pointer"
              >
                {isEn ? 'Add' : 'Thêm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Add Tag ── */}
      {showAddTagModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-sm p-6 space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isEn ? 'Add new tag' : 'Thêm thẻ mới'}
            </h3>
            <input
              type="text"
              autoFocus
              value={newTagInput}
              onChange={(e) => setNewTagInput(e.target.value)}
              placeholder={isEn ? 'e.g. Clearance' : 'VD: Xả kho'}
              className="w-full px-3.5 py-2 text-xs rounded-xl border border-[var(--border-strong)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddTagModal(false)
                  setNewTagInput('')
                }}
                className="px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (newTagInput.trim()) {
                    const tag = newTagInput.trim()
                    if (!availableTags.includes(tag)) {
                      setAvailableTags([...availableTags, tag])
                    }
                    if (!selectedTags.includes(tag)) {
                      setSelectedTags([...selectedTags, tag])
                    }
                    setShowAddTagModal(false)
                    setNewTagInput('')
                  }
                }}
                className="px-4 py-1.5 rounded-xl bg-[#5B51D8] text-white text-xs font-semibold hover:bg-[#4F46E5] cursor-pointer"
              >
                {isEn ? 'Add' : 'Thêm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
