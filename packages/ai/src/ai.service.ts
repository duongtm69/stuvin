import { GeminiAdapter } from './gemini.adapter'
import type {
  ReportInsightRequest,
  ReportInsightResult,
  MarketingCopyRequest,
  MarketingCopyResult,
} from './ai.types'

export class AiService {
  private adapter = new GeminiAdapter()

  /**
   * Generate intelligent business insights from Studio analytics data.
   */
  async generateReportInsights(
    organizationId: string,
    data: Omit<ReportInsightRequest, 'organizationId'>,
  ): Promise<ReportInsightResult> {
    return this.adapter.generateReportInsights({
      organizationId,
      ...data,
    })
  }

  /**
   * Generate high-converting marketing copywriting for campaigns.
   */
  async generateMarketingCopy(
    organizationId: string,
    data: Omit<MarketingCopyRequest, 'organizationId'>,
  ): Promise<MarketingCopyResult> {
    return this.adapter.generateMarketingCopy({
      organizationId,
      ...data,
    })
  }

  /**
   * Generate contextual customer reply for Studio Inbox conversations.
   */
  async generateInboxReply(
    organizationId: string,
    data: Omit<import('./ai.types').AiInboxReplyRequest, 'organizationId'>,
  ): Promise<import('./ai.types').AiInboxReplyResult> {
    return this.adapter.generateInboxReply({
      organizationId,
      ...data,
    })
  }
}
