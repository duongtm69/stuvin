/**
 * apps/web/lib/service-factory.ts — Service Factory for Route Handlers
 *
 * Route handlers must NOT construct services inline or call Prisma directly.
 * Use these factories to get correctly-wired domain service instances.
 *
 * All services receive tenant-scoped DB clients (createTenantDb).
 * PermissionEngine is wired from @stuvin/auth.
 */

import { createTenantDb, type Prisma } from '@stuvin/db'
import { OfferingService } from '@stuvin/offering'
import { EntitlementService } from '@stuvin/entitlement'
import { CreditService } from '@stuvin/credit'
import {
  DiscountService,
  PaymentPlanService,
  AllocationService,
  DunningService,
} from '@stuvin/finance'
import {
  ResourceService,
  AppointmentService,
} from '@stuvin/location'
import {
  PosOrderService,
  InventoryService,
  GiftCardService,
} from '@stuvin/pos'
import {
  PortalAccessService,
  PortalBookingService,
  PortalCheckoutService,
} from '@stuvin/portal'
import {
  LeadPipelineService,
  LeadService,
  LeadConversionService,
  MarketingConsentService,
  MarketingSegmentService,
  MarketingTemplateService,
  MarketingCampaignService,
  CampaignExecutionService,
  MarketingSuppressionService,
  AutomationJourneyService,
  AutomationTriggerService,
  AutomationExecutionService,
  TrialBookingService,
} from '@stuvin/marketing'
import {
  FinanceService,
  InvoiceRepository,
  PaymentRepository,
  PaymentProviderAccountRepository,
  SepayAdapter,
} from '@stuvin/finance'
import { InstructorService } from '@stuvin/team'
import {
  ClassService,
  ClassRepository,
  ClassPolicies,
  ClassEventPublisher,
} from '@stuvin/class'
import {
  AttendanceService,
  AttendanceRepository,
  AttendancePolicies,
  AttendanceEventPublisher,
} from '@stuvin/attendance'
import {
  PayrollService,
  PayrollPolicies,
  PayrollEvents,
  TeacherPayConfigRepository,
  PayrollPeriodRepository,
  PayrollRecordRepository,
  PayrollComponentRepository,
  SessionRepository,
  OrganizationRepository,
} from '@stuvin/payroll'
import {
  NotificationService,
  NotificationRepository,
} from '@stuvin/notification'
import { getEventBus } from './event-bus'
import type { PermissionEngine } from '@stuvin/auth'
import { requirePermission } from '@stuvin/auth'

// ----------------------------------------------------------------
// PermissionEngine adapter — wraps @stuvin/auth requirePermission
// to satisfy the PermissionEngine interface used by domain policies
// ----------------------------------------------------------------

function createPermissionEngine(): PermissionEngine {
  return {
    require: async (ctx: { userId: string; organizationId: string }, key: string) => {
      await requirePermission(ctx.userId, ctx.organizationId, key)
    },
    checkPermission: async () => false,
    requirePermission: async (userId, orgId, key) => {
      await requirePermission(userId, orgId, key)
    },
  }
}

// ----------------------------------------------------------------
// Finance Service
// ----------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createFinanceService(organizationId: string, customDb?: any): FinanceService {
  const db = customDb || createTenantDb(organizationId)
  const rawKey = process.env.PAYMENT_ENCRYPTION_KEY
  if (process.env.NODE_ENV === 'production' && (!rawKey || rawKey.replace(/0/g, '').length === 0)) {
    throw new Error('Valid PAYMENT_ENCRYPTION_KEY is required in production')
  }
  const encryptionKey = Buffer.from(
    rawKey || '0000000000000000000000000000000000000000000000000000000000000000',
    'hex',
  )
  return new FinanceService(
    new InvoiceRepository(db),
    new PaymentRepository(db),
    new PaymentProviderAccountRepository(db),
    new SepayAdapter(),
    getEventBus() as never,
    encryptionKey,
  )
}

// ----------------------------------------------------------------
// Instructor Service (Canonical replacement for legacy TeacherService)
// ----------------------------------------------------------------

