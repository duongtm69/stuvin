/**
 * einvoice.service.ts — High-level E-Invoice Orchestrator
 *
 * Checks studio organization settings to see if e-invoicing is enabled (VNPT),
 * and automatically triggers invoice issuance upon successful payment receipt.
 */

import type { CreateEInvoiceInput, IssuedEInvoiceResult } from './einvoice.types.ts'
import { VnptEinvoiceAdapter } from './vnpt.adapter.ts'

export interface StudioEinvoiceSettings {
  enabled: boolean
  provider: 'VNPT'
  taxCode: string
  legalName: string
  address: string
  pattern: string
  serial: string
  apiUrl?: string
  account?: string
  accountPassword?: string
}

export class EinvoiceService {
  /**
   * Evaluates whether electronic invoicing should be issued for a paid invoice.
   */
  shouldIssueEinvoice(settings: StudioEinvoiceSettings | null | undefined): boolean {
    return !!(settings?.enabled && settings?.taxCode && settings?.provider === 'VNPT')
  }

  /**
   * Issues an electronic invoice using the configured provider (VNPT).
   */
  async issue(
    settings: StudioEinvoiceSettings,
    input: CreateEInvoiceInput,
  ): Promise<IssuedEInvoiceResult> {
    const adapter = new VnptEinvoiceAdapter({
      apiUrl: settings.apiUrl || 'https://portal-api.vnpt-invoice.com.vn',
      account: settings.account || 'demo_account',
      accountPassword: settings.accountPassword || 'demo_password',
      pattern: settings.pattern || '1/001',
      serial: settings.serial || 'C26TVA',
    })

    return adapter.issueInvoice(input)
  }
}
