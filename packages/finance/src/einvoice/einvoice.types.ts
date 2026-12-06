/**
 * einvoice.types.ts — Electronic Tax Invoice Data Contracts
 *
 * Compliant with Vietnam Decree 123/2020/ND-CP and Circular 78/2021/TT-BTC
 * Supported provider: VNPT E-Invoice (Hóa đơn điện tử VNPT)
 */

export type VatRate = '0%' | '5%' | '8%' | '10%' | 'KCT' // KCT = Không chịu thuế

export type InvoicePaymentMethod = 'CK' | 'TM' | 'TM/CK' | 'THE' // Chuyển khoản, Tiền mặt, Thẻ

export type EInvoiceStatus = 'DRAFT' | 'ISSUED' | 'CANCELLED' | 'REPLACED'

export interface EInvoiceSeller {
  taxCode: string
  legalName: string
  address: string
  phone?: string
  email?: string
  bankAccount?: string
  bankName?: string
}

export interface EInvoiceBuyer {
  fullName: string
  legalName?: string
  taxCode?: string
  email: string
  phone?: string
  address?: string
}

export interface EInvoiceItem {
  lineNumber: number
  itemCode?: string
  itemName: string
  unit: string // 'buổi' | 'tháng' | 'gói' | 'lần'
  quantity: number
  unitPrice: number
  totalBeforeVat: number
  vatRate: VatRate
  vatAmount: number
  totalAmount: number
}

export interface CreateEInvoiceInput {
  organizationId: string
  invoiceId: string // STUVIN internal invoice ID
  seller: EInvoiceSeller
  buyer: EInvoiceBuyer
  items: EInvoiceItem[]
  paymentMethod: InvoicePaymentMethod
  currency?: string // Default 'VND'
  notes?: string
}

export interface IssuedEInvoiceResult {
  fkey: string // Secret lookup key (Mã tra cứu hóa đơn)
  invoiceNumber: string // Số hóa đơn (e.g. 0000001)
  pattern: string // Ký hiệu mẫu số (e.g. 1/001)
  serial: string // Ký hiệu hóa đơn (e.g. C26TVA)
  issueDate: Date
  status: EInvoiceStatus
  pdfUrl?: string
  portalUrl: string // Link tra cứu trên portal VNPT
  signedXml?: string
}
