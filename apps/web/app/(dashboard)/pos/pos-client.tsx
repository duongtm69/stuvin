'use client'

import React, { useState, useMemo, useEffect, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CreateProductView } from './components/create-product-view'
import {
  ShoppingCart,
  User,
  Calendar,
  CalendarBlank,
  Ticket,
  Clock,
  Bag,
  Gift,
  Coins,
  CoinVertical,
  Tag,
  Trash,
  PencilSimple,
  Eye,
  X,
  CaretDown,
  CaretLeft,
  CaretRight,
  Check,
  Plus,
  DotsThreeVertical,
  Printer,
  Barcode,
  ArrowSquareOut,
  SpinnerGap,
  MagnifyingGlass,
  ArrowClockwise,
  MapPin,
} from '@phosphor-icons/react'
import { formatMoney } from '@/lib/money'
import { ReceiptModal } from '@/components/pos/receipt-modal'
import type { PosCheckoutResult } from '@stuvin/pos'
import { useBarcodeScanner } from '@/hooks/use-barcode-scanner'
import { useStudioIdentity } from '@/components/studio-permissions'
import { studioScopeHeaders } from '@/lib/studio-scope-contract'

// ============================================================================
// Types
// ============================================================================

export type PosStep = 'CUSTOMER' | 'CART_BUILDER' | 'CHECKOUT'

export type PosCategory =
  | 'CLASS'
  | 'MEMBERSHIP'
  | 'APPOINTMENT'
  | 'PRODUCT'
  | 'GIFT_CARD'
  | 'TIP'
  | 'MONEY_CREDITS'
  | 'CLASS_APPOINTMENT_CREDITS'

export type PosPaymentMethodType =
  | 'MEMBERSHIP'
  | 'CASH'
  | 'FREE'
  | 'GIFT_CARD'
  | 'OTHER'
  | 'PAY_LATER'

export interface PosCartLineItem {
  id: string
  originalId: string
  name: string
  subtitle?: string
  category: PosCategory
  itemType: 'OFFERING' | 'PRODUCT' | 'GIFT_CARD'
  unitPrice: number
  giftCardCode?: string
  giftCardExpiresAt?: string
  quantity: number
  payLater?: boolean
  tipAmount?: number
}

interface CustomerRecord {
  id: string
  fullName: string
  email?: string
  phone?: string
  avatarUrl?: string
  status?: string
}

interface ClassRecord {
  id: string
  name: string
  startAt: string
  endAt?: string
  enrollmentFeeAmount?: number
  defaultPrice?: number
  instructorName?: string
  teacherName?: string
  room?: string
  locationId?: string
}

interface OfferingRecord {
  id: string
  name: string
  type: string
  description?: string
  credits?: number
  creditsPerPeriod?: number
  prices?: Array<{ id: string; amount: number | string; currency: string }>
}

interface AppointmentServiceRecord {
  id: string
  name: string
  category?: string
  price: number
  durationMinutes?: number
}

interface InventoryItemRecord {
  id: string
  name: string
  sku: string
  barcode?: string
  retailPrice: number
  currentStock: number
}

interface GiftCardRecord {
  id: string
  code: string
  currentBalance: number
  initialBalance: number
  currency: string
  status: string
}

interface DiscountRecord {
  id: string
  code: string
  type: 'PERCENTAGE' | 'FIXED_AMOUNT'
  value: number
  isActive: boolean
}

// Helper to format date-time according to STUVIN standards
function formatStuvinDateTime(dateString?: string, isEn = true): string {
  if (!dateString) return ''
  try {
    const d = new Date(dateString)
    return d.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: isEn,
    })
  } catch {
    return dateString
  }
}

// ============================================================================
// Main POS Component
// ============================================================================

function PosClientContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()
  const studioIdentity = useStudioIdentity()

  const isCreateProductParam = searchParams.get('action') === 'create-product' || searchParams.get('create') === 'product'
  const [isCreatingProduct, setIsCreatingProduct] = useState(isCreateProductParam)

  useEffect(() => {
    if (isCreateProductParam) {
      setIsCreatingProduct(true)
    }
  }, [isCreateProductParam])

  // --------------------------------------------------------------------------
  // Multi-Step Workflow State: 'CUSTOMER' | 'CART_BUILDER' | 'CHECKOUT'
  // --------------------------------------------------------------------------
  const [posStep, setPosStep] = useState<PosStep>('CUSTOMER')

  // --------------------------------------------------------------------------
  // Data Queries (Real PostgreSQL via API, 0% Mock Data)
  // --------------------------------------------------------------------------

  // 1. Customers
  const [customerSearchQuery, setCustomerSearchQuery] = useState('')
  const { data: customersData = [] } = useQuery<CustomerRecord[]>({
    queryKey: ['pos-customers-search', customerSearchQuery],
    queryFn: async () => {
      const res = await fetch(`/api/customers?search=${encodeURIComponent(customerSearchQuery)}&pageSize=30`)
      if (!res.ok) return []
      const json = await res.json()
      return (json.items || json.data || []) as CustomerRecord[]
    },
    staleTime: 30000,
  })

  // 2. Classes
  const { data: classesData = [] } = useQuery<ClassRecord[]>({
    queryKey: ['pos-classes'],
    queryFn: async () => {
      const res = await fetch('/api/classes?pageSize=50')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data || json.items || []) as ClassRecord[]
    },
    staleTime: 60000,
  })

  // 3. Offerings (Memberships & Packs)
  const { data: offeringsData = [] } = useQuery<OfferingRecord[]>({
    queryKey: ['pos-offerings'],
    queryFn: async () => {
      const res = await fetch('/api/offerings?status=ACTIVE')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data || json.offerings || []) as OfferingRecord[]
    },
    staleTime: 60000,
  })

  // 4. Appointment Services
  const { data: appointmentServicesData = [] } = useQuery<AppointmentServiceRecord[]>({
    queryKey: ['pos-appointment-services', studioIdentity?.organizationId, studioIdentity?.viewerUserId],
    enabled: Boolean(studioIdentity),
    queryFn: async () => {
      if (!studioIdentity) return []
      const res = await fetch('/api/appointments/services', {
        headers: studioScopeHeaders(studioIdentity),
        cache: 'no-store',
      })
      if (!res.ok) return []
      const json = await res.json()
      const rawList = Array.isArray(json.data?.services)
        ? json.data.services
        : Array.isArray(json.data)
          ? json.data
          : []
      return rawList
        .filter((srv: { isActive?: boolean }) => srv.isActive !== false)
        .map((srv: { id: string; name: string; category?: string | null; amount?: string | number | null; price?: number; durationMinutes?: number | null }) => ({
          id: srv.id,
          name: srv.name,
          category: srv.category ?? undefined,
          price: typeof srv.price === 'number' ? srv.price : Number(srv.amount ?? 0),
          durationMinutes: srv.durationMinutes ?? undefined,
        }))
    },
    staleTime: 60000,
  })

  // 5. Retail Inventory Products
  const { data: inventoryData = [] } = useQuery<InventoryItemRecord[]>({
    queryKey: ['pos-inventory'],
    queryFn: async () => {
      const res = await fetch('/api/inventory?status=ACTIVE')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data || []) as InventoryItemRecord[]
    },
    staleTime: 60000,
  })

  // 6. Gift Cards
  const { data: giftCardsData = [] } = useQuery<GiftCardRecord[]>({
    queryKey: ['pos-gift-cards'],
    queryFn: async () => {
      const res = await fetch('/api/gift-cards?status=ACTIVE')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data || []) as GiftCardRecord[]
    },
    staleTime: 60000,
  })

  // 7. Discounts
  const { data: discountsData = [] } = useQuery<DiscountRecord[]>({
    queryKey: ['pos-discounts'],
    queryFn: async () => {
      const res = await fetch('/api/discounts')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data || []) as DiscountRecord[]
    },
    staleTime: 60000,
  })

  // --------------------------------------------------------------------------
  // Customer State
  // --------------------------------------------------------------------------
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(null)
  const [payingForSomeoneElse, setPayingForSomeoneElse] = useState(false)
  const [beneficiaryCustomer, setBeneficiaryCustomer] = useState<CustomerRecord | null>(null)
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false)
  const [isBeneficiaryDropdownOpen, setIsBeneficiaryDropdownOpen] = useState(false)
  const [previewCustomer, setPreviewCustomer] = useState<CustomerRecord | null>(null)

  // 8. Customer's Active Memberships / Entitlements (Real-time DB query)
  const [selectedEntitlementId, setSelectedEntitlementId] = useState<string>('')
  const { data: customerEntitlements = [] } = useQuery<
    Array<{
      id: string
      remainingCredits: number | null
      initialCredits: number | null
      validUntil: string | null
      offering?: { id: string; name: string; type: string; description?: string }
    }>
  >({
    queryKey: ['pos-customer-entitlements', selectedCustomer?.id],
    queryFn: async () => {
      if (!selectedCustomer?.id) return []
      const res = await fetch(`/api/entitlements?studentId=${selectedCustomer.id}&status=ACTIVE`)
      if (!res.ok) return []
      const json = await res.json()
      return (json.data || json.items || [])
    },
    enabled: !!selectedCustomer?.id,
    staleTime: 30000,
  })

  useEffect(() => {
    if (customerEntitlements.length > 0 && !selectedEntitlementId && customerEntitlements[0]) {
      setSelectedEntitlementId(customerEntitlements[0].id)
    }
  }, [customerEntitlements, selectedEntitlementId])

  // Create Customer Modal State (Image 1)
  const [isCreateCustomerModalOpen, setIsCreateCustomerModalOpen] = useState(false)
  const [createCustomerTarget, setCreateCustomerTarget] = useState<'PRIMARY' | 'BENEFICIARY'>('PRIMARY')
  const [newCustFirstName, setNewCustFirstName] = useState('')
  const [newCustLastName, setNewCustLastName] = useState('')
  const [newCustEmail, setNewCustEmail] = useState('')
  const [newCustPhone, setNewCustPhone] = useState('')
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false)

  // --------------------------------------------------------------------------
  // Cart Builder State (Step 2 - Image 2, 3, 4, 5)
  // --------------------------------------------------------------------------
  const [cartItems, setCartItems] = useState<PosCartLineItem[]>([])
  const [selectedCategory, setSelectedCategory] = useState<PosCategory>('PRODUCT')

  // Category Builder Selection State
  const [selectedClassId, setSelectedClassId] = useState('')
  const [classPriceInput, setClassPriceInput] = useState<string>('')
  const [classCreditsQuantity, setClassCreditsQuantity] = useState<number>(10)
  const [classCreditsPrice, setClassCreditsPrice] = useState<number>(0)
  const [isSelectClassModalOpen, setIsSelectClassModalOpen] = useState(false)
  const [classModalSearch, setClassModalSearch] = useState('')
  const [classModalDate, setClassModalDate] = useState('')
  const [classModalFilter, setClassModalFilter] = useState<'UPCOMING' | 'PAST'>('UPCOMING')
  const [classModalPage, setClassModalPage] = useState(1)

  // Membership Tab State (Image 4)
  const [selectedOfferingId, setSelectedOfferingId] = useState('')

  // Gift Card Tab State (Image 5)
  const [giftCardNumberInput, setGiftCardNumberInput] = useState('')
  const [giftCardAmountLoaded, setGiftCardAmountLoaded] = useState<number | ''>(500000)
  const [giftCardExpiration, setGiftCardExpiration] = useState('')

  // Product, Appointment, Tip, Credits State
  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [selectedProductId, setSelectedProductId] = useState('')
  const [productQuantity, setProductQuantity] = useState(1)
  const [tipSelection, setTipSelection] = useState<number | 'custom'>(10)
  const [customTipAmount, setCustomTipAmount] = useState<string>('')
  const [moneyCreditAmount, setMoneyCreditAmount] = useState<number>(500000)

  // --------------------------------------------------------------------------
  // Payment & Discounts State (Step 3 - Image 6)
  // --------------------------------------------------------------------------
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethodType>('PAY_LATER')
  const [sendEmailReceipt, setSendEmailReceipt] = useState(true)
  const [appliedDiscount, setAppliedDiscount] = useState<DiscountRecord | null>(null)
  const [discountCodeInput, setDiscountCodeInput] = useState('')
  const [cashGiven, setCashGiven] = useState<number | ''>('')
  const [giftCardCodeInput, setGiftCardCodeInput] = useState('')
  const [giftCardCheckResult, setGiftCardCheckResult] = useState<string | null>(null)
  const [appliedGiftCard, setAppliedGiftCard] = useState<GiftCardRecord | null>(null)

  // Saved Cart state
  const [hasSavedCart, setHasSavedCart] = useState(false)
  useEffect(() => {
    try {
      const saved = localStorage.getItem('stuvin_pos_saved_cart')
      if (saved) setHasSavedCart(true)
    } catch {
      // ignore
    }
  }, [])

  // Modals & Feedback
  const [receiptData, setReceiptData] = useState<PosCheckoutResult | null>(null)
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false)
  const [editItemModal, setEditItemModal] = useState<{ id: string; price: number; quantity: number } | null>(null)
  const [addTipModalItemId, setAddTipModalItemId] = useState<string | null>(null)
  const [tipInputAmount, setTipInputAmount] = useState<number>(50000)
  const [scannerNotification, setScannerNotification] = useState<string | null>(null)

  const customerPickerRef = useRef<HTMLDivElement>(null)
  const beneficiaryPickerRef = useRef<HTMLDivElement>(null)
  const actionsMenuRef = useRef<HTMLDivElement>(null)

  // Close dropdowns when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (customerPickerRef.current && !customerPickerRef.current.contains(e.target as Node)) {
        setIsCustomerDropdownOpen(false)
      }
      if (beneficiaryPickerRef.current && !beneficiaryPickerRef.current.contains(e.target as Node)) {
        setIsBeneficiaryDropdownOpen(false)
      }
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setIsActionsMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Auto-sync initial class/offering IDs when lists load
  useEffect(() => {
    if (!selectedClassId && classesData.length > 0) {
      setSelectedClassId(classesData[0]!.id)
    }
  }, [classesData, selectedClassId])

  useEffect(() => {
    if (!selectedOfferingId && offeringsData.length > 0) {
      setSelectedOfferingId(offeringsData[0]!.id)
    }
  }, [offeringsData, selectedOfferingId])

  useEffect(() => {
    if (!selectedProductId && inventoryData.length > 0) {
      setSelectedProductId(inventoryData[0]!.id)
    }
  }, [inventoryData, selectedProductId])

  useEffect(() => {
    if (!selectedServiceId && appointmentServicesData.length > 0) {
      setSelectedServiceId(appointmentServicesData[0]!.id)
    }
  }, [appointmentServicesData, selectedServiceId])

  // Barcode scanner integration for retail products
  useBarcodeScanner({
    onScan: (barcode) => {
      const clean = barcode.trim().toUpperCase()
      const found = inventoryData.find(
        (p) =>
          p.barcode?.toUpperCase() === clean ||
          p.sku.toUpperCase() === clean ||
          p.id.toUpperCase() === clean
      )
      if (found) {
        if (found.currentStock <= 0) {
          setScannerNotification(isEn ? `⚠️ "${found.name}" is out of stock` : `⚠️ "${found.name}" đã hết hàng trong kho`)
        } else {
          setCartItems((prev) => {
            const existing = prev.find((item) => item.originalId === found.id && item.category === 'PRODUCT')
            if (existing) {
              return prev.map((item) =>
                item.id === existing.id ? { ...item, quantity: item.quantity + 1 } : item
              )
            }
            return [
              ...prev,
              {
                id: `cart-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                originalId: found.id,
                name: found.name,
                subtitle: `SKU: ${found.sku} | ${formatMoney(found.retailPrice, 'VND')}`,
                category: 'PRODUCT',
                itemType: 'PRODUCT',
                unitPrice: found.retailPrice,
                quantity: 1,
                payLater: false,
              },
            ]
          })
          setScannerNotification(isEn ? `✓ Added: ${found.name}` : `✓ Đã thêm: ${found.name}`)
          if (posStep === 'CUSTOMER') setPosStep('CHECKOUT')
        }
      } else {
        setScannerNotification(isEn ? `✗ Barcode not found: ${barcode}` : `✗ Không tìm thấy mã: ${barcode}`)
      }
      setTimeout(() => setScannerNotification(null), 3500)
    },
  })

  // --------------------------------------------------------------------------
  // Financial Calculations
  // --------------------------------------------------------------------------

  // Check if any cart item has Pay Later active
  const hasAnyPayLater = useMemo(() => {
    return cartItems.length > 0 && (cartItems.some((i) => i.payLater) || paymentMethod === 'PAY_LATER')
  }, [cartItems, paymentMethod])

  // Check if cart has a scheduled session (Class or Appointment) for cross-sell banner
  const hasScheduledSession = useMemo(() => {
    return cartItems.some((i) => i.category === 'CLASS' || i.category === 'APPOINTMENT')
  }, [cartItems])

  const subTotal = useMemo(() => {
    return cartItems.reduce((acc, item) => acc + item.unitPrice * item.quantity + (item.tipAmount ?? 0), 0)
  }, [cartItems])

  const discountAmount = useMemo(() => {
    if (hasAnyPayLater) return 0
    if (!appliedDiscount) return 0
    if (appliedDiscount.type === 'PERCENTAGE') {
      return Math.round((subTotal * appliedDiscount.value) / 100)
    }
    return Math.min(appliedDiscount.value, subTotal)
  }, [subTotal, appliedDiscount, hasAnyPayLater])

  const giftCardDeduction = useMemo(() => {
    if (!appliedGiftCard || paymentMethod !== 'GIFT_CARD') return 0
    const net = Math.max(0, subTotal - discountAmount)
    return Math.min(appliedGiftCard.currentBalance, net)
  }, [appliedGiftCard, paymentMethod, subTotal, discountAmount])

  const finalTotal = useMemo(() => {
    if (hasAnyPayLater) return 0
    if (paymentMethod === 'FREE' || paymentMethod === 'MEMBERSHIP') return 0
    const net = Math.max(0, subTotal - discountAmount)
    if (paymentMethod === 'GIFT_CARD' && appliedGiftCard) {
      return Math.max(0, net - giftCardDeduction)
    }
    return net
  }, [subTotal, discountAmount, hasAnyPayLater, paymentMethod, appliedGiftCard, giftCardDeduction])

  const changeDue = useMemo(() => {
    if (paymentMethod !== 'CASH' || typeof cashGiven !== 'number') return 0
    return Math.max(0, cashGiven - finalTotal)
  }, [paymentMethod, cashGiven, finalTotal])

  // --------------------------------------------------------------------------
  // Cart Item Operations (Adding & Transitioning to Checkout)
  // --------------------------------------------------------------------------

  const handleAddItemToCart = () => {
    if (!['MEMBERSHIP', 'PRODUCT', 'GIFT_CARD'].includes(selectedCategory)) {
      alert(isEn
        ? 'Use the dedicated booking or account flow for this item.'
        : 'Vui lòng dùng luồng đặt lịch hoặc tài khoản tương ứng cho mục này.')
      return
    }
    if (selectedCategory === 'CLASS') {
      const cls = activeSelectedClass || classesData.find((c) => c.id === selectedClassId) || classesData[0]
      const parsedPrice = parseFloat(classPriceInput.replace(/,/g, ''))
      const price = !isNaN(parsedPrice) && parsedPrice >= 0
        ? parsedPrice
        : (cls?.enrollmentFeeAmount ?? cls?.defaultPrice ?? 0)
      setCartItems((prev) => [
        ...prev,
        {
          id: `cart-cls-${Date.now()}`,
          originalId: cls?.id || '',
          name: cls?.name || (isEn ? 'Class' : 'Lớp học'),
          subtitle: cls?.startAt ? formatStuvinDateTime(cls.startAt, isEn) : '',
          category: 'CLASS',
          itemType: 'OFFERING',
          unitPrice: price,
          quantity: 1,
          payLater: paymentMethod === 'PAY_LATER',
        },
      ])
    } else if (selectedCategory === 'MEMBERSHIP') {
      const off = offeringsData.find((o) => o.id === selectedOfferingId)
      if (!off || !['MEMBERSHIP', 'CREDIT_PACK'].includes(off.type)) return
      const price = Number(off.prices?.find((p) => p.currency === 'VND')?.amount)
      if (!Number.isSafeInteger(price) || price < 0) {
        alert(isEn ? 'This offering has no active VND price.' : 'Gói này chưa có giá VND đang hiệu lực.')
        return
      }
      setCartItems((prev) => [
        ...prev,
        {
          id: `cart-off-${Date.now()}`,
          originalId: off.id,
          name: off.name,
          subtitle: off.description || (isEn ? 'Membership entitlement' : 'Gói quyền lợi hội viên'),
          category: 'MEMBERSHIP',
          itemType: 'OFFERING',
          unitPrice: price,
          quantity: 1,
          payLater: false,
        },
      ])
    } else if (selectedCategory === 'APPOINTMENT') {
      const srv = appointmentServicesData.find((s) => s.id === selectedServiceId) || appointmentServicesData[0]
      if (!srv) return
      setCartItems((prev) => [
        ...prev,
        {
          id: `cart-srv-${Date.now()}`,
          originalId: srv.id,
          name: srv.name,
          subtitle: `${srv.durationMinutes ?? 60} ${isEn ? 'mins' : 'phút'} | ${srv.category || (isEn ? '1:1 Coaching' : 'Kèm riêng 1:1')}`,
          category: 'APPOINTMENT',
          itemType: 'OFFERING',
          unitPrice: srv.price,
          quantity: 1,
          payLater: paymentMethod === 'PAY_LATER',
        },
      ])
    } else if (selectedCategory === 'PRODUCT') {
      const prod = inventoryData.find((p) => p.id === selectedProductId)
      if (!prod) return
      setCartItems((prev) => [
        ...prev,
        {
          id: `cart-prd-${Date.now()}`,
          originalId: prod.id,
          name: prod.name,
          subtitle: `SKU: ${prod.sku} | ${formatMoney(prod.retailPrice, 'VND')}`,
          category: 'PRODUCT',
          itemType: 'PRODUCT',
          unitPrice: prod.retailPrice,
          quantity: productQuantity > 0 ? productQuantity : 1,
          payLater: false,
        },
      ])
    } else if (selectedCategory === 'GIFT_CARD') {
        const val = typeof giftCardAmountLoaded === 'number' ? giftCardAmountLoaded : 0
        if (!Number.isSafeInteger(val) || val <= 0 || val > 100_000_000) {
          alert(isEn ? 'Enter a valid gift card amount.' : 'Vui lòng nhập mệnh giá thẻ hợp lệ.')
          return
        }
        const codeSuffix = giftCardNumberInput.trim() ? ` (${giftCardNumberInput.trim().toUpperCase()})` : ''
        setCartItems((prev) => [
          ...prev,
          {
            id: `cart-gc-${Date.now()}`,
            originalId: `gc-new-${Date.now()}`,
            name: `${isEn ? 'Gift Card' : 'Thẻ quà tặng'}${codeSuffix}`,
            subtitle: `${isEn ? 'Loaded' : 'Mệnh giá'}: ${formatMoney(val, 'VND')}${giftCardExpiration ? ` | ${isEn ? 'Exp' : 'HSD'}: ${giftCardExpiration}` : ''}`,
            category: 'GIFT_CARD',
            itemType: 'GIFT_CARD',
            unitPrice: val,
            ...(giftCardNumberInput.trim() ? { giftCardCode: giftCardNumberInput.trim() } : {}),
            ...(giftCardExpiration ? { giftCardExpiresAt: new Date(`${giftCardExpiration}T23:59:59.999`).toISOString() } : {}),
            quantity: 1,
            payLater: false,
          },
        ])
    } else if (selectedCategory === 'TIP') {
      const tipVal = tipSelection === 'custom' ? Number(customTipAmount) || 50000 : Math.round((subTotal * tipSelection) / 100)
      setCartItems((prev) => [
        ...prev,
        {
          id: `cart-tip-${Date.now()}`,
          originalId: 'tip-entry',
          name: isEn ? 'Staff Tip' : 'Tiền Tip Nhân Viên',
          subtitle: isEn ? 'Gratuity contribution' : 'Khoản tip dịch vụ',
          category: 'TIP',
          itemType: 'OFFERING',
          unitPrice: tipVal,
          quantity: 1,
          payLater: false,
        },
      ])
    } else if (selectedCategory === 'MONEY_CREDITS') {
      setCartItems((prev) => [
        ...prev,
        {
          id: `cart-crd-${Date.now()}`,
          originalId: 'credit-topup',
          name: isEn ? 'Account Credits Top-Up' : 'Nạp tiền ví tài khoản',
          subtitle: isEn ? 'Stored value balance' : 'Cộng số dư tài khoản',
          category: 'MONEY_CREDITS',
          itemType: 'OFFERING',
          unitPrice: moneyCreditAmount,
          quantity: 1,
          payLater: false,
        },
      ])
    } else if (selectedCategory === 'CLASS_APPOINTMENT_CREDITS') {
      setCartItems((prev) => [
        ...prev,
        {
          id: `cart-cred-${Date.now()}`,
          originalId: 'class-appointment-credits',
          name: isEn ? `${classCreditsQuantity} Class / Appointment Credits` : `${classCreditsQuantity} Buổi học / Lịch hẹn`,
          subtitle: isEn ? 'Credit pack entitlement' : 'Gói tín chỉ buổi tập',
          category: 'CLASS_APPOINTMENT_CREDITS',
          itemType: 'OFFERING',
          unitPrice: classCreditsPrice,
          quantity: 1,
          payLater: paymentMethod === 'PAY_LATER',
        },
      ])
    }

    // Advance to Step 3 (Payment / Checkout)
    setPosStep('CHECKOUT')
  }

  const removeItem = (id: string) => {
    setCartItems((prev) => {
      const next = prev.filter((i) => i.id !== id)
      if (next.length === 0 && posStep === 'CHECKOUT') {
        setPosStep('CART_BUILDER')
      }
      return next
    })
  }

  const clearAllCart = () => {
    setCartItems([])
    setAppliedDiscount(null)
    setDiscountCodeInput('')
    setCashGiven('')
    setGiftCardCheckResult(null)
    if (selectedCustomer) {
      setPosStep('CART_BUILDER')
    } else {
      setPosStep('CUSTOMER')
    }
  }

  // Handle Quick Create Customer (Image 1)
  const handleCreateCustomer = async () => {
    const fullName = [newCustFirstName.trim(), newCustLastName.trim()].filter(Boolean).join(' ')
    if (!fullName) return

    setIsCreatingCustomer(true)
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email: newCustEmail.trim() || undefined,
          phone: newCustPhone.trim() ? (newCustPhone.startsWith('+') ? newCustPhone : `+84${newCustPhone.replace(/^0/, '')}`) : undefined,
        }),
      })

      if (!res.ok) {
        const json = await res.json()
        throw new Error(json.error || (isEn ? 'Failed to create customer' : 'Không thể tạo khách hàng'))
      }

      const createdCustomer = await res.json()
      queryClient.invalidateQueries({ queryKey: ['pos-customers-search'] })

      if (createCustomerTarget === 'PRIMARY') {
        setSelectedCustomer(createdCustomer)
        setPosStep('CART_BUILDER')
      } else {
        setBeneficiaryCustomer(createdCustomer)
      }

      setIsCreateCustomerModalOpen(false)
      setNewCustFirstName('')
      setNewCustLastName('')
      setNewCustEmail('')
      setNewCustPhone('')
    } catch (err: unknown) {
      alert((err as Error).message)
    } finally {
      setIsCreatingCustomer(false)
    }
  }

  // Handle discount code application
  const handleApplyDiscountCode = () => {
    const code = discountCodeInput.trim().toUpperCase()
    if (!code) return
    const match = discountsData.find((d) => d.code.toUpperCase() === code)
    if (match) {
      setAppliedDiscount(match)
      setDiscountCodeInput('')
    } else {
      alert(isEn ? 'Discount code not found or expired' : 'Mã giảm giá không hợp lệ hoặc đã hết hạn')
    }
  }

  // Handle gift card check
  const handleCheckGiftCard = () => {
    const code = giftCardCodeInput.trim().toUpperCase()
    if (!code) return
    const found = giftCardsData.find((gc) => gc.code.toUpperCase() === code)
    if (found) {
      setAppliedGiftCard(found)
      setGiftCardCheckResult(
        isEn
          ? `✓ Valid: Available balance is ${formatMoney(found.currentBalance, 'VND')}`
          : `✓ Hợp lệ: Số dư khả dụng là ${formatMoney(found.currentBalance, 'VND')}`
      )
    } else {
      setAppliedGiftCard(null)
      setGiftCardCheckResult(
        isEn ? '✗ Gift card code does not exist' : '✗ Mã thẻ quà tặng không tồn tại'
      )
    }
  }

  // Handle Save Cart to LocalStorage
  const handleSaveCart = () => {
    if (cartItems.length === 0) {
      alert(isEn ? 'Cart is empty' : 'Giỏ hàng đang trống')
      return
    }
    try {
      localStorage.setItem(
        'stuvin_pos_saved_cart',
        JSON.stringify({
          cartItems,
          selectedCustomer,
          payingForSomeoneElse,
          beneficiaryCustomer,
          savedAt: new Date().toISOString(),
        })
      )
      setHasSavedCart(true)
      alert(isEn ? '✓ Cart saved successfully' : '✓ Đã lưu giỏ hàng thành công')
    } catch {
      alert(isEn ? 'Failed to save cart' : 'Không thể lưu giỏ hàng')
    }
  }

  // Handle Restore Saved Cart
  const handleRestoreSavedCart = () => {
    try {
      const saved = localStorage.getItem('stuvin_pos_saved_cart')
      if (!saved) return
      const parsed = JSON.parse(saved)
      if (parsed.cartItems && parsed.cartItems.length > 0) {
        setCartItems(parsed.cartItems)
      }
      if (parsed.selectedCustomer) {
        setSelectedCustomer(parsed.selectedCustomer)
      }
      if (parsed.payingForSomeoneElse !== undefined) {
        setPayingForSomeoneElse(parsed.payingForSomeoneElse)
      }
      if (parsed.beneficiaryCustomer) {
        setBeneficiaryCustomer(parsed.beneficiaryCustomer)
      }
      if (parsed.cartItems?.length > 0) {
        setPosStep('CHECKOUT')
      } else if (parsed.selectedCustomer) {
        setPosStep('CART_BUILDER')
      }
      alert(isEn ? '✓ Saved cart restored' : '✓ Đã khôi phục giỏ hàng đã lưu')
    } catch {
      alert(isEn ? 'Failed to restore cart' : 'Không thể khôi phục giỏ hàng')
    }
  }

  // --------------------------------------------------------------------------
  // Checkout Mutation
  // --------------------------------------------------------------------------

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      if (cartItems.length === 0) {
        throw new Error(isEn ? 'Please add at least one item to cart' : 'Vui lòng thêm sản phẩm vào giỏ hàng')
      }
      if (paymentMethod === 'FREE' || paymentMethod === 'MEMBERSHIP' || paymentMethod === 'GIFT_CARD') {
        throw new Error(isEn ? 'Use the verified redemption or complimentary flow for this payment.' : 'Vui lòng dùng luồng xác nhận miễn phí hoặc quy đổi quyền lợi tương ứng.')
      }

      const isPayingLater = hasAnyPayLater || paymentMethod === 'PAY_LATER'

      let effectiveMethod: 'CASH' | 'VIETQR' | 'PAY_LATER' = 'CASH'
      if (isPayingLater) {
        effectiveMethod = 'PAY_LATER'
      } else if (paymentMethod === 'CASH') {
        effectiveMethod = 'CASH'
      } else if (paymentMethod === 'OTHER') {
        effectiveMethod = 'VIETQR'
      } else {
        throw new Error(isEn ? 'Payment method is unavailable.' : 'Phương thức thanh toán chưa khả dụng.')
      }

      if (effectiveMethod === 'CASH' && typeof cashGiven === 'number' && cashGiven < finalTotal) {
        throw new Error(isEn ? 'Cash given is less than total amount' : 'Số tiền khách đưa chưa đủ thanh toán')
      }

      const notesParts: string[] = []
      if (payingForSomeoneElse && beneficiaryCustomer) {
        notesParts.push(
          `Payer: ${selectedCustomer?.fullName} | Paid for: ${beneficiaryCustomer.fullName} (${beneficiaryCustomer.email || beneficiaryCustomer.phone || ''})`
        )
      }

      const payload = {
        customerId: selectedCustomer?.id || null,
        cartItems: cartItems.map((item) => ({
          itemId: item.originalId,
          itemName: item.name,
          itemType: item.itemType,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          ...(item.giftCardCode ? { giftCardCode: item.giftCardCode } : {}),
          ...(item.giftCardExpiresAt ? { giftCardExpiresAt: item.giftCardExpiresAt } : {}),
          discountAmount: 0,
        })),
        paymentMethod: effectiveMethod,
        discountCode: !isPayingLater ? appliedDiscount?.code : undefined,
        discountAmount: isPayingLater ? 0 : discountAmount,
        amountPaid:
          effectiveMethod === 'CASH' && typeof cashGiven === 'number'
            ? cashGiven
            : isPayingLater || effectiveMethod === 'VIETQR'
            ? 0
            : finalTotal,
        notes: notesParts.length > 0 ? notesParts.join(' | ') : undefined,
      }

      const res = await fetch('/api/pos/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || json.message || (isEn ? 'Checkout failed' : 'Thanh toán thất bại'))
      }
      return json.data as PosCheckoutResult
    },
    onSuccess: (data) => {
      setReceiptData(data)
      clearAllCart()
      queryClient.invalidateQueries({ queryKey: ['pos-customer-entitlements'] })
      queryClient.invalidateQueries({ queryKey: ['pos-inventory'] })
      queryClient.invalidateQueries({ queryKey: ['pos-gift-cards'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] })
    },
    onError: (err: Error) => {
      alert(err.message)
    },
  })

  // Selected class record for Class tab
  const activeSelectedClass = useMemo(() => {
    return classesData.find((c) => c.id === selectedClassId) || classesData[0] || null
  }, [classesData, selectedClassId])

  // Sync class price input whenever activeSelectedClass changes
  useEffect(() => {
    if (activeSelectedClass) {
      const fee = activeSelectedClass.enrollmentFeeAmount ?? activeSelectedClass.defaultPrice
      if (fee !== undefined && fee !== null && fee > 0) {
        setClassPriceInput(fee.toString())
      } else {
        setClassPriceInput('')
      }
    }
  }, [activeSelectedClass])

  // Filtered classes in SelectClassModal
  const filteredModalClasses = useMemo(() => {
    return classesData.filter((cls) => {
      if (classModalSearch.trim()) {
        const q = classModalSearch.toLowerCase()
        const matches =
          cls.name.toLowerCase().includes(q) ||
          cls.instructorName?.toLowerCase().includes(q) ||
          cls.teacherName?.toLowerCase().includes(q)
        if (!matches) return false
      }
      if (classModalDate) {
        const clsDate = cls.startAt.slice(0, 10)
        if (clsDate !== classModalDate) return false
      }
      const clsTime = new Date(cls.startAt).getTime()
      if (classModalFilter === 'UPCOMING') {
        if (clsTime < Date.now() - 3600000) return false
      } else if (classModalFilter === 'PAST') {
        if (clsTime >= Date.now() - 3600000) return false
      }
      return true
    })
  }, [classesData, classModalSearch, classModalDate, classModalFilter])

  // Paged classes (6 per page)
  const pagedModalClasses = useMemo(() => {
    const start = (classModalPage - 1) * 6
    return filteredModalClasses.slice(start, start + 6)
  }, [filteredModalClasses, classModalPage])

  useEffect(() => {
    setClassModalPage(1)
  }, [classModalSearch, classModalDate, classModalFilter])

  // --------------------------------------------------------------------------
  if (isCreatingProduct) {
    return (
      <CreateProductView
        onBack={() => {
          setIsCreatingProduct(false)
          router.push('/pos')
        }}
        onSuccess={() => {
          setIsCreatingProduct(false)
          queryClient.invalidateQueries({ queryKey: ['pos-inventory'] })
          router.push('/pos')
        }}
        isEn={isEn}
      />
    )
  }

  return (
    <div className="space-y-6 font-inter max-w-6xl mx-auto pb-16 text-[var(--text-primary)]">
      {/* ── 1. Top Header Row (Point of sale, Cart, Actions) ── */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          {isEn ? 'Point of sale' : 'Bán hàng tại quầy (POS)'}
        </h1>

        <div className="flex items-center gap-2 relative">
          {/* Hardware Scanner Toast */}
          {scannerNotification && (
            <div className="absolute right-32 top-1.5 px-3 py-1 bg-[var(--state-success-bg)] border border-[var(--state-success-border)] text-[var(--state-success-text)] text-xs font-semibold rounded-lg shadow-sm animate-in fade-in flex items-center gap-1.5 whitespace-nowrap">
              <Barcode size={16} />
              <span>{scannerNotification}</span>
            </div>
          )}

          {/* Cart Icon Button */}
          <button
            type="button"
            onClick={() => {
              if (cartItems.length > 0) setPosStep('CHECKOUT')
              else if (selectedCustomer) setPosStep('CART_BUILDER')
            }}
            className="p-2.5 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] hover:bg-[var(--brand-primary)]/20 transition relative cursor-pointer"
            title={isEn ? 'Cart' : 'Giỏ hàng'}
          >
            <ShoppingCart size={20} weight="bold" />
            {cartItems.length > 0 && (
              <span className="absolute -top-1 -right-1 h-5 w-5 bg-[#5B51D8] text-white text-[11px] font-bold rounded-full flex items-center justify-center shadow-xs">
                {cartItems.reduce((acc, i) => acc + i.quantity, 0)}
              </span>
            )}
          </button>

          {/* Actions Dropdown Button */}
          <div className="relative" ref={actionsMenuRef}>
            <button
              type="button"
              onClick={() => setIsActionsMenuOpen((prev) => !prev)}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] hover:bg-[var(--brand-primary)]/20 text-xs sm:text-sm font-semibold transition cursor-pointer"
            >
              <span>{isEn ? 'Actions' : 'Thao tác'}</span>
              <DotsThreeVertical size={18} weight="bold" />
            </button>

            {isActionsMenuOpen && (
              <div className="absolute right-0 mt-2 w-52 bg-[var(--bg-surface)] rounded-xl shadow-xl border border-[var(--border-subtle)] py-1.5 z-40 text-xs text-[var(--text-secondary)] animate-in fade-in zoom-in-95">
                <button
                  type="button"
                  onClick={() => {
                    clearAllCart()
                    setIsActionsMenuOpen(false)
                  }}
                  className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <Trash size={15} className="text-[var(--state-danger-text)]" />
                  <span>{isEn ? 'Clear cart' : 'Xóa sạch giỏ hàng'}</span>
                </button>

                {hasSavedCart && (
                  <button
                    type="button"
                    onClick={() => {
                      handleRestoreSavedCart()
                      setIsActionsMenuOpen(false)
                    }}
                    className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer text-[var(--brand-text)]"
                  >
                    <ArrowClockwise size={15} />
                    <span>{isEn ? 'Restore saved cart' : 'Khôi phục giỏ hàng đã lưu'}</span>
                  </button>
                )}

                {receiptData && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false)
                    }}
                    className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer"
                  >
                    <Printer size={15} className="text-[var(--brand-text)]" />
                    <span>{isEn ? 'Print last receipt' : 'In lại hóa đơn vừa rồi'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    router.push('/pos/products/new')
                    setIsActionsMenuOpen(false)
                  }}
                  className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer text-[var(--brand-text)] font-medium"
                >
                  <Plus size={15} weight="bold" />
                  <span>{isEn ? 'Create new product' : 'Tạo sản phẩm mới'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    router.push('/pos?tab=transactions')
                    setIsActionsMenuOpen(false)
                  }}
                  className="w-full px-4 py-2.5 text-left hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <ArrowSquareOut size={15} className="text-[var(--text-muted)]" />
                  <span>{isEn ? 'Sales history' : 'Lịch sử giao dịch'}</span>
                </button>

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <div className="px-4 py-2 text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                  <Barcode size={15} />
                  <span>{isEn ? 'Barcode scanner active' : 'Đang bật quét mã vạch'}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── 2. Customer Card (Image 1 Parity) ── */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {isEn ? 'Customer' : 'Khách hàng'}
          </h3>
          {selectedCustomer && posStep !== 'CUSTOMER' && (
            <button
              type="button"
              onClick={() => {
                setSelectedCustomer(null)
                setPosStep('CUSTOMER')
              }}
              className="text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
            >
              {isEn ? 'Change customer' : 'Đổi khách hàng'}
            </button>
          )}
        </div>

        {/* Primary Customer Picker Row with '+' button */}
        <div className="flex items-center gap-2.5" ref={customerPickerRef}>
          <div className="relative flex-1 max-w-sm">
            {selectedCustomer ? (
              <div
                onClick={() => setIsCustomerDropdownOpen((prev) => !prev)}
                className="flex items-center justify-between border border-[var(--border-strong)] rounded-xl px-3 py-2 bg-[var(--bg-surface)] hover:border-[var(--border-strong)] transition cursor-pointer select-none"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[var(--bg-surface-muted)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
                    <User size={18} weight="bold" />
                  </div>
                  <div className="truncate">
                    <p className="text-xs font-semibold text-[var(--text-primary)] leading-tight truncate">
                      {selectedCustomer.fullName}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] leading-tight truncate">
                      {selectedCustomer.email || selectedCustomer.phone || (isEn ? 'No contact' : 'Chưa có liên hệ')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 text-[var(--text-muted)] ml-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedCustomer(null)
                      setPosStep('CUSTOMER')
                    }}
                    className="p-1 hover:text-[var(--text-primary)] transition cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                  <div className="h-4 w-px bg-[var(--border-default)]" />
                  <CaretDown size={14} />
                </div>
              </div>
            ) : (
              <div
                onClick={() => setIsCustomerDropdownOpen(true)}
                className="flex items-center justify-between border border-dashed border-[var(--border-strong)] rounded-xl px-3 py-2.5 bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] text-xs transition cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <MagnifyingGlass size={16} />
                  <span>{isEn ? 'Select or search customer...' : 'Chọn hoặc tìm khách hàng...'}</span>
                </div>
                <CaretDown size={14} />
              </div>
            )}

            {/* Customer Dropdown */}
            {isCustomerDropdownOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-full bg-[var(--bg-surface)] rounded-xl shadow-xl border border-[var(--border-subtle)] p-2 z-30 animate-in fade-in zoom-in-95">
                <input
                  type="text"
                  value={customerSearchQuery}
                  onChange={(e) => setCustomerSearchQuery(e.target.value)}
                  placeholder={isEn ? 'Search name, phone, email...' : 'Tìm theo tên, sđt, email...'}
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-[var(--border-default)] mb-2 focus:outline-none focus:ring-1 focus:ring-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  autoFocus
                />
                <div className="max-h-52 overflow-y-auto space-y-1">
                  {customersData.length === 0 ? (
                    <div className="p-3 text-center text-xs text-[var(--text-muted)]">
                      {isEn ? 'No customer found' : 'Không tìm thấy khách hàng'}
                    </div>
                  ) : (
                    customersData.map((c) => (
                      <div
                        key={c.id}
                        onClick={() => {
                          setSelectedCustomer(c)
                          setIsCustomerDropdownOpen(false)
                          if (posStep === 'CUSTOMER') setPosStep('CART_BUILDER')
                        }}
                        className="p-2 rounded-lg hover:bg-[var(--brand-surface)] transition flex items-center justify-between cursor-pointer"
                      >
                        <div>
                          <p className="text-xs font-semibold text-[var(--text-primary)]">{c.fullName}</p>
                          <p className="text-[10.5px] text-[var(--text-muted)]">{c.email || c.phone}</p>
                        </div>
                        {selectedCustomer?.id === c.id && (
                          <Check size={14} className="text-[var(--brand-text)]" weight="bold" />
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Quick-Add '+' Button (Image 1 Parity) */}
          <button
            type="button"
            onClick={() => {
              setCreateCustomerTarget('PRIMARY')
              setNewCustFirstName('')
              setNewCustLastName('')
              setNewCustEmail('')
              setNewCustPhone('')
              setIsCreateCustomerModalOpen(true)
            }}
            className="p-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition cursor-pointer shrink-0"
            title={isEn ? 'Create a new customer' : 'Thêm nhanh khách hàng mới'}
          >
            <Plus size={18} weight="bold" />
          </button>

          {/* Standalone Customer Preview Eye Button */}
          {selectedCustomer && (
            <button
              type="button"
              onClick={() => setPreviewCustomer(selectedCustomer)}
              className="p-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition cursor-pointer shrink-0"
              title={isEn ? 'View customer profile' : 'Xem hồ sơ khách hàng'}
            >
              <Eye size={18} />
            </button>
          )}
        </div>

        {/* Checkbox: Paying for someone else */}
        <div className="pt-1">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={payingForSomeoneElse}
              onChange={(e) => setPayingForSomeoneElse(e.target.checked)}
              className="w-4 h-4 rounded text-[var(--brand-text)] border-[var(--border-strong)] focus:ring-[#5B51D8]"
            />
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {isEn ? 'Paying for someone else' : 'Thanh toán hộ người khác'}
            </span>
          </label>
        </div>

        {/* Conditional Beneficiary Customer Picker */}
        {payingForSomeoneElse && (
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2 animate-in fade-in">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              {isEn ? 'Who is being paid for?' : 'Thanh toán cho ai?'}
            </p>

            <div className="flex items-center gap-2.5" ref={beneficiaryPickerRef}>
              <div className="relative flex-1 max-w-sm">
                {beneficiaryCustomer ? (
                  <div
                    onClick={() => setIsBeneficiaryDropdownOpen((prev) => !prev)}
                    className="flex items-center justify-between border border-[var(--border-strong)] rounded-xl px-3 py-2 bg-[var(--bg-surface)] hover:border-[var(--border-strong)] transition cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-[var(--bg-surface-muted)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
                        <User size={18} weight="bold" />
                      </div>
                      <div className="truncate">
                        <p className="text-xs font-semibold text-[var(--text-primary)] leading-tight truncate">
                          {beneficiaryCustomer.fullName}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] leading-tight truncate">
                          {beneficiaryCustomer.email || beneficiaryCustomer.phone || (isEn ? 'No contact' : 'Chưa có liên hệ')}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 text-[var(--text-muted)] ml-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setBeneficiaryCustomer(null)
                        }}
                        className="p-1 hover:text-[var(--text-primary)] transition cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                      <div className="h-4 w-px bg-[var(--border-default)]" />
                      <CaretDown size={14} />
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={() => setIsBeneficiaryDropdownOpen(true)}
                    className="flex items-center justify-between border border-dashed border-[var(--border-strong)] rounded-xl px-3 py-2.5 bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] text-xs transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <MagnifyingGlass size={16} />
                      <span>{isEn ? 'Select beneficiary...' : 'Chọn người được thanh toán...'}</span>
                    </div>
                    <CaretDown size={14} />
                  </div>
                )}

                {/* Beneficiary Dropdown */}
                {isBeneficiaryDropdownOpen && (
                  <div className="absolute left-0 top-full mt-1.5 w-full bg-[var(--bg-surface)] rounded-xl shadow-xl border border-[var(--border-subtle)] p-2 z-30 animate-in fade-in zoom-in-95">
                    <div className="max-h-52 overflow-y-auto space-y-1">
                      {customersData.map((c) => (
                        <div
                          key={c.id}
                          onClick={() => {
                            setBeneficiaryCustomer(c)
                            setIsBeneficiaryDropdownOpen(false)
                          }}
                          className="p-2 rounded-lg hover:bg-[var(--brand-surface)] transition flex items-center justify-between cursor-pointer"
                        >
                          <div>
                            <p className="text-xs font-semibold text-[var(--text-primary)]">{c.fullName}</p>
                            <p className="text-[10.5px] text-[var(--text-muted)]">{c.email || c.phone}</p>
                          </div>
                          {beneficiaryCustomer?.id === c.id && (
                            <Check size={14} className="text-[var(--brand-text)]" weight="bold" />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Beneficiary Quick-Add '+' Button */}
              <button
                type="button"
                onClick={() => {
                  setCreateCustomerTarget('BENEFICIARY')
                  setNewCustFirstName('')
                  setNewCustLastName('')
                  setNewCustEmail('')
                  setNewCustPhone('')
                  setIsCreateCustomerModalOpen(true)
                }}
                className="p-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition cursor-pointer shrink-0"
                title={isEn ? 'Create new beneficiary customer' : 'Thêm nhanh người được thanh toán'}
              >
                <Plus size={18} weight="bold" />
              </button>

              {beneficiaryCustomer && (
                <button
                  type="button"
                  onClick={() => setPreviewCustomer(beneficiaryCustomer)}
                  className="p-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition cursor-pointer shrink-0"
                  title={isEn ? 'View beneficiary profile' : 'Xem hồ sơ người thụ hưởng'}
                >
                  <Eye size={18} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── STEP 1 GATE: If no customer selected yet, STOP here (do not show subsequent steps) ── */}
      {(!selectedCustomer || posStep === 'CUSTOMER') && (
        <div className="p-8 text-center bg-[var(--bg-surface-muted)] border border-dashed border-[var(--border-default)] rounded-2xl">
          <p className="text-xs text-[var(--text-muted)]">
            {isEn
              ? 'Please select or create a customer above to proceed with adding items and checkout.'
              : 'Vui lòng chọn hoặc thêm khách hàng ở trên để tiếp tục chọn sản phẩm và thanh toán.'}
          </p>
        </div>
      )}

      {/* ── STEP 2: CART BUILDER (Image Parity) ── */}
      {selectedCustomer && posStep === 'CART_BUILDER' && (
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] shadow-xs animate-in fade-in overflow-hidden">
          {/* Card Header: 'Cart' */}
          <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'Cart' : 'Giỏ hàng'}
            </h3>
          </div>

          {/* Two-Column Grid: Left Categories + Right Selected Details */}
          <div className="p-5 md:p-6 flex flex-col md:flex-row gap-6 md:gap-8 items-start">
            {/* Left Column: 8 category buttons */}
            <div className="w-full md:w-56 lg:w-60 shrink-0 space-y-2">
              {[
                { key: 'MEMBERSHIP', label: isEn ? 'Membership' : 'Gói hội viên', icon: Tag },
                { key: 'PRODUCT', label: isEn ? 'Product' : 'Sản phẩm', icon: Bag },
                { key: 'GIFT_CARD', label: isEn ? 'Gift card' : 'Thẻ quà tặng', icon: Gift },
              ].map((cat) => {
                const Icon = cat.icon
                const isActive = selectedCategory === cat.key

                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setSelectedCategory(cat.key as PosCategory)}
                    className={`w-full px-3.5 py-2.5 rounded-lg text-xs sm:text-sm transition cursor-pointer flex items-center gap-3 text-left ${
                      isActive
                        ? 'border border-[#5B51D8] bg-[var(--brand-surface)] text-[var(--brand-text)] font-medium'
                        : 'border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] font-normal'
                    }`}
                  >
                    <Icon size={18} weight={isActive ? 'bold' : 'regular'} className="shrink-0" />
                    <span>{cat.label}</span>
                  </button>
                )
              })}
            </div>

            {/* Right Column: Active Category Form + Action Buttons */}
            <div className="flex-1 w-full min-w-0 flex flex-col justify-between self-stretch min-h-[320px]">
              <div>
                {/* Tab 1: Class (Image Parity) */}
                {selectedCategory === 'CLASS' && (
                  <div className="space-y-4">
                    <h4 className="text-sm font-medium text-[var(--text-primary)]">
                      {isEn ? 'Class' : 'Lớp học'}
                    </h4>

                    <div className="flex items-center gap-2.5 max-w-lg">
                      <div
                        onClick={() => setIsSelectClassModalOpen(true)}
                        className="flex-1 flex items-center justify-between border border-[var(--border-strong)] rounded-lg px-3.5 py-2.5 bg-[var(--bg-surface)] hover:border-[var(--border-strong)] transition cursor-pointer select-none"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="text-sm font-normal text-[var(--text-primary)] truncate">
                            {activeSelectedClass ? activeSelectedClass.name : (isEn ? 'Private Class' : 'Lớp riêng tư')}
                          </p>
                          <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                            {activeSelectedClass?.startAt
                              ? formatStuvinDateTime(activeSelectedClass.startAt, isEn)
                              : (isEn ? 'Select a class schedule' : 'Chọn lịch lớp học')}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setIsSelectClassModalOpen(true)
                          }}
                          className="p-1.5 rounded-md bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition shrink-0 cursor-pointer"
                          title={isEn ? 'Change class' : 'Đổi lớp'}
                        >
                          <PencilSimple size={16} />
                        </button>
                      </div>

                      {/* '+' Button with Tooltip 'New class' */}
                      <div className="relative group shrink-0">
                        <button
                          type="button"
                          onClick={() => router.push('/classes')}
                          className="p-2.5 rounded-lg bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition cursor-pointer"
                          title={isEn ? 'New class' : 'Thêm lớp mới'}
                        >
                          <Plus size={18} />
                        </button>
                        <div className="absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 bg-[var(--bg-surface)] text-[var(--text-secondary)] text-[11px] font-medium rounded-lg shadow-md border border-[var(--border-subtle)] opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                          {isEn ? 'New class' : 'Thêm lớp mới'}
                          <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-white" />
                        </div>
                      </div>
                    </div>

                    {/* Price Row: Price $ [ 33 ] */}
                    <div className="flex items-center gap-6 mt-4">
                      <span className="text-sm font-normal text-[var(--text-primary)] w-12">
                        {isEn ? 'Price' : 'Giá bán'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-normal text-[var(--text-secondary)]">$</span>
                        <input
                          type="text"
                          value={classPriceInput}
                          onChange={(e) => setClassPriceInput(e.target.value)}
                          className="w-32 px-3 py-1.5 text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8]"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Tab 2: Membership */}
                {selectedCategory === 'MEMBERSHIP' && (
                  <div className="space-y-4">
                    <h4 className="text-sm font-medium text-[var(--text-primary)]">
                      {isEn ? 'Membership' : 'Gói hội viên'}
                    </h4>

                    <div className="flex items-center gap-2.5 max-w-lg">
                      {offeringsData.length === 0 ? (
                        <div className="flex-1 px-3.5 py-2.5 rounded-lg bg-[var(--bg-surface-muted)] text-[var(--text-muted)] text-xs">
                          {isEn ? "You don't have any memberships yet." : 'Chưa có gói hội viên nào.'}
                        </div>
                      ) : (
                        <select
                          value={selectedOfferingId}
                          onChange={(e) => setSelectedOfferingId(e.target.value)}
                          className="flex-1 px-3.5 py-2.5 text-xs sm:text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] text-[var(--text-primary)]"
                        >
                          {offeringsData.map((off) => (
                            <option key={off.id} value={off.id}>
                              {off.name} — {formatMoney(off.prices?.[0]?.amount ? Number(off.prices[0].amount) : 2200000, 'VND')}
                            </option>
                          ))}
                        </select>
                      )}

                      {/* '+' Button with Tooltip 'New membership' */}
                      <div className="relative group shrink-0">
                        <button
                          type="button"
                          onClick={() => router.push('/memberships')}
                          className="p-2.5 rounded-lg bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition cursor-pointer"
                          title={isEn ? 'New membership' : 'Thêm gói hội viên'}
                        >
                          <Plus size={18} />
                        </button>
                        <div className="absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 bg-[var(--bg-surface)] text-[var(--text-secondary)] text-[11px] font-medium rounded-lg shadow-md border border-[var(--border-subtle)] opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                          {isEn ? 'New membership' : 'Thêm gói hội viên'}
                          <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-white" />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Tab 3: Gift card */}
                {selectedCategory === 'GIFT_CARD' && (
                  <div className="space-y-4 max-w-xl">
                    <h4 className="text-sm font-medium text-[var(--text-primary)]">
                      {isEn ? 'Gift card' : 'Thẻ quà tặng'}
                    </h4>

                    {(
                      <div className="space-y-3.5">
                        <div>
                          <label className="text-xs font-semibold text-[var(--text-primary)] block mb-1">
                            {isEn ? 'Gift card number' : 'Mã thẻ quà tặng'}
                          </label>
                          <input
                            type="text"
                            value={giftCardNumberInput}
                            onChange={(e) => setGiftCardNumberInput(e.target.value)}
                            placeholder={isEn ? 'e.g. GC-STV-500K' : 'VD: GC-STV-500K'}
                            className="w-full px-3.5 py-2 text-xs rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono uppercase text-[var(--text-primary)]"
                          />
                          <p className="text-[11px] text-[var(--text-muted)] mt-1">
                            {isEn
                              ? 'This is the promo code that the customer will use when applying the card. If you have a physical card with a code, enter it here. Leave this empty if you want the code to be auto-generated.'
                              : 'Mã voucher quà tặng mà khách dùng để thanh toán. Để trống nếu muốn hệ thống tự động sinh mã ngẫu nhiên.'}
                          </p>
                        </div>

                        <div>
                          <label className="text-xs font-semibold text-[var(--text-primary)] block mb-1">
                            {isEn ? 'Amount loaded' : 'Mệnh giá nạp vào thẻ'}
                          </label>
                          <div className="relative">
                            <span className="absolute left-3 top-2 text-xs text-[var(--text-muted)] font-medium">₫</span>
                            <input
                              type="number"
                              value={giftCardAmountLoaded}
                              onChange={(e) => setGiftCardAmountLoaded(e.target.value === '' ? '' : Number(e.target.value))}
                              placeholder="500000"
                              className="w-full pl-7 pr-3.5 py-2 text-xs rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                            />
                          </div>
                          <p className="text-[11px] text-[var(--text-muted)] mt-1">
                            {isEn
                              ? 'The customer will be able to apply this gift card when making purchases online or when you sell something through the Point of Sale.'
                              : 'Khách hàng có thể sử dụng thẻ quà tặng này khi mua hàng trực tuyến hoặc tại quầy POS.'}
                          </p>
                        </div>

                        <div>
                          <label className="text-xs font-semibold text-[var(--text-primary)] block mb-1">
                            {isEn ? 'Expiration' : 'Ngày hết hạn'}
                          </label>
                          <input
                            type="date"
                            value={giftCardExpiration}
                            onChange={(e) => setGiftCardExpiration(e.target.value)}
                            className="w-full px-3.5 py-2 text-xs rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                          />
                          <p className="text-[11px] text-[var(--text-muted)] mt-1">
                            {isEn ? 'Leave empty if this gift card never expires.' : 'Để trống nếu thẻ quà tặng không bao giờ hết hạn.'}
                          </p>
                        </div>

                      </div>
                    )}
                  </div>
                )}

                {/* Tab 4: Product */}
                {selectedCategory === 'PRODUCT' && (
                  <div className="space-y-4 max-w-lg">
                    <h4 className="text-sm font-medium text-[var(--text-primary)]">
                      {isEn ? 'Product' : 'Sản phẩm bán lẻ'}
                    </h4>

                    <div className="flex items-center gap-2.5">
                      {inventoryData.length === 0 ? (
                        <div className="flex-1 px-3.5 py-2.5 rounded-lg bg-[var(--bg-surface-muted)] text-[var(--text-muted)] text-xs">
                          {isEn ? "You don't have any products yet." : 'Chưa có sản phẩm nào.'}
                        </div>
                      ) : (
                        <select
                          value={selectedProductId}
                          onChange={(e) => setSelectedProductId(e.target.value)}
                          className="flex-1 px-3.5 py-2.5 text-xs sm:text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] text-[var(--text-primary)]"
                        >
                          {inventoryData.map((prod) => (
                            <option key={prod.id} value={prod.id}>
                              {prod.name} (SKU: {prod.sku}) — {formatMoney(prod.retailPrice, 'VND')} [{isEn ? 'Stock' : 'Kho'}: {prod.currentStock}]
                            </option>
                          ))}
                        </select>
                      )}

                      {/* '+' Button with Tooltip 'New product' */}
                      <div className="relative group shrink-0">
                        <button
                          type="button"
                          onClick={() => router.push('/pos/products/new')}
                          className="p-2.5 rounded-lg bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition cursor-pointer"
                          title={isEn ? 'New product' : 'Thêm sản phẩm mới'}
                        >
                          <Plus size={18} />
                        </button>
                        <div className="absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 bg-[var(--bg-surface)] text-[var(--text-secondary)] text-[11px] font-medium rounded-lg shadow-md border border-[var(--border-subtle)] opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-20">
                          {isEn ? 'New product' : 'Thêm sản phẩm mới'}
                          <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-white" />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <label className="text-xs text-[var(--text-secondary)] font-medium">{isEn ? 'Quantity:' : 'Số lượng:'}</label>
                      <input
                        type="number"
                        min="1"
                        value={productQuantity}
                        onChange={(e) => setProductQuantity(Number(e.target.value))}
                        className="w-20 px-3 py-1.5 text-xs rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                )}

                {/* Tab 5: Appointment */}
                {selectedCategory === 'APPOINTMENT' && (
                  <div className="space-y-4 max-w-lg">
                    <h4 className="text-sm font-medium text-[var(--text-primary)]">
                      {isEn ? 'Appointment' : 'Lịch hẹn'}
                    </h4>
                    <select
                      value={selectedServiceId}
                      onChange={(e) => setSelectedServiceId(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] text-[var(--text-primary)]"
                    >
                      {appointmentServicesData.map((srv) => (
                        <option key={srv.id} value={srv.id}>
                          {srv.name} ({srv.durationMinutes ?? 60} {isEn ? 'min' : 'phút'}) — {formatMoney(srv.price, 'VND')}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Tab 6: Tip */}
                {selectedCategory === 'TIP' && (
                  <div className="space-y-4 max-w-lg">
                    <h4 className="text-sm font-medium text-[var(--text-primary)]">
                      {isEn ? 'Tip' : 'Tiền tip'}
                    </h4>
                    <div className="flex gap-2">
                      {[10, 15, 20].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            setTipSelection(pct)
                            setCustomTipAmount('')
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                            tipSelection === pct
                              ? 'border-[#5B51D8] bg-[var(--brand-surface)] text-[var(--brand-text)]'
                              : 'border-[var(--border-default)] text-[var(--text-secondary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          {pct}% ({formatMoney(Math.round((subTotal * pct) / 100) || 0, 'VND')})
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setTipSelection('custom')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                          tipSelection === 'custom'
                            ? 'border-[#5B51D8] bg-[var(--brand-surface)] text-[var(--brand-text)]'
                            : 'border-[var(--border-default)] text-[var(--text-secondary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        {isEn ? 'Custom' : 'Tùy chọn'}
                      </button>
                    </div>

                    {tipSelection === 'custom' && (
                      <input
                        type="number"
                        value={customTipAmount}
                        onChange={(e) => setCustomTipAmount(e.target.value)}
                        placeholder={isEn ? 'Enter tip amount (VND)...' : 'Nhập số tiền tip (VND)...'}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      />
                    )}
                  </div>
                )}

                {/* Tab 7: Money Credits */}
                {selectedCategory === 'MONEY_CREDITS' && (
                  <div className="space-y-4 max-w-lg">
                    <h4 className="text-sm font-medium text-[var(--text-primary)]">
                      {isEn ? 'Money Credits' : 'Nạp tiền ví tài khoản'}
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {[200000, 500000, 1000000, 2000000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setMoneyCreditAmount(amt)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                            moneyCreditAmount === amt
                              ? 'border-[#5B51D8] bg-[var(--brand-surface)] text-[var(--brand-text)]'
                              : 'border-[var(--border-default)] text-[var(--text-secondary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          {formatMoney(amt, 'VND')}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Tab 8: Class/Appointments Credits */}
                {selectedCategory === 'CLASS_APPOINTMENT_CREDITS' && (
                  <div className="space-y-4 max-w-lg">
                    <h4 className="text-sm font-medium text-[var(--text-primary)]">
                      {isEn ? 'Class/Appointments Credits' : 'Gói lượt lớp học / Lịch hẹn'}
                    </h4>

                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-[var(--text-primary)] block">
                        {isEn ? 'Number of credits:' : 'Số lượng tín chỉ:'}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {[5, 10, 20, 50].map((qty) => (
                          <button
                            key={qty}
                            type="button"
                            onClick={() => {
                              setClassCreditsQuantity(qty)
                              setClassCreditsPrice(0)
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                              classCreditsQuantity === qty
                                ? 'border-[#5B51D8] bg-[var(--brand-surface)] text-[var(--brand-text)]'
                                : 'border-[var(--border-default)] text-[var(--text-secondary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                            }`}
                          >
                            {qty} {isEn ? 'Credits' : 'Buổi'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-6 pt-2">
                      <span className="text-sm font-normal text-[var(--text-primary)] w-16">
                        {isEn ? 'Price' : 'Giá tiền'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-normal text-[var(--text-secondary)]">₫</span>
                        <input
                          type="number"
                          value={classCreditsPrice}
                          onChange={(e) => setClassCreditsPrice(Number(e.target.value) || 0)}
                          className="w-40 px-3 py-1.5 text-sm rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8]"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Buttons: Cancel and '+ Add to cart' */}
              <div className="flex items-center justify-end gap-4 pt-6 mt-auto">
                <button
                  type="button"
                  onClick={() => {
                    if (cartItems.length > 0) {
                      setPosStep('CHECKOUT')
                    } else {
                      setSelectedCustomer(null)
                      setPosStep('CUSTOMER')
                    }
                  }}
                  className="px-4 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>

                <button
                  type="button"
                  onClick={handleAddItemToCart}
                  className="px-5 py-2.5 rounded-lg bg-[#5B51D8] hover:bg-[#4F46E5] text-white text-sm font-medium flex items-center gap-2 transition shadow-xs cursor-pointer"
                >
                  <ShoppingCart size={16} weight="bold" />
                  <span>{isEn ? 'Add to cart' : 'Thêm vào giỏ'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── STEP 3: CHECKOUT / PAYMENT (Image 6 Parity) ── */}
      {selectedCustomer && posStep === 'CHECKOUT' && (
        <div className="space-y-6 animate-in fade-in">
          {/* Light Blue Cross-Sell Banner (STUVIN Standard) */}
          {hasScheduledSession && (
            <div className="bg-[var(--state-info-bg)] border border-[var(--state-info-border)] text-[var(--state-info-text)] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm shadow-xs animate-in fade-in">
              <span>
                {isEn
                  ? 'Is the customer also buying a membership? You can automatically pay for this cart item with a new membership.'
                  : 'Khách hàng có mua thêm thẻ tập không? Bạn có thể tự động thanh toán buổi tập này bằng thẻ tập mới.'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('MEMBERSHIP')
                  setPosStep('CART_BUILDER')
                }}
                className="px-4 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--state-info-text)] border border-[var(--state-info-border)] font-semibold text-xs whitespace-nowrap transition cursor-pointer self-start sm:self-auto"
              >
                {isEn ? 'Pay with a new membership' : 'Thanh toán bằng gói hội viên mới'}
              </button>
            </div>
          )}

          {/* Cart Card (Image 6 Parity) */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-5 shadow-xs space-y-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] pb-3 border-b border-[var(--border-subtle)]">
              {isEn ? 'Cart' : 'Giỏ hàng'}
            </h3>

            {cartItems.length > 0 ? (
              <div className="space-y-3">
                {cartItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                        {item.category === 'CLASS' && <CalendarBlank size={20} weight="bold" />}
                        {item.category === 'MEMBERSHIP' && <Tag size={20} weight="bold" />}
                        {item.category === 'APPOINTMENT' && <Clock size={20} weight="bold" />}
                        {item.category === 'PRODUCT' && <Bag size={20} weight="bold" />}
                        {item.category === 'GIFT_CARD' && <Gift size={20} weight="bold" />}
                        {item.category === 'TIP' && <CoinVertical size={20} weight="bold" />}
                        {item.category === 'MONEY_CREDITS' && <Coins size={20} weight="bold" />}
                        {item.category === 'CLASS_APPOINTMENT_CREDITS' && <Ticket size={20} weight="bold" />}
                      </div>

                      <div className="min-w-0 truncate">
                        <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate">
                          {item.name}
                          {item.quantity > 1 && ` (x${item.quantity})`}
                        </p>
                        {item.subtitle && (
                          <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                            {item.subtitle}
                          </p>
                        )}
                        {item.tipAmount && item.tipAmount > 0 && (
                          <p className="text-[11px] font-semibold text-[var(--state-success-text)] mt-0.5">
                            + {isEn ? 'Tip' : 'Tiền boa'}: {formatMoney(item.tipAmount, 'VND')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 self-end sm:self-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setAddTipModalItemId(item.id)
                          setTipInputAmount(50000)
                        }}
                        className="text-xs font-semibold text-[var(--brand-text)] hover:underline px-1 cursor-pointer"
                      >
                        {isEn ? 'Add tip' : 'Thêm tiền boa'}
                      </button>

                      <span className="text-xs font-bold text-[var(--text-primary)] px-2">
                        {formatMoney(item.unitPrice * item.quantity, 'VND')}
                      </span>

                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        className="p-1.5 rounded-lg bg-[var(--state-danger-bg)] hover:opacity-85 text-[var(--state-danger-text)] border border-[var(--state-danger-border)] transition cursor-pointer"
                        title={isEn ? 'Remove item' : 'Xóa mục'}
                      >
                        <Trash size={16} />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setEditItemModal({
                            id: item.id,
                            price: item.unitPrice,
                            quantity: item.quantity,
                          })
                        }
                        className="p-1.5 rounded-lg bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] transition cursor-pointer"
                        title={isEn ? 'Edit item' : 'Sửa mục'}
                      >
                        <PencilSimple size={16} />
                      </button>
                    </div>
                  </div>
                ))}

                {/* Bottom Row: '+ Add new cart item' and Subtotal (Image 6) */}
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setPosStep('CART_BUILDER')}
                    className="px-4 py-2 rounded-xl bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Plus size={15} weight="bold" />
                    <span>{isEn ? 'Add new cart item' : 'Thêm mục vào giỏ hàng'}</span>
                  </button>

                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    {formatMoney(subTotal, 'VND')}
                  </span>
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                {isEn ? 'Your cart is empty' : 'Giỏ hàng đang trống'}
              </div>
            )}
          </div>

          {/* Two-Column Grid: Discounts & Totals (Image 6 Parity) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Left Column: Discounts Card */}
            <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn ? 'Discounts' : 'Giảm giá'}
              </h3>

              {hasAnyPayLater ? (
                <div className="p-3.5 rounded-xl bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-xs">
                  {isEn
                    ? 'Discounts are not available for selected POS combination.'
                    : 'Không áp dụng mã giảm giá cho hình thức thanh toán đã chọn.'}
                </div>
              ) : appliedDiscount ? (
                <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--state-success-bg)] border border-[var(--state-success-border)] text-[var(--state-success-text)] text-xs">
                  <div className="flex items-center gap-2">
                    <Check size={16} weight="bold" />
                    <span className="font-semibold">{appliedDiscount.code}</span>
                    <span>(-{formatMoney(discountAmount, 'VND')})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAppliedDiscount(null)}
                    className="p-1 hover:opacity-80 transition cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={discountCodeInput}
                      onChange={(e) => setDiscountCodeInput(e.target.value)}
                      placeholder={isEn ? 'Enter discount code here' : 'Nhập mã giảm giá tại đây'}
                      className="flex-1 px-3 py-2 text-xs rounded-xl border border-[var(--border-strong)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      onClick={handleApplyDiscountCode}
                      className="px-4 py-2 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border border-[var(--border-default)] font-semibold text-xs transition cursor-pointer"
                    >
                      {isEn ? 'Apply' : 'Áp dụng'}
                    </button>
                  </div>

                  {/* Quick coupon tags */}
                  {discountsData.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {discountsData.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setAppliedDiscount(d)}
                          className="px-2 py-1 rounded-lg bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] text-[11px] font-semibold transition cursor-pointer"
                        >
                          {d.code} ({d.type === 'PERCENTAGE' ? `-${d.value}%` : `-${formatMoney(d.value, 'VND')}`})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Column: Totals Card (Image 6) */}
            <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn ? 'Totals' : 'Tổng cộng'}
              </h3>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between text-[var(--text-secondary)]">
                  <span>{isEn ? 'Subtotal excluding tax' : 'Tạm tính (chưa gồm thuế)'}</span>
                  <span>{formatMoney(subTotal, 'VND')}</span>
                </div>

                {discountAmount > 0 && (
                  <div className="flex items-center justify-between text-[var(--state-success-text)] font-medium">
                    <span>{isEn ? 'Discount' : 'Giảm giá'}</span>
                    <span>-{formatMoney(discountAmount, 'VND')}</span>
                  </div>
                )}

                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-sm font-bold text-[var(--text-primary)]">
                  <span>{isEn ? 'Total' : 'Tổng thanh toán'}</span>
                  <span className="text-base text-[var(--text-primary)] font-extrabold">
                    {formatMoney(finalTotal, 'VND')}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Payment Card (Image 6 Parity) */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-5 shadow-xs space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn ? 'Payment' : 'Thanh toán'}
              </h3>
            </div>

            {/* 6 Payment Method Chips (Image 6) */}
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {[
                  { key: 'CASH', label: isEn ? 'Cash' : 'Tiền mặt' },
                  { key: 'OTHER', label: 'VietQR' },
                  { key: 'PAY_LATER', label: isEn ? 'Pay later' : 'Trả sau' },
                ].map((m) => {
                  const isActive = paymentMethod === m.key

                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setPaymentMethod(m.key as PosPaymentMethodType)}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        isActive
                          ? 'border-[#5B51D8] bg-[var(--brand-surface)] text-[var(--brand-text)]'
                          : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  )
                })}
              </div>

              {/* Contextual Payment Form Inputs */}
              {paymentMethod === 'CASH' && (
                <div className="space-y-3 p-4 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] max-w-md animate-in fade-in">
                  <div>
                    <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">
                      {isEn ? 'Cash given by customer:' : 'Số tiền khách đưa:'}
                    </label>
                    <input
                      type="number"
                      value={cashGiven}
                      onChange={(e) => setCashGiven(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder={finalTotal.toString()}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    />
                  </div>

                  {typeof cashGiven === 'number' && (
                    <div className="flex items-center justify-between text-xs pt-1 border-t border-[var(--border-default)]">
                      <span className="font-semibold text-[var(--text-secondary)]">{isEn ? 'Change due:' : 'Tiền thừa thối lại:'}</span>
                      <span className="font-bold text-[var(--state-success-text)] text-sm">
                        {formatMoney(changeDue, 'VND')}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {paymentMethod === 'OTHER' && (
                <div className="space-y-3 p-4 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] max-w-md animate-in fade-in">
                  <label className="text-xs font-semibold text-[var(--text-secondary)] block">
                    {isEn ? 'Payment Channel:' : 'Hình thức thanh toán:'}
                  </label>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isEn
                      ? 'Create the order to display its exact payment amount and transfer code.'
                      : 'Tạo đơn để hiển thị số tiền và nội dung chuyển khoản của hóa đơn thật.'}
                  </p>
                </div>
              )}

              {paymentMethod === 'GIFT_CARD' && (
                <div className="space-y-3 p-4 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] max-w-md animate-in fade-in">
                  <label className="text-xs font-semibold text-[var(--text-primary)] block">
                    {isEn ? 'Redeem STUVIN Gift Card:' : 'Áp dụng thẻ quà tặng STUVIN:'}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={giftCardCodeInput}
                      onChange={(e) => setGiftCardCodeInput(e.target.value)}
                      placeholder={isEn ? 'e.g. GC-STV-500K' : 'VD: GC-STV-500K'}
                      className="flex-1 px-3 py-2 text-xs rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono uppercase text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      onClick={handleCheckGiftCard}
                      className="px-3.5 py-2 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold text-xs hover:bg-[var(--brand-primary)]/20 transition cursor-pointer"
                    >
                      {isEn ? 'Check' : 'Kiểm tra'}
                    </button>
                  </div>
                  {giftCardCheckResult && (
                    <div className="space-y-1">
                      <p className={`text-xs font-medium ${giftCardCheckResult.startsWith('✓') ? 'text-[var(--state-success-text)]' : 'text-[var(--state-danger-text)]'}`}>
                        {giftCardCheckResult}
                      </p>
                      {appliedGiftCard && giftCardDeduction > 0 && (
                        <p className="text-[11px] text-[var(--state-success-text)] font-medium">
                          ✓ {isEn ? `Applied ${formatMoney(giftCardDeduction, 'VND')} discount to this order.` : `Đã trừ ${formatMoney(giftCardDeduction, 'VND')} từ thẻ quà tặng vào đơn hàng.`}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {paymentMethod === 'PAY_LATER' && (
                <p className="text-xs text-[var(--text-muted)] pt-1">
                  {isEn ? 'The customer has 24 hours to pay; reserved goods are released when the invoice expires.' : 'Khách có 24 giờ để thanh toán; hàng giữ sẽ được trả lại kho khi hóa đơn hết hạn.'}
                </p>
              )}

              {paymentMethod === 'FREE' && (
                <div className="p-3.5 rounded-xl bg-[var(--state-success-bg)] border border-[var(--state-success-border)] text-[var(--state-success-text)] text-xs animate-in fade-in space-y-1">
                  <p className="font-bold">
                    ✓ {isEn ? '100% Complimentary order.' : 'Đơn hàng miễn phí 100% (Khách mời sự kiện / Đối tác).'}
                  </p>
                  <p className="text-[11px] text-[var(--state-success-text)]">
                    {isEn ? 'Total charge will be recorded as 0 VND.' : 'Tổng tiền thanh toán được ghi nhận là 0 ₫.'}
                  </p>
                </div>
              )}

              {paymentMethod === 'MEMBERSHIP' && (
                <div className="space-y-3 p-4 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] max-w-md animate-in fade-in">
                  <label className="text-xs font-semibold text-[var(--text-primary)] block">
                    {isEn ? 'Active Membership / Package:' : 'Thẻ hội viên / Gói tập khả dụng:'}
                  </label>
                  {customerEntitlements.length > 0 ? (
                    <div className="space-y-2">
                      <select
                        value={selectedEntitlementId}
                        onChange={(e) => setSelectedEntitlementId(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] focus:outline-none focus:ring-1 focus:ring-[#5B51D8] text-[var(--text-primary)]"
                      >
                        {customerEntitlements.map((ent) => (
                          <option key={ent.id} value={ent.id}>
                            {ent.offering?.name || (isEn ? 'Membership' : 'Gói hội viên')} —{' '}
                            {ent.remainingCredits !== null
                              ? isEn
                                ? `${ent.remainingCredits} sessions left`
                                : `${ent.remainingCredits} buổi còn lại`
                              : isEn
                              ? 'Unlimited'
                              : 'Không giới hạn'}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-[var(--state-success-text)] font-medium">
                        ✓ {isEn ? 'Session fee will be deducted from this membership pass.' : 'Buổi tập này sẽ được khấu trừ từ quyền lợi thẻ tập của hội viên.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 text-xs">
                      <p className="text-[var(--state-warning-text)] font-medium">
                        {isEn ? '⚠️ Customer has no active memberships' : '⚠️ Khách hàng chưa có thẻ hội viên hoặc gói tập khả dụng.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategory('MEMBERSHIP')
                          setPosStep('CART_BUILDER')
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#5B51D8] hover:bg-[#4F46E5] text-white font-semibold text-xs transition cursor-pointer"
                      >
                        + {isEn ? 'Sell a new membership' : 'Bán gói hội viên ngay'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Actions Bar (Send email, Save cart, Checkout) */}
            <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sendEmailReceipt}
                  onChange={(e) => setSendEmailReceipt(e.target.checked)}
                  className="w-4 h-4 rounded text-[var(--brand-text)] border-[var(--border-strong)] focus:ring-[#5B51D8]"
                />
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {isEn ? 'Send email' : 'Gửi hóa đơn qua email'}
                </span>
              </label>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleSaveCart}
                  className="px-4 py-2.5 rounded-xl bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-xs font-semibold transition cursor-pointer"
                >
                  {isEn ? 'Save cart' : 'Lưu giỏ hàng'}
                </button>

                <button
                  type="button"
                  disabled={checkoutMutation.isPending || cartItems.length === 0}
                  onClick={() => checkoutMutation.mutate()}
                  className="px-5 py-2.5 rounded-xl bg-[#5B51D8] hover:bg-[#4F46E5] disabled:opacity-50 text-white text-xs font-semibold transition shadow-xs flex items-center gap-2 cursor-pointer"
                >
                  {checkoutMutation.isPending && <SpinnerGap size={15} className="animate-spin" />}
                  <span>
                    {hasAnyPayLater
                      ? (isEn ? 'Confirm pay later' : 'Xác nhận trả sau')
                      : paymentMethod === 'FREE'
                      ? (isEn ? 'Confirm free order' : 'Hoàn tất đơn miễn phí (0 ₫)')
                      : paymentMethod === 'MEMBERSHIP'
                      ? (isEn ? 'Charge with Membership' : 'Thanh toán bằng Thẻ hội viên (0 ₫)')
                      : `${isEn ? 'Charge' : 'Thanh toán'} ${formatMoney(finalTotal, 'VND')}`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Create New Customer (Image 1 Parity) ── */}
      {isCreateCustomerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] rounded-3xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-md p-6 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {isEn ? 'Create a new customer' : 'Tạo khách hàng mới'}
              </h3>
              <button
                type="button"
                onClick={() => setIsCreateCustomerModalOpen(false)}
                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1">
                  {isEn ? 'First name' : 'Tên'}
                </label>
                <input
                  type="text"
                  value={newCustFirstName}
                  onChange={(e) => setNewCustFirstName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-[var(--border-strong)] focus:outline-none focus:ring-2 focus:ring-[#5B51D8]/20 focus:border-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  placeholder="Tuấn"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1">
                  {isEn ? 'Last name' : 'Họ'}
                </label>
                <input
                  type="text"
                  value={newCustLastName}
                  onChange={(e) => setNewCustLastName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-[var(--border-strong)] focus:outline-none focus:ring-2 focus:ring-[#5B51D8]/20 focus:border-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  placeholder="Anh"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1">
                  {isEn ? 'E-mail' : 'Email'}
                </label>
                <input
                  type="email"
                  value={newCustEmail}
                  onChange={(e) => setNewCustEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-[var(--border-strong)] focus:outline-none focus:ring-2 focus:ring-[#5B51D8]/20 focus:border-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  placeholder="tuan.anh@example.com"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1">
                  {isEn ? 'Phone number' : 'Số điện thoại'}
                </label>
                <div className="flex rounded-xl border border-[var(--border-strong)] overflow-hidden focus-within:ring-2 focus-within:ring-[#5B51D8]/20 focus-within:border-[#5B51D8]">
                  <div className="flex items-center gap-1 px-3 bg-[var(--bg-surface-muted)] border-r border-[var(--border-default)] text-xs text-[var(--text-secondary)] shrink-0">
                    <span className="text-base">🇻🇳</span>
                    <CaretDown size={12} className="text-[var(--text-muted)]" />
                    <span className="font-medium">+84</span>
                  </div>
                  <input
                    type="tel"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    className="flex-1 px-3.5 py-2.5 text-xs focus:outline-none bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    placeholder="0912345678"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setIsCreateCustomerModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>

              <button
                type="button"
                disabled={isCreatingCustomer || (!newCustFirstName.trim() && !newCustLastName.trim())}
                onClick={handleCreateCustomer}
                className="px-5 py-2.5 rounded-xl bg-[#5B51D8] hover:bg-[#4F46E5] disabled:opacity-50 text-white text-xs font-semibold transition shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                {isCreatingCustomer && <SpinnerGap size={14} className="animate-spin" />}
                <span>{isEn ? 'Create' : 'Tạo mới'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Select A Class (Image 3 Parity) ── */}
      {isSelectClassModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] rounded-3xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-xl p-6 space-y-4 animate-in zoom-in-95 flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {isEn ? 'Select a class' : 'Chọn lớp học'}
              </h3>
              <button
                type="button"
                onClick={() => setIsSelectClassModalOpen(false)}
                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Filter Bar */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="relative">
                  <MagnifyingGlass size={16} className="absolute left-3 top-2.5 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={classModalSearch}
                    onChange={(e) => setClassModalSearch(e.target.value)}
                    placeholder={isEn ? 'Search for a class' : 'Tìm kiếm lớp học'}
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[var(--border-strong)] focus:outline-none focus:ring-2 focus:ring-[#5B51D8]/20 focus:border-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                </div>

                <div className="relative">
                  <Calendar size={16} className="absolute left-3 top-2.5 text-[var(--text-muted)]" />
                  <input
                    type="date"
                    value={classModalDate}
                    onChange={(e) => setClassModalDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[var(--border-strong)] focus:outline-none focus:ring-2 focus:ring-[#5B51D8]/20 focus:border-[#5B51D8] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                {/* Upcoming / Past Toggle */}
                <div className="inline-flex rounded-xl border border-[var(--border-default)] p-0.5 bg-[var(--bg-surface-muted)] text-xs">
                  <button
                    type="button"
                    onClick={() => setClassModalFilter('UPCOMING')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer flex items-center gap-1 ${
                      classModalFilter === 'UPCOMING'
                        ? 'bg-[var(--bg-surface)] text-[var(--brand-text)] shadow-xs border border-[var(--border-default)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{isEn ? '|→ Upcoming' : '|→ Sắp diễn ra'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setClassModalFilter('PAST')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer flex items-center gap-1 ${
                      classModalFilter === 'PAST'
                        ? 'bg-[var(--bg-surface)] text-[var(--brand-text)] shadow-xs border border-[var(--border-default)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{isEn ? '←| Past' : '←| Đã diễn ra'}</span>
                  </button>
                </div>

                {/* Location Dropdown */}
                <div className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] cursor-pointer">
                  <MapPin size={14} className="text-[var(--text-muted)]" />
                  <span>{isEn ? 'Location' : 'Cơ sở'}</span>
                  <CaretDown size={12} className="text-[var(--text-muted)]" />
                </div>
              </div>
            </div>

            {/* Class List */}
            <div className="overflow-y-auto flex-1 divide-y divide-[var(--border-subtle)] -mx-6 px-6">
              {pagedModalClasses.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                  {isEn ? 'No classes found' : 'Không tìm thấy lớp học nào'}
                </div>
              ) : (
                pagedModalClasses.map((cls) => {
                  const isSelected = selectedClassId === cls.id
                  const startDate = new Date(cls.startAt)
                  const dateStr = startDate.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })
                  const timeStr = startDate.toLocaleTimeString(isEn ? 'en-US' : 'vi-VN', {
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: isEn,
                  })

                  return (
                    <div
                      key={cls.id}
                      onClick={() => {
                        setSelectedClassId(cls.id)
                        setIsSelectClassModalOpen(false)
                      }}
                      className={`py-3 px-3 rounded-xl transition cursor-pointer flex items-center justify-between ${
                        isSelected
                          ? 'bg-[var(--brand-surface)] text-[var(--brand-text)]'
                          : 'hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-bold leading-tight">{cls.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                          {cls.instructorName || cls.teacherName || (isEn ? 'Instructor' : 'Giáo viên')}
                          {cls.room ? `, ${cls.room}` : ''}
                        </p>
                      </div>

                      <div className="text-right flex items-center gap-2.5">
                        <div>
                          <p className="text-xs font-medium text-[var(--text-secondary)]">{dateStr}</p>
                          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{timeStr}</p>
                        </div>
                        <div className="text-[var(--brand-text)]">
                          <ArrowClockwise size={16} />
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* Pagination Footer */}
            <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-end gap-3 text-xs text-[var(--text-muted)]">
              <button
                type="button"
                disabled={classModalPage <= 1}
                onClick={() => setClassModalPage((p) => Math.max(1, p - 1))}
                className="p-1 rounded-lg hover:bg-[var(--bg-surface-hover)] disabled:opacity-30 cursor-pointer"
              >
                <CaretLeft size={16} />
              </button>
              <span>
                {isEn
                  ? `${classModalPage} of ${Math.max(1, Math.ceil(filteredModalClasses.length / 6))}`
                  : `Trang ${classModalPage} / ${Math.max(1, Math.ceil(filteredModalClasses.length / 6))}`}
              </span>
              <button
                type="button"
                disabled={classModalPage >= Math.ceil(filteredModalClasses.length / 6)}
                onClick={() => setClassModalPage((p) => p + 1)}
                className="p-1 rounded-lg hover:bg-[var(--bg-surface-hover)] disabled:opacity-30 cursor-pointer"
              >
                <CaretRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Customer Profile Eye Preview ── */}
      {previewCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] rounded-3xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-md p-6 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center">
                  <User size={20} weight="bold" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">{previewCustomer.fullName}</h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    {previewCustomer.status || (isEn ? 'Active Member' : 'Hội viên đang hoạt động')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewCustomer(null)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)]">Email:</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {previewCustomer.email || (isEn ? 'N/A' : 'Chưa cập nhật')}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)]">{isEn ? 'Phone:' : 'Số điện thoại:'}</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {previewCustomer.phone || (isEn ? 'N/A' : 'Chưa cập nhật')}
                </span>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setPreviewCustomer(null)}
                className="w-full py-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] text-xs font-semibold cursor-pointer"
              >
                {isEn ? 'Close' : 'Đóng'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Add Tip ── */}
      {addTipModalItemId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] rounded-3xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-sm p-6 space-y-4 animate-in zoom-in-95">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isEn ? 'Add Staff Tip' : 'Thêm tiền tip cho nhân viên'}
            </h3>
            <div className="space-y-3">
              <div className="flex gap-2">
                {[20000, 50000, 100000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setTipInputAmount(amt)}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                      tipInputAmount === amt
                        ? 'border-[#5B51D8] bg-[var(--brand-surface)] text-[var(--brand-text)]'
                        : 'border-[var(--border-default)] text-[var(--text-secondary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    {formatMoney(amt, 'VND')}
                  </button>
                ))}
              </div>
              <input
                type="number"
                value={tipInputAmount}
                onChange={(e) => setTipInputAmount(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                placeholder={isEn ? 'Tip amount...' : 'Nhập số tiền tip...'}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddTipModalItemId(null)}
                className="px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCartItems((prev) =>
                    prev.map((i) => (i.id === addTipModalItemId ? { ...i, tipAmount: tipInputAmount } : i))
                  )
                  setAddTipModalItemId(null)
                }}
                className="px-4 py-2 rounded-xl bg-[#5B51D8] text-white text-xs font-semibold hover:bg-[#4F46E5] cursor-pointer"
              >
                {isEn ? 'Confirm tip' : 'Xác nhận tip'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Edit Cart Item ── */}
      {editItemModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-[var(--bg-surface)] rounded-3xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-sm p-6 space-y-4 animate-in zoom-in-95">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isEn ? 'Edit Cart Item' : 'Chỉnh sửa sản phẩm'}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 block">{isEn ? 'Unit price:' : 'Đơn giá:'}</label>
                <input
                  type="number"
                  value={editItemModal.price}
                  onChange={(e) => setEditItemModal({ ...editItemModal, price: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 block">{isEn ? 'Quantity:' : 'Số lượng:'}</label>
                <input
                  type="number"
                  min="1"
                  value={editItemModal.quantity}
                  onChange={(e) => setEditItemModal({ ...editItemModal, quantity: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditItemModal(null)}
                className="px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCartItems((prev) =>
                    prev.map((i) =>
                      i.id === editItemModal.id
                        ? { ...i, unitPrice: editItemModal.price, quantity: editItemModal.quantity }
                        : i
                    )
                  )
                  setEditItemModal(null)
                }}
                className="px-4 py-2 rounded-xl bg-[#5B51D8] text-white text-xs font-semibold hover:bg-[#4F46E5] cursor-pointer"
              >
                {isEn ? 'Save' : 'Lưu'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Thermal Receipt Modal ── */}
      {receiptData && (
        <ReceiptModal
          isOpen={!!receiptData}
          receiptData={receiptData}
          customerName={selectedCustomer?.fullName}
          paymentMethodLabel={paymentMethod}
          onClose={() => setReceiptData(null)}
          onNewOrder={() => {
            setReceiptData(null)
            clearAllCart()
            setSelectedCustomer(null)
            setPosStep('CUSTOMER')
          }}
        />
      )}
    </div>
  )
}

export function PosClient() {
  const locale = useLocale()
  const isEn = locale === 'en'
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-xs text-[var(--text-muted)]">
          {isEn ? 'Loading Point of Sale...' : 'Đang tải quầy bán hàng (POS)...'}
        </div>
      }
    >
      <PosClientContent />
    </Suspense>
  )
}