export function createInstructorService(_userId: string, organizationId: string): InstructorService {
  const db = createTenantDb(organizationId)
  return new InstructorService(db)
}

// ----------------------------------------------------------------
// Class Service (uses InstructorService from @stuvin/team)
// ----------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createClassService(_userId: string, organizationId: string, customDb?: any): ClassService {
  const db = customDb || createTenantDb(organizationId)
  const instructorService = new InstructorService(db)
  return new ClassService(
    new ClassRepository(db),
    new ClassPolicies(createPermissionEngine()),
    new ClassEventPublisher(getEventBus()),
    instructorService,
  )
}

// ----------------------------------------------------------------
// Attendance Service
// ----------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createAttendanceService(userId: string, organizationId: string, customDb?: any): AttendanceService {
  const db = customDb || createTenantDb(organizationId)
  
  const classService = createClassService(userId, organizationId, customDb)
  return new AttendanceService(
    new AttendanceRepository(db),
    new AttendancePolicies(),
    new AttendanceEventPublisher(getEventBus()),
    classService,
  )
}

// ----------------------------------------------------------------
// Payroll Service
// ----------------------------------------------------------------

export function createPayrollService(organizationId: string): PayrollService {
  const db = createTenantDb(organizationId)
  return new PayrollService(
    new PayrollPolicies(),
    new PayrollEvents(getEventBus()),
    new TeacherPayConfigRepository(db),
    new PayrollPeriodRepository(db),
    new PayrollRecordRepository(db),
    new PayrollComponentRepository(db),
    new SessionRepository(db),
    new OrganizationRepository(db),
  )
}

// ----------------------------------------------------------------
// Notification Service (read-only: getMyNotifications, markAsRead, preferences)
// For read-only operations, resolver and channel adapters are not needed
// ----------------------------------------------------------------

export function createNotificationService(db: Prisma.TransactionClient): NotificationService {
  return new NotificationService(
    new NotificationRepository(db),
    null as never // recipientResolver — not needed for read/mark-as-read/preferences
  )
}

// ----------------------------------------------------------------
// Offering Service
// ----------------------------------------------------------------

export function createOfferingService(organizationId: string): OfferingService {
  const db = createTenantDb(organizationId)
  return new OfferingService(db)
}

// ----------------------------------------------------------------
// Entitlement, Credit, Discount (Phase 3.1)
// ----------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createEntitlementService(organizationId: string, customDb?: any): EntitlementService {
  const db = customDb || createTenantDb(organizationId)
  return new EntitlementService(db)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createCreditService(organizationId: string, customDb?: any): CreditService {
  const db = customDb || createTenantDb(organizationId)
  return new CreditService(db)
}

export function createDiscountService(organizationId: string): DiscountService {
  const db = createTenantDb(organizationId)
  return new DiscountService(db)
}

export function createPaymentPlanService(organizationId: string): PaymentPlanService {
  const db = createTenantDb(organizationId)
  return new PaymentPlanService(db)
}

export function createAllocationService(organizationId: string): AllocationService {
  const db = createTenantDb(organizationId)
  return new AllocationService(db)
}

export function createDunningService(organizationId: string): DunningService {
  const db = createTenantDb(organizationId)
  return new DunningService(db)
}

export function createResourceService(organizationId: string): ResourceService {
  const db = createTenantDb(organizationId)
  return new ResourceService(db)
}

export function createAppointmentService(organizationId: string): AppointmentService {
  const db = createTenantDb(organizationId)
  return new AppointmentService(db)
}

// ----------------------------------------------------------------
// POS, Inventory & Gift Cards (Phase 3.4)
// ----------------------------------------------------------------

export function createPosOrderService(organizationId: string): PosOrderService {
  const db = createTenantDb(organizationId)
  return new PosOrderService(db)
}

export function createInventoryService(organizationId: string): InventoryService {
  const db = createTenantDb(organizationId)
  return new InventoryService(db)
}

export function createGiftCardService(organizationId: string): GiftCardService {
  const db = createTenantDb(organizationId)
  return new GiftCardService(db)
}

