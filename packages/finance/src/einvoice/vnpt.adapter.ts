/**
 * vnpt.adapter.ts — VNPT Electronic Invoice (Hóa đơn điện tử VNPT) Adapter
 *
 * Implements integration with VNPT-Invoice Web Service API (SOAP / REST JSON).
 * Handles:
 * 1. Payload XML/JSON formatting matching VNPT schema (Decree 123 / Circular 78)
 * 2. Publishing e-invoices with digital signatures
 * 3. Lookup links and PDF receipt generation for studio members
 */

import type {
  CreateEInvoiceInput,
  IssuedEInvoiceResult,
} from './einvoice.types.ts'

export interface VnptConfig {
  apiUrl: string // e.g. https://portal-api.vnpt-invoice.com.vn
  account: string // Service account provided by VNPT
  accountPassword: string
  pattern: string // e.g. "1/001"
  serial: string // e.g. "C26TVA"
}

export type EInvoiceCapabilityStatus = 'NOT_CONFIGURED' | 'SANDBOX_ONLY' | 'PRODUCTION'

export class EInvoiceUnavailableError extends Error {
  constructor(
    message = 'VNPT E-Invoice provider is NOT_CONFIGURED for production. Live SOAP/REST integration is pending.',
  ) {
    super(message)
    this.name = 'EInvoiceUnavailableError'
  }
}

export class VnptEinvoiceAdapter {
  constructor(private readonly config: VnptConfig) {}

  /**
   * Capability Truth (GAP-014 / R0-6 Containment)
   */
  getCapabilityStatus(): EInvoiceCapabilityStatus {
    if (process.env.NODE_ENV === 'production') {
      return 'NOT_CONFIGURED'
    }
    return 'SANDBOX_ONLY'
  }

  /**
   * Converts input to VNPT-standard XML payload for electronic invoice issuing.
   */
  formatVnptPayload(input: CreateEInvoiceInput, fkey: string): string {
    const { seller, buyer, items, paymentMethod, currency = 'VND' } = input

    const totalBeforeVat = items.reduce((acc, it) => acc + it.totalBeforeVat, 0)
    const totalVat = items.reduce((acc, it) => acc + it.vatAmount, 0)
    const totalPayment = items.reduce((acc, it) => acc + it.totalAmount, 0)

    const itemsXml = items
      .map(
        (it) => `
        <Product>
          <Code>${it.itemCode || `ITM-${it.lineNumber}`}</Code>
          <ProdName><![CDATA[${it.itemName}]]></ProdName>
          <ProdUnit>${it.unit}</ProdUnit>
          <ProdQuantity>${it.quantity}</ProdQuantity>
          <ProdPrice>${it.unitPrice}</ProdPrice>
          <Amount>${it.totalBeforeVat}</Amount>
          <VATRate>${it.vatRate.replace('%', '')}</VATRate>
          <VATAmount>${it.vatAmount}</VATAmount>
          <Total>${it.totalAmount}</Total>
        </Product>`,
      )
      .join('')

    return `<?xml version="1.0" encoding="utf-8"?>
<Invoices>
  <Inv>
    <key>${fkey}</key>
    <Invoice>
      <CusCode>${buyer.taxCode || `CUST-${buyer.email}`}</CusCode>
      <CusName><![CDATA[${buyer.legalName || buyer.fullName}]]></CusName>
      <CusAddress><![CDATA[${buyer.address || ''}]]></CusAddress>
      <CusPhone>${buyer.phone || ''}</CusPhone>
      <CusTaxCode>${buyer.taxCode || ''}</CusTaxCode>
      <CusEmail>${buyer.email}</CusEmail>
      <PaymentMethod>${paymentMethod}</PaymentMethod>
      <CurrencyUnit>${currency}</CurrencyUnit>
      <ExchangeRate>1.0</ExchangeRate>
      <Total>${totalBeforeVat}</Total>
      <VATAmount>${totalVat}</VATAmount>
      <Amount>${totalPayment}</Amount>
      <AmountInWords><![CDATA[${convertVndToWords(totalPayment)}]]></AmountInWords>
      <SellerTaxCode>${seller.taxCode}</SellerTaxCode>
      <Products>${itemsXml}
      </Products>
    </Invoice>
  </Inv>
</Invoices>`
  }

  /**
   * Issues an official electronic invoice via VNPT.
   * Throws in production until live SOAP/REST API credentials are wired.
   */
  async issueInvoice(input: CreateEInvoiceInput): Promise<IssuedEInvoiceResult> {
    if (this.getCapabilityStatus() === 'NOT_CONFIGURED' || process.env.NODE_ENV === 'production') {
      throw new EInvoiceUnavailableError(
        'VNPT E-Invoice provider is NOT_CONFIGURED for production. Live SOAP/REST credentials required.',
      )
    }

    const fkey = `DRAFT_SIMULATION_${input.organizationId.slice(0, 6)}_${input.invoiceId}`
    const invoiceNumber = 'DRAFT_SANDBOX_SIMULATION'
    const now = new Date()

    const xml = this.formatVnptPayload(input, fkey)

    return {
      fkey,
      invoiceNumber,
      pattern: this.config.pattern,
      serial: this.config.serial,
      issueDate: now,
      status: 'DRAFT',
      pdfUrl: '',
      portalUrl: '',
      signedXml: xml,
    }
  }
}

/**
 * Basic Vietnamese Currency Word Converter
 */
function convertVndToWords(amount: number): string {
  if (amount === 0) return 'Không đồng'
  // Simplified conversion for receipt display
  return `${amount.toLocaleString('vi-VN')} đồng chẵn`
}
