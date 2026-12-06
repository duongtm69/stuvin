import type {
  PosOrderStatus,
  InventoryStatus,
  InventoryMovementType,
  GiftCardStatus,
  GiftCardMovementType,
  OfferingType,
  PaymentProvider,
} from '@stuvin/db'

export type {
  PosOrderStatus,
  InventoryStatus,
  InventoryMovementType,
  GiftCardStatus,
  GiftCardMovementType,
  OfferingType,
  PaymentProvider,
}

export interface TenantContext {
  organizationId: string
  userId: string
  roles?: string[]
  permissions: string[]
}

// ----------------------------------------------------------------
// Errors
// ----------------------------------------------------------------

export class PosDomainError extends Error {
  constructor(message: string, public code: string = 'POS_DOMAIN_ERROR', public statusCode: number = 400) {
    super(message)
    this.name = 'PosDomainError'
  }
}

export class PosNotFoundError extends PosDomainError {
  constructor(entity: string, id: string) {
    super(`${entity} with id "${id}" not found`, 'POS_NOT_FOUND', 404)
    this.name = 'PosNotFoundError'
  }
}

export class PosConcurrencyError extends PosDomainError {
  constructor(message: string = 'Conflict: POS entity was modified concurrently') {
    super(message, 'CONCURRENCY_CONFLICT', 409)
    this.name = 'PosConcurrencyError'
  }
}

export class PosStatusError extends PosDomainError {
  constructor(current: string, action: string) {
    super(`Cannot perform action "${action}" on POS order in status "${current}"`, 'INVALID_STATUS_TRANSITION', 400)
    this.name = 'PosStatusError'
  }
}

export class InsufficientStockError extends PosDomainError {
  constructor(sku: string, requested: number, available: number) {
    super(`Insufficient stock for SKU "${sku}". Requested: ${requested}, Available: ${available}`, 'INSUFFICIENT_STOCK', 409)
    this.name = 'InsufficientStockError'
  }
}

export class GiftCardInsufficientBalanceError extends PosDomainError {
  constructor(code: string, requested: number, available: number) {
    super(`Insufficient gift card balance for card "${code}". Requested: ${requested}, Available: ${available}`, 'INSUFFICIENT_GIFT_CARD_BALANCE', 400)
    this.name = 'GiftCardInsufficientBalanceError'
  }
}

export class GiftCardPolicyError extends PosDomainError {
  constructor(message: string) {
    super(message, 'GIFT_CARD_POLICY_VIOLATION', 400)
    this.name = 'GiftCardPolicyError'
  }
}

// ----------------------------------------------------------------
// Inventory DTOs
// ----------------------------------------------------------------

export interface CreateInventoryItemInput {
  locationId: string
  sku: string
  name: string
  offeringId?: string
  description?: string
  barcode?: string
  unit?: string
  costPrice?: number
  retailPrice?: number
  initialStock?: number
  reorderPoint?: number
  allowBackorder?: boolean
  imageUrl?: string
  category?: string
  displayInOnlineStore?: boolean
  allowShipping?: boolean
  taxRate?: number
  manageInventoryPerLocation?: boolean
  supplier?: string
  tags?: string[]
}

export interface UpdateInventoryItemInput {
  name?: string
  description?: string
  barcode?: string
  unit?: string
  costPrice?: number
  retailPrice?: number
  reorderPoint?: number
  allowBackorder?: boolean
  imageUrl?: string
  category?: string
  displayInOnlineStore?: boolean
  allowShipping?: boolean
  taxRate?: number
  manageInventoryPerLocation?: boolean
  supplier?: string
  tags?: string[]
  status?: InventoryStatus
  expectedVersion?: number
}

export interface AdjustStockInput {
  inventoryItemId: string
  movementType: InventoryMovementType
  quantityChange: number // Positive for increase, negative for decrease
  unitCost?: number
  referenceType?: string
  referenceId?: string
  notes?: string
  idempotencyKey?: string
}

export interface ListInventoryItemsFilter {
  locationId?: string
  status?: InventoryStatus
  search?: string
  lowStockOnly?: boolean
  limit?: number
  offset?: number
}

// ----------------------------------------------------------------
// Gift Card DTOs
// ----------------------------------------------------------------