// ----------------------------------------------------------------
// Customer Portal & Online Booking (Phase 3.5)
// ----------------------------------------------------------------

export function createPortalAccessService(organizationId: string): PortalAccessService {
  const db = createTenantDb(organizationId)
  return new PortalAccessService(db)
}

export function createPortalBookingService(organizationId: string): PortalBookingService {
  const db = createTenantDb(organizationId)
  return new PortalBookingService(db)
}

export function createPortalCheckoutService(organizationId: string): PortalCheckoutService {
  const db = createTenantDb(organizationId)
  return new PortalCheckoutService(db)
}

// ----------------------------------------------------------------
// Marketing, Leads & Sales Pipeline (Phase 3.6)
// ----------------------------------------------------------------

export function createLeadPipelineService(organizationId: string): LeadPipelineService {
  const db = createTenantDb(organizationId)
  return new LeadPipelineService(db)
}

export function createLeadService(organizationId: string): LeadService {
  const db = createTenantDb(organizationId)
  return new LeadService(db)
}

export function createLeadConversionService(organizationId: string): LeadConversionService {
  const db = createTenantDb(organizationId)
  return new LeadConversionService(db)
}

export function createMarketingConsentService(organizationId: string): MarketingConsentService {
  const db = createTenantDb(organizationId)
  return new MarketingConsentService(db)
}

export function createTrialBookingService(organizationId: string): TrialBookingService {
  const db = createTenantDb(organizationId)
  return new TrialBookingService(getEventBus(), db)
}

// ----------------------------------------------------------------
// Marketing Segments, Templates & Campaigns (Phase 3.7)
// ----------------------------------------------------------------

export function createMarketingSegmentService(organizationId: string): MarketingSegmentService {
  const db = createTenantDb(organizationId)
  return new MarketingSegmentService(db)
}

export function createMarketingTemplateService(organizationId: string): MarketingTemplateService {
  const db = createTenantDb(organizationId)
  return new MarketingTemplateService(db)
}

export function createMarketingCampaignService(organizationId: string): MarketingCampaignService {
  const db = createTenantDb(organizationId)
  return new MarketingCampaignService(db)
}

export function createCampaignExecutionService(organizationId: string): CampaignExecutionService {
  const db = createTenantDb(organizationId)
  return new CampaignExecutionService(db)
}

export function createMarketingSuppressionService(organizationId: string): MarketingSuppressionService {
  const db = createTenantDb(organizationId)
  return new MarketingSuppressionService(db)
}

// ----------------------------------------------------------------
// Marketing Automation Journeys & Triggers (Phase 3.8)
// ----------------------------------------------------------------

export function createAutomationJourneyService(organizationId: string): AutomationJourneyService {
  const db = createTenantDb(organizationId)
  return new AutomationJourneyService(db)
}

export function createAutomationTriggerService(organizationId: string): AutomationTriggerService {
  const db = createTenantDb(organizationId)
  return new AutomationTriggerService(db)
}

export function createAutomationExecutionService(organizationId: string): AutomationExecutionService {
  const db = createTenantDb(organizationId)
  return new AutomationExecutionService(db)
}

// ----------------------------------------------------------------
// Unified Inbox & Two-Way Communications (Phase 3.9)
// ----------------------------------------------------------------

import {
  InboxConversationService,
  InboxMessageService,
  InboxReadCursorService,
  InboxDeliveryService,
  InboxInboundService,
  defaultProductionInboxDeliveryProvider,
} from '@stuvin/inbox'

export function createInboxConversationService(): InboxConversationService {
  return new InboxConversationService()
}

export function createInboxMessageService(): InboxMessageService {
  const deliveryService = new InboxDeliveryService(defaultProductionInboxDeliveryProvider)
  return new InboxMessageService(deliveryService)
}

export function createInboxReadCursorService(): InboxReadCursorService {
  return new InboxReadCursorService()
}

export function createInboxDeliveryService(): InboxDeliveryService {
  return new InboxDeliveryService(defaultProductionInboxDeliveryProvider)
}

export function createInboxInboundService(): InboxInboundService {
  return new InboxInboundService()
}

