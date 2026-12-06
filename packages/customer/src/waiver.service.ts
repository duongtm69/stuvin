/**
 * packages/customer/src/waiver.service.ts
 *
 * STUVIN R4-E — Digital Waiver & Legal Evidence Production Engine (GAP-013)
 *
 * Guarantees:
 * 1. Dedicated, immutable SignedWaiver entity persistence
 * 2. Deterministic SHA-256 content integrity hash
 * 3. Exact historical content snapshot preservation across template updates
 * 4. Server-authoritative timestamp (acceptedAt)
 * 5. Signer vs Participant identity separation (adult self-sign & minor proxy sign)
 * 6. Explicit PARENT / GUARDIAN CustomerRelationship validation (blocks IDOR)
 * 7. Secondary CustomerTimelineEvent emission referencing authoritative evidence
 * 8. Zero privileged client shortcuts (stuvin_app + tenant context)
 */

import crypto from 'node:crypto'
import { withTenantContext, HardDeleteForbiddenError, type CustomerRelationshipType } from '@stuvin/db'

export type WaiverType = 'GENERAL' | 'MEMBERSHIP' | 'CHILD'

export class WaiverNotFoundError extends Error {
  code = 'WAIVER_NOT_FOUND'
  statusCode = 404
  constructor(message = 'Bản cam kết không tồn tại') {
    super(message)
    this.name = 'WaiverNotFoundError'
  }
}

export class WaiverAuthorizationError extends Error {
  code = 'WAIVER_AUTHORIZATION_DENIED'
  statusCode = 403
  constructor(message = 'Chỉ Cha/Mẹ hoặc Người giám hộ hợp pháp mới có quyền ký bản cam kết cho người phụ thuộc') {
    super(message)
    this.name = 'WaiverAuthorizationError'
  }
}

export class WaiverImmutabilityError extends Error {
  code = 'WAIVER_IMMUTABLE'
  statusCode = 400
  constructor(message = 'Bản cam kết đã ký là tài liệu pháp lý bất biến và không thể sửa đổi') {
    super(message)
    this.name = 'WaiverImmutabilityError'
  }
}

export interface WaiverTemplate {
  id: string
  type: WaiverType
  title: string
  version: string
  content: string
  validityDays: number // Default 365 days (1 year)
  isRequiredBeforeBooking: boolean
}

export interface HistoricalWaiverReconciliationReport {
  scannedCount: number
  fullyMigratableCount: number
  partiallyMigratableCount: number
  insufficientEvidenceCount: number
  testOnlyCount: number
  migratedCount: number
  details: Array<{
    timelineEventId: string
    classification: 'FULLY_MIGRATABLE' | 'PARTIALLY_MIGRATABLE' | 'INSUFFICIENT_EVIDENCE' | 'TEST_ONLY'
    reasons: string[]
    migratedSignedWaiverId?: string
  }>
}

export interface SignWaiverInput {
  organizationId: string
  participantCustomerProfileId: string
  signerCustomerProfileId?: string | null
  signerUserId?: string | null
  signerFullName: string
  signerEmail?: string | null
  waiverType?: WaiverType
  waiverVersion?: string
  relationshipType?: CustomerRelationshipType | null
  // Legacy aliases
  customerProfileId?: string
  studentId?: string | null
  relationshipToStudent?: string
  // Metadata
  acceptanceMechanism?: string
  ipAddress?: string | null
  userAgent?: string | null
  sourceRoute?: string | null
  idempotencyKey?: string | null
  customDb?: any
}

export interface SignedWaiverRecord {
  id: string
  organizationId: string
  participantCustomerProfileId: string
  signerCustomerProfileId: string | null
  signerUserId: string | null
  signerFullName: string
  signerEmail: string | null
  relationshipType: CustomerRelationshipType | null
  waiverType: WaiverType
  waiverTitle: string
  waiverVersion: string
  contentSnapshot: string
  contentHash: string
  acceptedAt: Date
  expiresAt: Date | null
  acceptanceMechanism: string
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED'
  sourceRoute: string | null
  ipAddress: string | null
  userAgent: string | null
  idempotencyKey: string | null
  // Legacy compatibility fields
  signedAt?: Date
  verificationHash?: string
  relationshipToStudent?: string
}

/**
 * Prepares raw template text for presentation and persistence.
 * Normalizes line breaks to Unix style and trims leading/trailing whitespace.
 * MUST be executed BEFORE presentation to the signer and persistence.
 */
