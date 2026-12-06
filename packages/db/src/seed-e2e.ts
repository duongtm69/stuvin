/**
 * packages/db/src/seed-e2e.ts
 *
 * Deterministic E2E test fixture seed script.
 * Seeds studio1 (Org A) and studio2 (Org B) for subdomain E2E testing.
 */

import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { assertDemoSeedSafe } from './demo-seed-guard'

const prisma = new PrismaClient()

export async function seedE2E() {
  assertDemoSeedSafe()
  console.log('🌱 Seeding deterministic E2E database fixtures...\n')

  // Clean up existing data in reverse order of dependencies
  await prisma.mobilePushSubscription.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.mobilePushEndpoint.deleteMany({ where: { userId: { in: ['usr_e2e_admin', 'usr_e2e_restricted'] } } })
  await prisma.mediaProcessingEvent.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityPostMediaAttachment.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.mediaCollectionItem.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.mediaCollectionAudience.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.mediaCollection.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.mediaUploadSession.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.mediaAsset.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityModerationEvent.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityReaction.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityComment.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityAccessGrant.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityPostAudience.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityPostRevision.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityPost.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityAccessTierRule.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityAccessTier.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.communityRateLimitHit.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.automationExecutionAttempt.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.inboxDeliveryAttempt.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.inboxMessageDelivery.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.inboxMessage.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.inboxParticipant.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.inboxReadCursor.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.inboxConversationEvent.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.inboxConversation.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.automationStepExecution.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.automationEnrollment.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.automationJourneyVersion.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.automationJourney.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.marketingConsentRecord.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.leadActivity.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.lead.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.leadPipelineStage.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.leadPipeline.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.posOrderLine.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.posOrder.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.inventoryLedgerEntry.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.inventoryItem.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.giftCardLedgerEntry.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.giftCard.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.appointmentResource.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.appointment.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.attendanceRecord.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.enrollment.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.classSession.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.classSchedule.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.spot.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.spotLayout.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.room.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.resource.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.location.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.notificationDelivery.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.notification.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.payrollComponent.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.payrollRecord.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.payrollPeriod.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.tuitionLedgerEntry.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.paymentAllocation.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.paymentPlanInstallment.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.paymentPlan.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.payment.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.invoice.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.paymentProviderAccount.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.onlineCheckoutSession.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.customerPortalAccess.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.customerTimelineEvent.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.customerRelationship.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.creditLedgerEntry.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.entitlement.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.discount.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.membership.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.customerProfile.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.payRate.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.instructorProfile.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.staffHour.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.staffTask.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.staffProfile.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.session.deleteMany({ where: { userId: { in: ['usr_e2e_admin', 'usr_e2e_restricted'] } } })
  await prisma.account.deleteMany({ where: { userId: { in: ['usr_e2e_admin', 'usr_e2e_restricted'] } } })
  await prisma.inboxRateLimitHit.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.marketingSegment.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.marketingTemplate.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.customerTagDefinition.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.dailyMetricSnapshot.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.orgMessagingConfig.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.platformSubscription.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.teamInvitation.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.emailDeliveryLog.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.featureFlag.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.auditLogBusiness.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.userWorkspace.deleteMany({ where: { workspaceId: { in: ['ws_org_e2e_studio1', 'ws_org_e2e_studio2'] } } })
  await prisma.workspace.deleteMany({ where: { organizationId: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } } })
  await prisma.organization.deleteMany({ where: { OR: [{ id: { in: ['org_e2e_studio1', 'org_e2e_studio2'] } }, { slug: { in: ['studio1', 'studio2'] } }] } })
  await prisma.user.deleteMany({ where: { id: { in: ['usr_e2e_admin', 'usr_e2e_restricted'] } } })

  // 1. Create Users
  const adminUser = await prisma.user.create({
    data: {
      id: 'usr_e2e_admin',
      name: 'E2E Admin User',
      email: 'e2e-admin@stuvin.local',
      emailVerified: true,
    },
  })

  const restrictedUser = await prisma.user.create({
    data: {
      id: 'usr_e2e_restricted',
      name: 'E2E Restricted User',
      email: 'e2e-restricted@stuvin.local',
      emailVerified: true,
    },
  })

  // Platform-admin browser batteries require a real super-admin login. Keep this
  // fixed credential confined to the disposable E2E database, not normal seeds.
  if (process.env.E2E_TEST === 'true') {
    const passwordHash = await bcrypt.hash('Password123!', 10)
    const platformAdmin = await prisma.user.upsert({
      where: { email: 'admin@stuvin.com' },
      update: { isSuperAdmin: true, emailVerified: true, twoFactorEnabled: false },
      create: {
        id: 'usr_e2e_platform_admin',
        name: 'E2E Platform Admin',
        email: 'admin@stuvin.com',
        emailVerified: true,
        isSuperAdmin: true,
        twoFactorEnabled: false,
      },
    })
    await prisma.account.upsert({
      where: { id: `account_${platformAdmin.id}` },
      update: { password: passwordHash },
      create: {
        id: `account_${platformAdmin.id}`,
        userId: platformAdmin.id,
        accountId: platformAdmin.email,
        providerId: 'credential',
        password: passwordHash,
      },
    })

    // The CMS authoring journey starts from a real category before creating a
    // draft. Provision only that prerequisite in the disposable E2E database.
    await prisma.blogCategory.upsert({
      where: { slug: 'e2e-editorial' },
      update: { isActive: true, deletedAt: null },
      create: { name: 'E2E Editorial', slug: 'e2e-editorial', isActive: true },
    })
  }

  // 2. Create Organizations
  const org1 = await prisma.organization.create({
    data: {
      id: 'org_e2e_studio1',
      name: 'Studio One',
      slug: 'studio1',
    },
  })

  const org2 = await prisma.organization.create({
    data: {
      id: 'org_e2e_studio2',
      name: 'Studio Two',
      slug: 'studio2',
    },
  })

  // 2.5 Feature Flags
  await prisma.featureFlag.deleteMany({ where: { organizationId: { in: [org1.id, org2.id] } } })
  await prisma.featureFlag.createMany({
    data: [
      { organizationId: org1.id, key: 'feature_offerings_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_offerings_enabled', enabled: true },
      { organizationId: org1.id, key: 'feature_appointments_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_appointments_enabled', enabled: true },
      { organizationId: org1.id, key: 'feature_pos_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_pos_enabled', enabled: true },
      { organizationId: org1.id, key: 'feature_customer_portal_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_customer_portal_enabled', enabled: true },
      { organizationId: org1.id, key: 'feature_marketing_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_marketing_enabled', enabled: true },
      { organizationId: org1.id, key: 'feature_marketing_automation_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_marketing_automation_enabled', enabled: true },
      { organizationId: org1.id, key: 'feature_inbox_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_inbox_enabled', enabled: true },
      { organizationId: org1.id, key: 'feature_community_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_community_enabled', enabled: true },
      { organizationId: org1.id, key: 'feature_media_library_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_media_library_enabled', enabled: true },
      { organizationId: org1.id, key: 'feature_pwa_enabled', enabled: true },
      { organizationId: org2.id, key: 'feature_pwa_enabled', enabled: true },
    ]
  })

  // 3. Create Memberships
  await prisma.membership.create({
    data: {
      id: 'mem_e2e_admin_org1',
      organizationId: org1.id,
      userId: adminUser.id,
      role: 'ADMIN',
    },
  })

  await prisma.membership.create({
    data: {
      id: 'mem_e2e_admin_org2',
      organizationId: org2.id,
      userId: adminUser.id,
      role: 'ADMIN',
    },
  })

  await prisma.membership.create({
    data: {
      id: 'mem_e2e_restricted_org1',
      organizationId: org1.id,
      userId: restrictedUser.id,
      role: 'INSTRUCTOR',
    },
  })

  // 4. Create Better Auth Sessions for Login
  await prisma.session.create({
    data: {
      id: 'sess_e2e_admin_token',
      userId: adminUser.id,
      token: 'zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L',
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      ipAddress: '127.0.0.1',
      userAgent: 'Playwright-E2E',
    },
  })

  await prisma.session.create({
    data: {
      id: 'sess_e2e_restricted_token',
      userId: restrictedUser.id,
      token: 'dSvJgtQXyZt1zk5jSC9s3ciBwtoLK3uP',
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      ipAddress: '127.0.0.1',
      userAgent: 'Playwright-E2E',
    },
  })

  // 5. Create Customer Profiles in Org1
  const student1 = await prisma.customerProfile.create({
    data: {
      id: 'stu_e2e_1',
      organizationId: org1.id,
      fullName: 'Nguyễn Văn E2E',
      email: 'student1@e2e.local',
      phone: '0901234567',
      status: 'ACTIVE',
    },
  })

  const student2 = await prisma.customerProfile.create({
    data: {
      id: 'stu_e2e_2',
      organizationId: org1.id,
      fullName: 'Trần Thị E2E',
      email: 'student2@e2e.local',
      phone: '0907654321',
      status: 'ACTIVE',
    },
  })

  // 6. Create Staff & Instructor in Org1
  const staff1 = await prisma.staffProfile.create({
    data: {
      id: 'stf_e2e_1',
      organizationId: org1.id,
      fullName: 'Phạm Văn E2E Teacher',
      email: 'teacher1@e2e.local',
      phone: '0912345678',
      status: 'ACTIVE',
    },
  })
  const teacherInstructor1 = await prisma.instructorProfile.create({
    data: {
      id: 'ins_e2e_1',
      organizationId: org1.id,
      staffProfileId: staff1.id,
      fullName: staff1.fullName,
      status: 'ACTIVE',
    },
  })

  // 7. Create ClassSchedule in Org1 (capacity = 1)
  const class1 = await prisma.classSchedule.create({
    data: {
      id: 'cls_e2e_1',
      organizationId: org1.id,
      name: 'Lớp Yoga E2E',
      description: 'Lớp học Yoga E2E thử nghiệm',
      instructorProfileId: teacherInstructor1.id,
      maxCapacity: 1,
      startAt: new Date(),
      endAt: new Date(Date.now() + 30 * 86400000),
      status: 'ONGOING',
      enrollmentFeeAmount: 500000,
      enrollmentFeeCurrency: 'VND',
    },
  })

  // 8. Create Enrollments (Student 1 ACTIVE, Student 2 WAITLISTED)
  const enrollment1 = await prisma.enrollment.create({
    data: {
      id: 'enr_e2e_1',
      organizationId: org1.id,
      classScheduleId: class1.id,
      customerProfileId: student1.id,
      status: 'ACTIVE',
      enrollmentFeeAmountSnapshot: 500000,
      enrollmentFeeCurrencySnapshot: 'VND',
    },
  })

  const enrollment2 = await prisma.enrollment.create({
    data: {
      id: 'enr_e2e_2',
      organizationId: org1.id,
      classScheduleId: class1.id,
      customerProfileId: student2.id,
      status: 'WAITLISTED',
      waitlistPosition: 1,
      enrollmentFeeAmountSnapshot: 500000,
      enrollmentFeeCurrencySnapshot: 'VND',
    },
  })

  // 9. Create ClassSession in Org1
  const session1 = await prisma.classSession.create({
    data: {
      id: 'sess_e2e_1',
      organizationId: org1.id,
      classScheduleId: class1.id,
      startsAt: new Date(Date.now() + 86400000),
      endsAt: new Date(Date.now() + 90000000),
      status: 'SCHEDULED',
    },
  })

  // Create attendance record for student1
  await prisma.attendanceRecord.create({
    data: {
      id: 'att_e2e_1',
      organizationId: org1.id,
      classSessionId: session1.id,
      customerProfileId: student1.id,
      status: 'PRESENT',
      recordedBy: adminUser.id,
    },
  })

  // 10. Create Invoice in Org1 (PENDING)
  const invoice1 = await prisma.invoice.create({
    data: {
      id: 'inv_e2e_1',
      organizationId: org1.id,
      customerProfileId: student1.id,
      sourceType: 'ENROLLMENT',
      sourceId: enrollment1.id,
      sourceKey: 'enrollment:enr_e2e_1:activation',
      amount: 500000,
      currency: 'VND',
      description: 'Học phí lớp E2E',
      pricingSourceType: 'CLASS_SCHEDULE',
      pricingSourceId: class1.id,
      paymentCode: 'STVE2E001',
      status: 'PENDING',
      dueAt: new Date(Date.now() + 7 * 86400000),
    },
  })

  // 11. Create Payroll Period in Org1 (DRAFT)
  const payrollPeriod1 = await prisma.payrollPeriod.create({
    data: {
      id: 'pyr_e2e_1',
      organizationId: org1.id,
      period: '2026-08',
      status: 'DRAFT',
    },
  })

  // 12. Create Unread Notification in Org1 for Admin User
  const notification1 = await prisma.notification.create({
    data: {
      id: 'notif_e2e_1',
      organizationId: org1.id,
      recipientUserId: adminUser.id,
      type: 'IN_APP',
      title: 'Lịch học mới E2E',
      body: 'Buổi học Lớp Yoga E2E vừa được tạo',
    },
  })

  // 13. Create Phase 2.1 Deterministic UAT Fixtures
  // 13a. Active & Archived Location / Room
  const locActive = await prisma.location.create({
    data: {
      id: 'loc_uat_active',
      organizationId: org1.id,
      name: 'Chi nhánh Quận 1',
      code: 'Q1',
      address: '123 Lê Lợi, Q.1, TP.HCM',
      status: 'ACTIVE',
    },
  })

  await prisma.location.create({
    data: {
      id: 'loc_uat_archived',
      organizationId: org1.id,
      name: 'Chi nhánh Cũ (Đã Lưu Trữ)',
      code: 'OLD',
      address: '456 Nguyễn Huệ, Q.1',
      status: 'ARCHIVED',
    },
  })

  const roomActive = await prisma.room.create({
    data: {
      id: 'room_uat_active',
      organizationId: org1.id,
      locationId: locActive.id,
      name: 'Phòng Yoga Lotus 101',
      capacity: 20,
      status: 'ACTIVE',
    },
  })

  await prisma.room.create({
    data: {
      id: 'room_uat_archived',
      organizationId: org1.id,
      locationId: locActive.id,
      name: 'Phòng Kho (Đã Lưu Trữ)',
      capacity: 5,
      status: 'ARCHIVED',
    },
  })

  // 13b. Referenced & Unreferenced SpotLayouts
  await prisma.spotLayout.create({
    data: {
      id: 'layout_uat_referenced',
      organizationId: org1.id,
      roomId: roomActive.id,
      name: 'Sơ đồ thảm 15 chỗ (Đã gán lịch)',
      version: 1,
      spots: {
        create: [
          { organizationId: org1.id, label: 'A1', x: 10, y: 10, ordering: 1 },
          { organizationId: org1.id, label: 'A2', x: 20, y: 10, ordering: 2 },
          { organizationId: org1.id, label: 'A3', x: 30, y: 10, ordering: 3 },
        ],
      },
    },
  })

  await prisma.spotLayout.create({
    data: {
      id: 'layout_uat_unreferenced',
      organizationId: org1.id,
      roomId: roomActive.id,
      name: 'Sơ đồ Nháp (Chưa gán lịch - Cho phép sửa)',
      version: 1,
      spots: {
        create: [
          { organizationId: org1.id, label: 'B1', x: 15, y: 15, ordering: 1 },
          { organizationId: org1.id, label: 'B2', x: 25, y: 15, ordering: 2 },
        ],
      },
    },
  })

  // 13c. Legacy Schedule without Location/Room
  await prisma.classSchedule.create({
    data: {
      id: 'cls_uat_legacy',
      organizationId: org1.id,
      name: 'Lớp Legacy Online (Không gán Vị trí/Phòng)',
      description: 'Lớp học kế thừa từ Phase 1.5',
      instructorProfileId: teacherInstructor1.id,
      maxCapacity: 50,
      startAt: new Date(),
      endAt: new Date(Date.now() + 60 * 86400000),
      status: 'SCHEDULED',
      locationId: null,
      roomId: null,
    },
  })

  // 13d. StaffProfile without login user
  const staffNoUser = await prisma.staffProfile.create({
    data: {
      id: 'stf_uat_nouser',
      organizationId: org1.id,
      fullName: 'Vũ Thị Lễ Tân (Không cần Tài khoản)',
      email: 'letan.unregistered@stuvin.local',
      phone: '0988776655',
      status: 'ACTIVE',
      userId: null,
    },
  })

  // 13e. StaffTask
  await prisma.staffTask.create({
    data: {
      id: 'tsk_uat_1',
      organizationId: org1.id,
      title: 'Vệ sinh phòng Yoga Lotus 101 trước giờ học',
      description: 'Khử khuẩn thảm và kiểm tra âm thanh',
      status: 'TODO',
      assigneeId: staffNoUser.id,
      dueDate: new Date(Date.now() + 86400000),
    },
  })

  // 13f. InstructorProfile and HOURLY, PER_CLASS, PER_HEAD PayRates
  const instructor1 = await prisma.instructorProfile.create({
    data: {
      id: 'inst_uat_1',
      organizationId: org1.id,
      staffProfileId: staffNoUser.id,
      fullName: 'Phạm Văn E2E Instructor',
      status: 'ACTIVE',
    },
  })

  // Hourly Rate 1: 150,000 VND valid from 2026-01-01 to 2026-08-01T10:00:00Z
  const rateHourlyOld = await prisma.payRate.create({
    data: {
      id: 'rate_uat_hourly_old',
      organizationId: org1.id,
      instructorProfileId: instructor1.id,
      type: 'HOURLY',
      amount: 150000,
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      effectiveTo: new Date('2026-08-01T10:00:00Z'),
    },
  })

  // Hourly Rate 2: 200,000 VND valid from 2026-08-01T10:00:00Z onwards
  await prisma.payRate.create({
    data: {
      id: 'rate_uat_hourly_new',
      organizationId: org1.id,
      instructorProfileId: instructor1.id,
      type: 'HOURLY',
      amount: 200000,
      effectiveFrom: new Date('2026-08-01T10:00:00Z'),
      effectiveTo: null,
    },
  })

  await prisma.payRate.create({
    data: {
      id: 'rate_uat_per_class',
      organizationId: org1.id,
      instructorProfileId: instructor1.id,
      type: 'PER_CLASS',
      amount: 300000,
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      effectiveTo: null,
    },
  })

  await prisma.payRate.create({
    data: {
      id: 'rate_uat_per_head',
      organizationId: org1.id,
      instructorProfileId: instructor1.id,
      type: 'PER_HEAD',
      amount: 50000,
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      effectiveTo: null,
    },
  })

  // 13g. StaffHour Rate-Boundary Scenario (Attempted shift 08:00 - 12:00 crosses transition at 10:00)
  await prisma.staffHour.create({
    data: {
      id: 'sh_uat_1',
      organizationId: org1.id,
      staffProfileId: staffNoUser.id,
      startAt: new Date('2026-08-01T06:00:00Z'),
      endAt: new Date('2026-08-01T09:30:00Z'),
      timezone: 'Asia/Ho_Chi_Minh',
      rateAmount: 150000,
      rateCurrency: 'VND',
      payRateId: rateHourlyOld.id,
      notes: 'Ca trực sáng hợp lệ (trước thời điểm đổi lương 10:00)',
    },
  })

  // 13h. Historical Payroll Scenario (Finalized 2026-07)
  const payrollHistoricalPeriod = await prisma.payrollPeriod.create({
    data: {
      id: 'pyr_uat_hist',
      organizationId: org1.id,
      period: '2026-07',
      status: 'LOCKED',
    },
  })

  await prisma.payrollRecord.create({
    data: {
      id: 'rec_uat_hist_1',
      organizationId: org1.id,
      periodId: payrollHistoricalPeriod.id,
      staffProfileId: staff1.id,
      instructorProfileId: teacherInstructor1.id,
      totalAmount: 5500000,
      currency: 'VND',
      components: {
        create: [
          {
            organizationId: org1.id,
            type: 'BASE_SALARY',
            amount: 5000000,
            description: 'Lương cố định kỳ 2026-07',
          },
          {
            organizationId: org1.id,
            type: 'ALLOWANCE',
            amount: 500000,
            description: 'Phụ cấp chuyên cần',
          },
        ],
      },
    },
  })

  // 12. Seed E2E Customer Profile
  await prisma.customerProfile.create({
    data: {
      id: 'cust_e2e_sarah',
      organizationId: org1.id,
      userId: adminUser.id,
      fullName: 'Sarah Jenkins',
      email: 'sarah.pos@example.com',
      phone: '0901234567',
      status: 'ACTIVE',
    },
  })

  // Seed Parent/Guardian Profile for Portal E2E
  const guardianProfile = await prisma.customerProfile.create({
    data: {
      id: 'cust_e2e_guardian_mom',
      organizationId: org1.id,
      userId: adminUser.id,
      fullName: 'Maria Jenkins (Parent)',
      email: 'maria.guardian@example.com',
      phone: '0909888777',
      status: 'ACTIVE',
    },
  })

  // Seed Customer Relationship (Guardian -> Sarah student1)
  await prisma.customerRelationship.create({
    data: {
      id: 'rel_e2e_guardian_sarah',
      organizationId: org1.id,
      customerId: guardianProfile.id,
      relatedCustomerId: student1.id,
      relationshipType: 'GUARDIAN',
      status: 'ACTIVE',
      isPrimaryContact: true,
      isFinancialContact: true,
    },
  })

  // The portal checkout journey spends credits owned by Sarah while booking for student1.
  await prisma.customerRelationship.create({
    data: {
      id: 'rel_e2e_sarah_student1',
      organizationId: org1.id,
      customerId: 'cust_e2e_sarah',
      relatedCustomerId: student1.id,
      relationshipType: 'GUARDIAN',
      status: 'ACTIVE',
    },
  })

  // Seed Customer Portal Access links
  await prisma.customerPortalAccess.create({
    data: {
      id: 'cpa_e2e_sarah_self',
      organizationId: org1.id,
      userId: adminUser.id,
      customerProfileId: 'cust_e2e_sarah',
      accessRole: 'SELF',
      status: 'ACTIVE',
    },
  })

  await prisma.customerPortalAccess.create({
    data: {
      id: 'cpa_e2e_guardian',
      organizationId: org1.id,
      userId: adminUser.id,
      customerProfileId: guardianProfile.id,
      accessRole: 'GUARDIAN',
      status: 'ACTIVE',
    },
  })

  // 13. Ensure RolePermission is seeded (Founder-Approved 4 Roles)
  const adminPermissions: string[] = [
    '*',
    'org.admin',
    'student.read', 'student.write', 'student.delete',
    'customer.read', 'customer.write', 'customer.manage', 'customer.delete',
    'class.read', 'class.write', 'class.delete',
    'attendance.read', 'attendance.write', 'attendance.lock',
    'appointment.read', 'appointment.write', 'appointment.manage', 'appointment.delete',
    'appointment_resource.manage',
    'pos.read', 'pos.write', 'pos.manage', 'pos.refund',
    'inventory.read', 'inventory.manage',
    'gift_card.manage',
    'membership.read', 'membership.write', 'membership.delete',
    'team.read', 'team.write', 'team.manage',
    'marketing.read', 'marketing.write', 'marketing.manage',
    'community.read', 'community.write', 'community.manage',
    'media.read', 'media.write', 'media.manage',
    'inbox.read', 'inbox.reply', 'inbox.manage', 'inbox.internal_note', 'inbox.assign',
    'analytics.read', 'analytics.export',
    'payroll.view', 'payroll.process',
    'finance.read', 'finance.write', 'finance.refund',
    'org.settings.read', 'org.settings.write', 'org.settings.update',
    'org.members.manage',
    'org.apps.read', 'org.apps.manage',
    'roles.manage',
    'audit.read', 'notification.read', 'notification.write',
    'offering.read', 'offering.manage',
    'pricing.read', 'pricing.manage',
    'lead.read', 'lead.write', 'lead.manage',
    'spot.manage',
    'location.read', 'location.manage',
    'room.read', 'room.manage',
    'spot_layout.read', 'spot_layout.manage',
  ]

  const isSettings = (perm: string) =>
    perm.startsWith('org.settings') ||
    perm.startsWith('org.apps') ||
    perm.startsWith('org.members') ||
    perm.startsWith('settings.') ||
    perm === 'roles.manage' ||
    perm === 'team.manage' ||
    perm === 'appointment_resource.manage' ||
    perm === '*' ||
    perm === 'org.admin'

  const operatorPermissions = adminPermissions.filter((p) => !isSettings(p))

  const frontDeskPermissions = [
    'customer.read', 'customer.write', 'customer.manage',
    'student.read', 'student.write',
    'class.read', 'class.write',
    'attendance.read', 'attendance.write',
    'appointment.read', 'appointment.write',
    'pos.read', 'pos.write',
    'inventory.read',
    'membership.read', 'membership.write',
    'inbox.read', 'inbox.reply', 'inbox.assign',
    'lead.read', 'lead.write',
    'offering.read',
    'pricing.read',
    'location.read',
    'room.read',
    'spot_layout.read',
    'notification.read',
  ]

  const instructorPermissions = [
    'class.read',
    'appointment.read', 'appointment.write',
    'attendance.read', 'attendance.write',
    'customer.read',
    'student.read',
    'offering.read',
    'location.read',
    'room.read',
    'notification.read',
  ]

  const permissions: Array<{ role: import('@prisma/client').Role; permissionKey: string }> = [
    ...adminPermissions.map((k) => ({ role: 'ADMIN' as const, permissionKey: k })),
    ...operatorPermissions.map((k) => ({ role: 'OPERATOR' as const, permissionKey: k })),
    ...frontDeskPermissions.map((k) => ({ role: 'FRONT_DESK' as const, permissionKey: k })),
    ...instructorPermissions.map((k) => ({ role: 'INSTRUCTOR' as const, permissionKey: k })),
  ]
  await prisma.rolePermission.createMany({ data: permissions, skipDuplicates: true })

  // 17. Seed Default Sales Pipeline & Stages for Org1
  await prisma.leadPipeline.create({
    data: {
      id: 'pipe_e2e_default',
      organizationId: org1.id,
      name: 'Standard Sales Pipeline',
      status: 'ACTIVE',
      isDefault: true,
      stages: {
        create: [
          { id: 'stg_e2e_new', name: 'New Lead', position: 1, terminalType: 'NONE' },
          { id: 'stg_e2e_contacted', name: 'Contacted', position: 2, terminalType: 'NONE' },
          { id: 'stg_e2e_trial', name: 'Trial Booked', position: 3, terminalType: 'NONE' },
          { id: 'stg_e2e_won', name: 'Won / Converted', position: 4, terminalType: 'WON' },
          { id: 'stg_e2e_lost', name: 'Lost', position: 5, terminalType: 'LOST' },
        ],
      },
    },
  })

  // Seed demo Lead in Org1
  await prisma.lead.create({
    data: {
      id: 'lead_e2e_john',
      organizationId: org1.id,
      source: 'WEBSITE',
      sourceKey: 'google_cpc_e2e',
      displayName: 'John Doe E2E',
      email: 'john.doe@e2e.local',
      phone: '0901111222',
      lifecycleStatus: 'OPEN',
      pipelineStageId: 'stg_e2e_new',
      activities: {
        create: [
          {
            type: 'NOTE',
            actorId: adminUser.id,
            payload: { content: 'Initial web lead inquiry for yoga classes' },
            idempotencyKey: 'act_seed_init_1',
          },
        ],
      },
    },
  })

  await prisma.marketingConsentRecord.create({
    data: {
      id: 'mcr_e2e_john_email',
      organizationId: org1.id,
      subjectType: 'LEAD',
      subjectId: 'lead_e2e_john',
      channel: 'EMAIL',
      status: 'GRANTED',
      source: 'WEB_FORM',
      policyVersion: '1.0',
      evidence: { ipAddress: '127.0.0.1', userAgent: 'Playwright-Seed' },
      idempotencyKey: 'mcr_seed_init_1',
    },
  })

  // 18. Seed Phase 3.7 Marketing Template & Segment for Org1
  await prisma.marketingTemplate.upsert({
    where: { id: 'tmpl_e2e_welcome' },
    update: {
      name: 'Welcome & Trial Invitation',
      subject: 'Welcome to STUVIN Studio — Start Your Trial Class!',
      content: '<p>Hello {{name}},</p><p>We are delighted to welcome you to our studio. Book your trial class today!</p>',
      format: 'HTML',
      status: 'ACTIVE',
    },
    create: {
      id: 'tmpl_e2e_welcome',
      organizationId: org1.id,
      name: 'Welcome & Trial Invitation',
      subject: 'Welcome to STUVIN Studio — Start Your Trial Class!',
      content: '<p>Hello {{name}},</p><p>We are delighted to welcome you to our studio. Book your trial class today!</p>',
      format: 'HTML',
      status: 'ACTIVE',
    },
  })

  await prisma.marketingSegment.upsert({
    where: { id: 'seg_e2e_open_leads' },
    update: {
      name: 'All Open Web Leads',
      subjectType: 'LEAD',
      filterDefinition: {
        lifecycleStatus: ['OPEN'],
        source: ['WEBSITE'],
      },
      status: 'ACTIVE',
    },
    create: {
      id: 'seg_e2e_open_leads',
      organizationId: org1.id,
      name: 'All Open Web Leads',
      subjectType: 'LEAD',
      filterDefinition: {
        lifecycleStatus: ['OPEN'],
        source: ['WEBSITE'],
      },
      status: 'ACTIVE',
    },
  })

  console.log('✅ Deterministic E2E database seed completed successfully!')
  return { adminUser, restrictedUser, org1, org2, class1, enrollment1, enrollment2, session1, invoice1, payrollPeriod1, notification1 }
}

seedE2E()
  .catch((e) => {
    console.error('❌ E2E Seed failed:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