// ----------------------------------------------------------------
// Community Posts, Member Feed & Access Tiers (Phase 4.0)
// ----------------------------------------------------------------

import {
  CommunityTierService,
  CommunityPostService,
  CommunityFeedService,
  CommunityCommentService,
  CommunityReactionService,
  CommunityModerationService,
  CommunitySchedulerService,
  CommunityAccessEvaluatorService,
} from '@stuvin/community'

export function createCommunityTierService(): CommunityTierService {
  return new CommunityTierService()
}

export function createCommunityPostService(): CommunityPostService {
  return new CommunityPostService()
}

export function createCommunityFeedService(): CommunityFeedService {
  return new CommunityFeedService()
}

export function createCommunityCommentService(): CommunityCommentService {
  return new CommunityCommentService()
}

export function createCommunityReactionService(): CommunityReactionService {
  return new CommunityReactionService()
}

export function createCommunityModerationService(): CommunityModerationService {
  return new CommunityModerationService()
}

export function createCommunitySchedulerService(): CommunitySchedulerService {
  return new CommunitySchedulerService()
}

export function createCommunityAccessEvaluatorService(): CommunityAccessEvaluatorService {
  return new CommunityAccessEvaluatorService()
}

// ----------------------------------------------------------------
// Media Library & On-Demand Video (Phase 4.1)
// ----------------------------------------------------------------

import {
  MediaAssetService,
  MediaCollectionService,
  MediaPlaybackService,
  createMediaStorageAdapter,
  type MediaStoragePort,
} from '@stuvin/media'

let defaultStoragePort: MediaStoragePort | null = null

export function getMediaStoragePort(): MediaStoragePort {
  if (!defaultStoragePort) {
    defaultStoragePort = createMediaStorageAdapter()
  }
  return defaultStoragePort
}

export function createMediaAssetService(storagePort?: MediaStoragePort): MediaAssetService {
  return new MediaAssetService(storagePort ?? getMediaStoragePort())
}

export function createMediaCollectionService(): MediaCollectionService {
  return new MediaCollectionService()
}

export function createMediaPlaybackService(storagePort?: MediaStoragePort): MediaPlaybackService {
  return new MediaPlaybackService(storagePort ?? getMediaStoragePort())
}

// ----------------------------------------------------------------
// Mobile Push & Installations (Phase 4.4)
// ----------------------------------------------------------------

import { MobilePushService } from '@stuvin/notification'
import { prisma as globalPrisma } from '@stuvin/db'

export function createMobilePushService(): MobilePushService {
  return new MobilePushService(globalPrisma)
}

// ----------------------------------------------------------------
// Loyalty & Referral (Phase 5.1)
// ----------------------------------------------------------------

import { LoyaltyService, ReferralService } from '@stuvin/loyalty'

export function createLoyaltyService(): LoyaltyService {
  return new LoyaltyService()
}

export function createReferralService(): ReferralService {
  return new ReferralService()
}

// ----------------------------------------------------------------
// Global Search (Phase 5.2)
// ----------------------------------------------------------------

import { SearchService } from '@stuvin/search'

export function createSearchService(): SearchService {
  return new SearchService()
}

// ----------------------------------------------------------------
// Analytics & Metrics (Phase 5.3)
// ----------------------------------------------------------------

import { AnalyticsService } from '@stuvin/analytics'

export function createAnalyticsService(): AnalyticsService {
  return new AnalyticsService()
}

// ----------------------------------------------------------------
// AI Intelligence Layer (Phase 6)
// ----------------------------------------------------------------

import { AiService } from '@stuvin/ai'

export function createAiService(): AiService {
  return new AiService()
}

// ----------------------------------------------------------------
// Organization, Custom Domains & Tenant Export (Wave 0)
// ----------------------------------------------------------------

import {
  OrganizationService,
  CustomDomainService,
  TenantExportService,
} from '@stuvin/organization'

export function createOrganizationService(): typeof OrganizationService {
  return OrganizationService
}

export function createCustomDomainService(): typeof CustomDomainService {
  return CustomDomainService
}

export function createTenantExportService(): typeof TenantExportService {
  return TenantExportService
}