export function prepareAcceptedWaiverContent(rawText: string): string {
  return (rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim()
}

/**
 * Canonicalizes waiver content prior to signing (alias for prepareAcceptedWaiverContent).
 */
export function canonicalizeWaiverContent(rawText: string): string {
  return prepareAcceptedWaiverContent(rawText)
}

/**
 * Computes exact SHA-256 hash of the presented/persisted content.
 * INVARIANT: SHA-256(UTF-8(exactContent)) == contentHash.
 * Modifying any single byte, space, or newline in exactContent will cause verification to fail.
 * Zero post-presentation lossy normalization is performed.
 */
export function computeExactContentHash(exactContent: string): string {
  return crypto.createHash('sha256').update(exactContent || '', 'utf8').digest('hex')
}

/**
 * Computes hash of waiver content using exact UTF-8 byte hashing.
 */
export function computeWaiverContentHash(content: string): string {
  return computeExactContentHash(content)
}

/**
 * Verifies that persisted content matches its expected cryptographic integrity hash.
 * Modifying even a single character or whitespace character causes verification to fail.
 */
export function verifyWaiverContentIntegrity(exactContent: string, expectedHash: string): boolean {
  if (!exactContent || !expectedHash) return false
  return computeExactContentHash(exactContent) === expectedHash
}

export class WaiverService {
  /**
   * Returns waiver templates configured for the studio (or sensible localized defaults).
   */
  async getStudioWaiverTemplates(organizationId: string, customDb?: any): Promise<WaiverTemplate[]> {
    const run = async (tx: any) => {
      const org = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { name: true, settings: true },
      })

      const studioName = org?.name || 'Studio'
      const settings = (org?.settings as Record<string, unknown>) || {}
      const customWaivers = (settings.waivers as Record<string, any>) || {}

      const defaultTemplates: WaiverTemplate[] = [
        {
          id: 'tmpl_general',
          type: 'GENERAL',
          title: customWaivers.title || `Bản Cam Kết Sức Khỏe & Miễn Trừ Trách Nhiệm — ${studioName}`,
          version: customWaivers.version || 'v1.0',
          content: customWaivers.waiverText || `Tôi xác nhận bản thân có đủ điều kiện sức khỏe để tham gia các lớp tập luyện tại ${studioName}. Tôi đồng ý tuân thủ hướng dẫn của Huấn luyện viên và chấp nhận mọi rủi ro thông thường phát sinh trong quá trình vận động.`,
          validityDays: customWaivers.validityDays || 365,
          isRequiredBeforeBooking: customWaivers.required ?? true,
        },
        {
          id: 'tmpl_membership',
          type: 'MEMBERSHIP',
          title: `Điều Khoản & Quy Định Thẻ Hội Viên — ${studioName}`,
          version: 'v1.0',
          content: `Hội viên đồng ý với các chính sách bảo lưu, hoàn hủy và gia hạn gói tập của ${studioName}. Các buổi tập chưa sử dụng sẽ hết hạn theo thời hạn quy định trên thẻ.`,
          validityDays: 365,
          isRequiredBeforeBooking: false,
        },
        {
          id: 'tmpl_child',
          type: 'CHILD',
          title: `Giấy Đồng Thuận Của Phụ Huynh / Người Giám Hộ — ${studioName}`,
          version: 'v1.0',
          content: `Với tư cách là Cha/Mẹ hoặc Người giám hộ hợp pháp, tôi đồng ý cho con tham gia lớp học tại ${studioName} và cam kết tình trạng sức khỏe của con phù hợp với giáo trình.`,
          validityDays: 365,
          isRequiredBeforeBooking: true,
        },
      ]

      return defaultTemplates.map((def) => {
        const custom = customWaivers[def.type]
        const merged = custom ? { ...def, ...custom } : def
        return {
          ...merged,
          content: prepareAcceptedWaiverContent(merged.content),
        }
      })
    }

    if (customDb) {
      return run(customDb)
    }
    return withTenantContext(organizationId, run)
  }

  /**
   * Signs a waiver digitally and creates an immutable SignedWaiver evidence record.
   */
  async signWaiver(input: SignWaiverInput): Promise<SignedWaiverRecord> {
    const {
      organizationId,
      waiverType = 'GENERAL',
      signerFullName,
      signerEmail,
      signerUserId,
      acceptanceMechanism = 'DIGITAL_CHECKBOX',
      ipAddress = null,
      userAgent = null,
      sourceRoute = '/api/customer/waivers',
      idempotencyKey,
      customDb,
    } = input

    // 1. Resolve Effective Participant and Signer Profile IDs
    const participantId = input.participantCustomerProfileId || input.customerProfileId || input.studentId
    if (!participantId) {
      throw new Error('participantCustomerProfileId is required')
    }

    const signerProfileId = input.signerCustomerProfileId || input.customerProfileId || participantId

    const execute = async (tx: any) => {
      // 2. Authorization Check (Self vs Dependent)
      let relationshipType: CustomerRelationshipType | null = null

      if (signerProfileId !== participantId) {
        // Proxy signing for dependent: verify explicit PARENT or GUARDIAN relationship
        const rel = await tx.customerRelationship.findFirst({
          where: {
            organizationId,
            customerId: signerProfileId,
            relatedCustomerId: participantId,
            status: 'ACTIVE',
            deletedAt: null,
          },
        })

        if (!rel || !['PARENT', 'GUARDIAN'].includes(rel.relationshipType)) {
          throw new WaiverAuthorizationError()
        }

        relationshipType = rel.relationshipType
      }

      // 3. Resolve Authoritative Waiver Template & Exact Text
      const templates = await this.getStudioWaiverTemplates(organizationId, tx)
      const fallbackTmpl: WaiverTemplate = {
        id: 'tmpl_fallback',
        type: waiverType,
        title: 'Studio Liability & Health Waiver',
        version: 'v1.0',
        content: 'I confirm that I am in good health and participate at my own risk.',
        isRequiredBeforeBooking: true,
        validityDays: 365,
      }
      const matchedTmpl: WaiverTemplate = templates.find((t) => t.type === waiverType) || templates[0] || fallbackTmpl

      const effectiveVersion = input.waiverVersion || matchedTmpl.version || 'v1.0'
      const canonicalContent = prepareAcceptedWaiverContent(matchedTmpl.content)
      const contentHash = computeExactContentHash(canonicalContent)

      // 4. Server-Authoritative Timestamp (Client timestamp cannot be trusted)
      const acceptedAt = new Date()
      const validityDays = matchedTmpl.validityDays || 365
      const expiresAt = new Date(acceptedAt.getTime() + validityDays * 24 * 60 * 60 * 1000)

      // 5. Concurrency & Idempotency Check
      if (idempotencyKey) {
        const existing = await tx.signedWaiver.findFirst({
          where: {
            organizationId,
            idempotencyKey,
          },
        })
        if (existing) {
          // Verify that this idempotencyKey is for the EXACT SAME contract
          if (
            existing.participantCustomerProfileId === participantId &&
            existing.waiverType === waiverType &&
            existing.waiverVersion === effectiveVersion &&
            existing.contentHash === contentHash
          ) {
            return this.mapToRecord(existing)
          }
          throw new WaiverImmutabilityError('Idempotency key collision across different waiver contracts')
        }
      }

      // Check if identical active signed waiver already exists for this participant for the SAME version AND contentHash
      const existingActive = await tx.signedWaiver.findFirst({
        where: {
          organizationId,
          participantCustomerProfileId: participantId,
          waiverType,
          waiverVersion: effectiveVersion,
          contentHash,
          status: 'ACTIVE',
          OR: [{ expiresAt: null }, { expiresAt: { gt: acceptedAt } }],
        },
        orderBy: { acceptedAt: 'desc' },
      })

      if (existingActive) {
        // Replay existing active waiver evidence idempotently for identical contract
        return this.mapToRecord(existingActive)
      }

      // 6. Create Immutable SignedWaiver Evidence Record
      const signedWaiver = await tx.signedWaiver.create({
        data: {
          organizationId,
          participantCustomerProfileId: participantId,
          signerCustomerProfileId: signerProfileId,
          signerUserId: signerUserId || null,
          signerFullName: signerFullName.trim(),
          signerEmail: signerEmail?.trim() || null,
          relationshipType,
          waiverType,
          waiverTitle: matchedTmpl.title,
          waiverVersion: effectiveVersion,
          contentSnapshot: canonicalContent,
          contentHash,
          acceptedAt,
          expiresAt,
          acceptanceMechanism,
          sourceRoute,
          ipAddress,
          userAgent,
          idempotencyKey: idempotencyKey || null,
          status: 'ACTIVE',
        },
      })

      // 7. Emit Secondary CustomerTimelineEvent referencing Authoritative Evidence
      try {
        await tx.customerTimelineEvent.create({
          data: {
            organizationId,
            customerId: participantId,
            eventType: 'WAIVER_SIGNED',
            sourceDomain: 'waiver',
            sourceEntityId: signedWaiver.id,
            actorUserId: signerUserId || null,
            actorName: signerFullName,
            idempotencyKey: `waiver_timeline_${signedWaiver.id}`,
            payload: {
              signedWaiverId: signedWaiver.id,
              waiverType: signedWaiver.waiverType,
              waiverVersion: signedWaiver.waiverVersion,
              contentHash: signedWaiver.contentHash,
              signerCustomerProfileId: signedWaiver.signerCustomerProfileId,
              signerUserId: signedWaiver.signerUserId,
              signerFullName: signedWaiver.signerFullName,
              acceptedAt: signedWaiver.acceptedAt.toISOString(),
              expiresAt: signedWaiver.expiresAt?.toISOString(),
            },
          },
        })
      } catch {
        // Non-blocking secondary timeline log failure
      }

      return this.mapToRecord(signedWaiver)
    }

    if (customDb) {
      return execute(customDb)
    }
    return withTenantContext(organizationId, execute)
  }

  /**
   * Fast verification check: has the customer signed the CURRENT active waiver contract?
   * Evaluates organizationId, participantCustomerProfileId, waiverType, requiredVersion,
   * requiredContentHash (if provided), status: 'ACTIVE', and unexpired validity.
   *
   * If requiredVersion is omitted, dynamically resolves the studio's CURRENT required version
   * from organization.settings.waivers.
   */
  static async isWaiverValid(
    organizationId: string,
    participantCustomerProfileId: string,
    waiverType: WaiverType = 'GENERAL',
    customDb?: any,
    requiredVersion?: string,
    requiredContentHash?: string,
  ): Promise<boolean> {
    const run = async (tx: any) => {
      let targetVersion = requiredVersion

      // If requiredVersion was not provided by caller, look up studio's CURRENT required version
      if (!targetVersion) {
        const org = await tx.organization.findUnique({
          where: { id: organizationId },
          select: { settings: true },
        })
        const settings = (org?.settings as Record<string, any>) || {}
        const waiverSettings = (settings.waivers as Record<string, any>) || {}
        targetVersion = waiverSettings[waiverType]?.version || waiverSettings.version || 'v1.0'
      }

      const now = new Date()

      const active = await tx.signedWaiver.findFirst({
        where: {
          organizationId,
          participantCustomerProfileId,
          waiverType,
          waiverVersion: targetVersion,
          ...(requiredContentHash ? { contentHash: requiredContentHash } : {}),
          status: 'ACTIVE',
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        orderBy: { acceptedAt: 'desc' },
      })

      return Boolean(active)
    }

    if (customDb) {
      return run(customDb)
    }
    return withTenantContext(organizationId, run)
  }

  async isWaiverValid(
    organizationId: string,
    participantCustomerProfileId: string,
    waiverType: WaiverType = 'GENERAL',
    customDb?: any,
    requiredVersion?: string,
    requiredContentHash?: string,
  ): Promise<boolean> {
    return WaiverService.isWaiverValid(
      organizationId,
      participantCustomerProfileId,
      waiverType,
      customDb,
      requiredVersion,
      requiredContentHash,
    )
  }

  /**
   * Lists signed waivers for a specific customer (as participant or signer).
   */
  async listCustomerSignedWaivers(
    organizationId: string,
    customerProfileId: string,
    customDb?: any,
  ): Promise<SignedWaiverRecord[]> {
    const run = async (tx: any) => {
      const records = await tx.signedWaiver.findMany({
        where: {
          organizationId,
          OR: [
            { participantCustomerProfileId: customerProfileId },
            { signerCustomerProfileId: customerProfileId },
          ],
        },
        orderBy: { acceptedAt: 'desc' },
      })

      return records.map((r: any) => this.mapToRecord(r))
    }

    if (customDb) {
      return run(customDb)
    }
    return withTenantContext(organizationId, run)
  }

  /**
   * Retrieves full immutable evidence for a signed waiver by ID.
   */
  async getSignedWaiverEvidence(
    organizationId: string,
    waiverId: string,
    customDb?: any,
  ): Promise<SignedWaiverRecord> {
    const run = async (tx: any) => {
      const record = await tx.signedWaiver.findFirst({
        where: {
          id: waiverId,
          organizationId,
        },
      })

      if (!record) throw new WaiverNotFoundError()
      return this.mapToRecord(record)
    }

    if (customDb) {
      return run(customDb)
    }
    return withTenantContext(organizationId, run)
  }

  /**
   * Attempts to mutate critical evidence fields fail closed.
   */
  async updateSignedWaiverEvidence(..._args: any[]): Promise<never> {
    throw new WaiverImmutabilityError()
  }

  /**
   * Hard delete is prohibited.
   */
  async deleteSignedWaiverEvidence(..._args: any[]): Promise<never> {
    throw new HardDeleteForbiddenError('SignedWaiver')
  }

  /**
   * Reconciles historical CustomerTimelineEvent records for waiver evidence.
   * Classifies evidence honestly into:
   * - FULLY_MIGRATABLE: Contains complete participant, signer, timestamp, version, and content/hash.
   * - PARTIALLY_MIGRATABLE: Contains participant and timestamp, but lacks full content snapshot.
   * - INSUFFICIENT_EVIDENCE: Missing participant or corrupted payload; cannot be migrated.
   * - TEST_ONLY: Synthetic test artifacts.
   * Never fabricates missing fields. Never deletes original CustomerTimelineEvent.
   */
  async reconcileHistoricalTimelineWaivers(
    organizationId: string,
    customDb?: any,
  ): Promise<HistoricalWaiverReconciliationReport> {
    const run = async (tx: any) => {
      const events = await tx.customerTimelineEvent.findMany({
        where: {
          organizationId,
          eventType: 'WAIVER_SIGNED',
        },
        orderBy: { createdAt: 'asc' },
      })

      const report: HistoricalWaiverReconciliationReport = {
        scannedCount: events.length,
        fullyMigratableCount: 0,
        partiallyMigratableCount: 0,
        insufficientEvidenceCount: 0,
        testOnlyCount: 0,
        migratedCount: 0,
        details: [],
      }

      for (const ev of events) {
        const payload = (ev.payload as Record<string, any>) || {}
        const isTest = ev.sourceRoute?.includes('test') || payload.isTest === true || ev.id.startsWith('test_')
        if (isTest) {
          report.testOnlyCount++
          report.details.push({
            timelineEventId: ev.id,
            classification: 'TEST_ONLY',
            reasons: ['Synthetic test fixture'],
          })
          continue
        }

        const participantId = ev.customerId || payload.participantCustomerProfileId || payload.customerProfileId
        const signerName = payload.signerFullName || ev.actorName
        const contentHash = payload.contentHash || payload.verificationHash
        const rawContent = payload.rawContent || payload.contentSnapshot
        const waiverVersion = payload.waiverVersion || payload.version

        if (!participantId || (!contentHash && !rawContent)) {
          report.insufficientEvidenceCount++
          report.details.push({
            timelineEventId: ev.id,
            classification: 'INSUFFICIENT_EVIDENCE',
            reasons: ['Missing participantCustomerProfileId or cryptographic content/hash'],
          })
          continue
        }

        if (rawContent && contentHash && signerName && waiverVersion) {
          report.fullyMigratableCount++
          report.details.push({
            timelineEventId: ev.id,
            classification: 'FULLY_MIGRATABLE',
            reasons: ['Complete authoritative evidence payload present'],
          })
        } else {
          report.partiallyMigratableCount++
          report.details.push({
            timelineEventId: ev.id,
            classification: 'PARTIALLY_MIGRATABLE',
            reasons: ['Partial legacy evidence; missing raw content snapshot or version'],
          })
        }
      }

      return report
    }

    if (customDb) {
      return run(customDb)
    }
    return withTenantContext(organizationId, run)
  }

  private mapToRecord(r: any): SignedWaiverRecord {
    const now = new Date()
    const isExpired = r.expiresAt && new Date(r.expiresAt) <= now
    const effectiveStatus = isExpired ? 'EXPIRED' : (r.status as 'ACTIVE' | 'REVOKED' | 'EXPIRED')

    return {
      id: r.id,
      organizationId: r.organizationId,
      participantCustomerProfileId: r.participantCustomerProfileId,
      signerCustomerProfileId: r.signerCustomerProfileId,
      signerUserId: r.signerUserId,
      signerFullName: r.signerFullName,
      signerEmail: r.signerEmail,
      relationshipType: r.relationshipType,
      waiverType: r.waiverType as WaiverType,
      waiverTitle: r.waiverTitle,
      waiverVersion: r.waiverVersion,
      contentSnapshot: r.contentSnapshot,
      contentHash: r.contentHash,
      acceptedAt: r.acceptedAt,
      expiresAt: r.expiresAt,
      acceptanceMechanism: r.acceptanceMechanism,
      status: effectiveStatus,
      sourceRoute: r.sourceRoute,
      ipAddress: r.ipAddress,
      userAgent: r.userAgent,
      idempotencyKey: r.idempotencyKey,
      // Legacy backwards compatibility aliases
      signedAt: r.acceptedAt,
      verificationHash: r.contentHash,
      relationshipToStudent: r.relationshipType || 'SELF',
    }
  }
}