export interface CreateGiftCardInput {
  code?: string // Auto-generated if omitted
  initialBalance: number
  currency?: string
  recipientName?: string
  recipientEmail?: string
  purchaserCustomerId?: string
  expiresAt?: Date | string
  notes?: string
  idempotencyKey?: string
}

export interface ListGiftCardsFilter {
  status?: GiftCardStatus
  search?: string
  purchaserCustomerId?: string
  limit?: number
  offset?: number
}

export interface RedeemGiftCardInput {
  giftCardId?: string
  code?: string
  amount: number
  referenceType?: string
  referenceId?: string
  notes?: string
  idempotencyKey?: string
}

export interface RefundGiftCardInput {
  giftCardId: string
  amount: number
  referenceType?: string
  referenceId?: string
  notes?: string
  idempotencyKey?: string
}

// ----------------------------------------------------------------
// POS Order DTOs
// ----------------------------------------------------------------

export interface CreatePosOrderLineInput {
  offeringId?: string
  inventoryItemId?: string
  giftCardId?: string
  itemType: OfferingType
  itemName: string
  sku?: string
  unitPrice: number
  quantity: number
  discountAmount?: number
  taxAmount?: number
  itemSnapshot?: Record<string, unknown>
}

export interface CreatePosOrderInput {
  customerId?: string
  locationId?: string
  currency?: string
  notes?: string
  lines: CreatePosOrderLineInput[]
  idempotencyKey?: string
}

export interface TenderPaymentInput {
  provider: PaymentProvider // CASH, CARD, GIFT_CARD, SEPAY, MANUAL
  amount: number
  giftCardCode?: string
  externalTransactionId?: string
  referenceCode?: string
  notes?: string
}

export interface CheckoutPosOrderInput {
  orderId: string
  expectedVersion: number
  tenders: TenderPaymentInput[]
  receiptNotes?: string
  idempotencyKey?: string
}

export interface RefundPosOrderLineInput {
  orderLineId: string
  quantity: number
  restockToInventory?: boolean
}

export interface RefundPosOrderInput {
  orderId: string
  expectedVersion: number
  refundLines: RefundPosOrderLineInput[]
  refundTenders: {
    provider: PaymentProvider
    amount: number
    giftCardId?: string
    notes?: string
  }[]
  reason: string
  idempotencyKey?: string
}

export interface VoidPosOrderInput {
  orderId: string
  expectedVersion: number
  reason: string
}

export interface ListPosOrdersFilter {
  locationId?: string
  customerId?: string
  cashierUserId?: string
  status?: PosOrderStatus | PosOrderStatus[]
  startDate?: Date | string
  endDate?: Date | string
  limit?: number
  offset?: number
}

// ----------------------------------------------------------------
// Direct POS Checkout DTOs (STUVIN Checkout Engine)
// ----------------------------------------------------------------

export type PosPaymentMethod = 'CASH' | 'CREDIT_CARD' | 'VIETQR' | 'PAY_LATER' | 'SEPAY' | 'MANUAL' | 'CARD'

export interface PosCartItem {
  itemId: string
  itemType: 'OFFERING' | 'PRODUCT' | 'GIFT_CARD'
  itemName?: string
  giftCardCode?: string
  giftCardExpiresAt?: string
  quantity: number
  unitPrice: number
  discountAmount?: number
  taxAmount?: number
  sku?: string
  offeringId?: string
  inventoryItemId?: string
  validityDays?: number
  credits?: number
}

export interface PosCheckoutPayload {
  customerId: string
  cartItems: PosCartItem[]
  discountCode?: string
  discountAmount?: number
  paymentMethod: PosPaymentMethod
  amountPaid: number
  locationId?: string
  notes?: string
  staffNotes?: string
  currency?: string
  idempotencyKey?: string
}

export interface PosCheckoutResult {
  success: boolean
  orderNumber: string
  order: unknown
  invoice: unknown
  payment: unknown | null
  provisionedEntitlements: Array<{
    entitlementId: string
    offeringId: string
    initialCredits: number | null
    remainingCredits: number | null
    validUntil: Date | null
  }>
  issuedGiftCards?: Array<{ giftCardId: string; code: string; initialBalance: number }>
  finalTotal: number
  amountPaid: number
  changeDue: number
  status: string
}
