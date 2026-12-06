/**
 * packages/db/prisma/seed-multi-studio-customer.ts
 *
 * Provisions complete test dataset for:
 * 1. Studio 1: Pilot Studio Vietnam (slug: pilot-studio)
 * 2. Studio 2: Saigon Yoga Flow Center (slug: saigon-yoga-flow)
 * 3. Customer Account: customer@stuvin.com / Password123!
 *    - Active member in Pilot Studio (active pass + booked Pilates class)
 *    - Active member in Saigon Yoga Flow (active pass + booked Yoga class)
 * 4. Multi-Role Account (Host + Customer): duong@stuvin.com / Password123!
 *    - Owner & Instructor in Pilot Studio
 *    - Customer in Saigon Yoga Flow
 */

import { PrismaClient } from '../src/index.js'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

export async function seedMultiStudioCustomer() {
  console.log('🌱 [Seed] Provisioning Multi-Studio Customer Acceptance Dataset...')

  const passwordHash = await bcrypt.hash('Password123!', 10)

  // =========================================================================
  // 1. Ensure Studio 1: Pilot Studio Vietnam (org_pilot_studio_01)
  // =========================================================================
  const pilotOrg = await prisma.organization.upsert({
    where: { slug: 'pilot-studio' },
    update: {
      name: 'Pilot Studio Vietnam',
      planTier: 'SCALE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
    },
    create: {
      id: 'org_pilot_studio_01',
      name: 'Pilot Studio Vietnam',
      slug: 'pilot-studio',
      planTier: 'SCALE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
    },
  })

  // Ensure Pilot Studio Workspace
  const pilotWsId = `ws_${pilotOrg.id}`
  await prisma.workspace.upsert({
    where: { id: pilotWsId },
    update: {
      name: pilotOrg.name,
      slug: pilotOrg.slug,
      organizationId: pilotOrg.id,
      type: 'STUDIO',
    },
    create: {
      id: pilotWsId,
      type: 'STUDIO',
      name: pilotOrg.name,
      slug: pilotOrg.slug,
      organizationId: pilotOrg.id,
    },
  })

  // Find or create Pilot Studio Location & Room
  const pilotLoc = await prisma.location.upsert({
    where: { id: `loc_${pilotOrg.id}_01` },
    update: { name: 'Chi nhánh Quận 1 (Trụ sở chính)' },
    create: {
      id: `loc_${pilotOrg.id}_01`,
      organizationId: pilotOrg.id,
      name: 'Chi nhánh Quận 1 (Trụ sở chính)',
      address: 'Số 123 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh',
    },
  })

  const pilotRoom = await prisma.room.upsert({
    where: { id: `room_${pilotOrg.id}_reformer` },
    update: { name: 'Phòng Reformer Classic 01', capacity: 12 },
    create: {
      id: `room_${pilotOrg.id}_reformer`,
      organizationId: pilotOrg.id,
      locationId: pilotLoc.id,
      name: 'Phòng Reformer Classic 01',
      capacity: 12,
    },
  })

  // Pilot Studio Offering
  const pilotOffering = await prisma.offering.upsert({
    where: {
      organizationId_name: {
        organizationId: pilotOrg.id,
        name: 'Thẻ Hội Viên Pilates 1 Tháng Unlimited',
      },
    },
    update: { status: 'ACTIVE', type: 'MEMBERSHIP' },
    create: {
      id: `off_${pilotOrg.id}_unlimited`,
      organizationId: pilotOrg.id,
      name: 'Thẻ Hội Viên Pilates 1 Tháng Unlimited',
      description: 'Tập không giới hạn tất cả các ca Reformer Pilates trong 30 ngày.',
      type: 'MEMBERSHIP',
      status: 'ACTIVE',
    },
  })

  await prisma.offeringPrice.upsert({
    where: { id: `price_${pilotOffering.id}_default` },
    update: { amount: 3500000, status: 'ACTIVE' },
    create: {
      id: `price_${pilotOffering.id}_default`,
      organizationId: pilotOrg.id,
      offeringId: pilotOffering.id,
      amount: 3500000,
      currency: 'VND',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      status: 'ACTIVE',
    },
  })

  // Pilot Studio Staff & Instructor
  const pilotStaff = await prisma.staffProfile.upsert({
    where: { id: `staff_${pilotOrg.id}_sarah` },
    update: { fullName: 'HLV Sarah Đỗ (Pilates Master)' },
    create: {
      id: `staff_${pilotOrg.id}_sarah`,
      organizationId: pilotOrg.id,
      fullName: 'HLV Sarah Đỗ (Pilates Master)',
      email: 'sarah.do@pilotstudio.vn',
      phone: '0988123456',
      status: 'ACTIVE',
    },
  })
  const pilotInstructor = await prisma.instructorProfile.upsert({
    where: { id: `ins_${pilotOrg.id}_sarah` },
    update: { fullName: 'HLV Sarah Đỗ (Pilates Master)' },
    create: {
      id: `ins_${pilotOrg.id}_sarah`,
      organizationId: pilotOrg.id,
      staffProfileId: pilotStaff.id,
      fullName: 'HLV Sarah Đỗ (Pilates Master)',
      bio: 'Chuyên gia Pilates Reformer & Phục hồi cột sống với 8 năm kinh nghiệm quốc tế.',
      status: 'ACTIVE',
    },
  })

  // Pilot Studio Class Schedule
  const startPilotClass = new Date()
  startPilotClass.setDate(startPilotClass.getDate() + 1)
  startPilotClass.setHours(9, 0, 0, 0)
  const endPilotClass = new Date(startPilotClass)
  endPilotClass.setHours(10, 0, 0, 0)

  const pilotClass = await prisma.classSchedule.upsert({
    where: { id: `cls_${pilotOrg.id}_reformer_classic` },
    update: {
      startAt: startPilotClass,
      endAt: endPilotClass,
      instructorProfileId: pilotInstructor.id,
      status: 'SCHEDULED',
    },
    create: {
      id: `cls_${pilotOrg.id}_reformer_classic`,
      organizationId: pilotOrg.id,
      name: 'Group Reformer Pilates Classic',
      description: 'Lớp Pilates Reformer chuẩn quốc tế giúp thon gọn vóc dáng và kéo giãn cột sống.',
      instructorProfileId: pilotInstructor.id,
      maxCapacity: 12,
      locationId: pilotLoc.id,
      roomId: pilotRoom.id,
      startAt: startPilotClass,
      endAt: endPilotClass,
      status: 'SCHEDULED',
      enrollmentFeeAmount: 350000,
      enrollmentFeeCurrency: 'VND',
    },
  })


  // =========================================================================
  // 2. Ensure Studio 2: Saigon Yoga Flow Center (org_saigon_yoga)
  // =========================================================================
  const yogaOrg = await prisma.organization.upsert({
    where: { id: 'org_saigon_yoga' },
    update: {
      name: 'Saigon Yoga Flow Center',
      planTier: 'PRO',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      settings: {
        brand: {
          primaryColor: '#0D9488',
          logoUrl: 'https://cdn.stuvin.com/assets/yoga-logo.png',
        },
        payments: {
          bankName: 'Vietcombank',
          accountNumber: '9988776655',
          accountName: 'SAIGON YOGA FLOW',
          vietQrEnabled: true,
        },
        studioLaunched: true,
      },
    },
    create: {
      id: 'org_saigon_yoga',
      name: 'Saigon Yoga Flow Center',
      slug: 'saigon-yoga-flow',
      planTier: 'PRO',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      settings: {
        brand: {
          primaryColor: '#0D9488',
          logoUrl: 'https://cdn.stuvin.com/assets/yoga-logo.png',
        },
        payments: {
          bankName: 'Vietcombank',
          accountNumber: '9988776655',
          accountName: 'SAIGON YOGA FLOW',
          vietQrEnabled: true,
        },
        studioLaunched: true,
      },
    },
  })

  // Yoga Workspace
  const yogaWsId = `ws_${yogaOrg.id}`
  await prisma.workspace.upsert({
    where: { id: yogaWsId },
    update: {
      name: yogaOrg.name,
      slug: yogaOrg.slug,
      organizationId: yogaOrg.id,
      type: 'STUDIO',
    },
    create: {
      id: yogaWsId,
      type: 'STUDIO',
      name: yogaOrg.name,
      slug: yogaOrg.slug,
      organizationId: yogaOrg.id,
    },
  })

  // Yoga Location & Room
  const yogaLoc = await prisma.location.upsert({
    where: { id: `loc_${yogaOrg.id}_01` },
    update: { name: 'Chi nhánh Thảo Điền (Quận 2)' },
    create: {
      id: `loc_${yogaOrg.id}_01`,
      organizationId: yogaOrg.id,
      name: 'Chi nhánh Thảo Điền (Quận 2)',
      address: '45 Đường Thảo Điền, Thảo Điền, TP. Thủ Đức, TP. Hồ Chí Minh',
    },
  })

  const yogaRoom = await prisma.room.upsert({
    where: { id: `room_${yogaOrg.id}_shala` },
    update: { name: 'Shala Yoga Sen Vàng', capacity: 20 },
    create: {
      id: `room_${yogaOrg.id}_shala`,
      organizationId: yogaOrg.id,
      locationId: yogaLoc.id,
      name: 'Shala Yoga Sen Vàng',
      capacity: 20,
    },
  })

  // Yoga Staff & Instructor
  const yogaStaff = await prisma.staffProfile.upsert({
    where: { id: `staff_${yogaOrg.id}_ha` },
    update: { fullName: 'HLV Hà Phạm (Yin & Hatha Yoga)' },
    create: {
      id: `staff_${yogaOrg.id}_ha`,
      organizationId: yogaOrg.id,
      fullName: 'HLV Hà Phạm (Yin & Hatha Yoga)',
      email: 'ha.pham@saigonyogaflow.vn',
      phone: '0912345678',
      status: 'ACTIVE',
    },
  })
  const yogaInstructor = await prisma.instructorProfile.upsert({
    where: { id: `ins_${yogaOrg.id}_ha` },
    update: { fullName: 'HLV Hà Phạm (Yin & Hatha Yoga)' },
    create: {
      id: `ins_${yogaOrg.id}_ha`,
      organizationId: yogaOrg.id,
      staffProfileId: yogaStaff.id,
      fullName: 'HLV Hà Phạm (Yin & Hatha Yoga)',
      bio: 'HLV Yoga 500 giờ RYT chuyên sâu về Yin Yoga và phục hồi năng lượng với Chuông Xoay Himalaya.',
      status: 'ACTIVE',
    },
  })

  // Yoga Offering
  const yogaOffering = await prisma.offering.upsert({
    where: {
      organizationId_name: {
        organizationId: yogaOrg.id,
        name: 'Gói 10 Buổi Vinyasa & Yin Yoga',
      },
    },
    update: { status: 'ACTIVE', type: 'CREDIT_PACK' },
    create: {
      id: `off_${yogaOrg.id}_10pack`,
      organizationId: yogaOrg.id,
      name: 'Gói 10 Buổi Vinyasa & Yin Yoga',
      description: 'Thẻ tập 10 buổi tự do tại Saigon Yoga Flow có giá trị sử dụng trong 60 ngày.',
      type: 'CREDIT_PACK',
      status: 'ACTIVE',
    },
  })

  await prisma.offeringPrice.upsert({
    where: { id: `price_${yogaOffering.id}_default` },
    update: { amount: 1800000, status: 'ACTIVE' },
    create: {
      id: `price_${yogaOffering.id}_default`,
      organizationId: yogaOrg.id,
      offeringId: yogaOffering.id,
      amount: 1800000,
      currency: 'VND',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      status: 'ACTIVE',
    },
  })

  // Yoga Class Schedule
  const startYogaClass = new Date()
  startYogaClass.setDate(startYogaClass.getDate() + 1)
  startYogaClass.setHours(18, 30, 0, 0)
  const endYogaClass = new Date(startYogaClass)
  endYogaClass.setHours(19, 45, 0, 0)

  const yogaClass = await prisma.classSchedule.upsert({
    where: { id: `cls_${yogaOrg.id}_yin` },
    update: {
      startAt: startYogaClass,
      endAt: endYogaClass,
      instructorProfileId: yogaInstructor.id,
      status: 'SCHEDULED',
    },
    create: {
      id: `cls_${yogaOrg.id}_yin`,
      organizationId: yogaOrg.id,
      name: 'Yin Yoga & Chuông Xoay Trị Liệu',
      description: 'Kéo giãn sâu các mô liên kết, giải phóng căng thẳng và tái tạo năng lượng thể chất.',
      instructorProfileId: yogaInstructor.id,
      roomId: yogaRoom.id,
      locationId: yogaLoc.id,
      startAt: startYogaClass,
      endAt: endYogaClass,
      maxCapacity: 20,
      status: 'SCHEDULED',
      enrollmentFeeAmount: 250000,
      enrollmentFeeCurrency: 'VND',
    },
  })

  // Yoga Community Post
  const yogaPost = await prisma.communityPost.upsert({
    where: { id: `post_${yogaOrg.id}_welcome` },
    update: { status: 'PUBLISHED' },
    create: {
      id: `post_${yogaOrg.id}_welcome`,
      organizationId: yogaOrg.id,
      authorStaffProfileId: 'staff_yoga_system',
      status: 'PUBLISHED',
      publishedAt: new Date(),
    },
  })

  await prisma.communityPostRevision.upsert({
    where: {
      postId_revisionNumber: {
        postId: yogaPost.id,
        revisionNumber: 1,
      },
    },
    update: {
      title: 'Chào mừng các Yogi đến với Shala Saigon Yoga Flow Thảo Điền 🌿',
      body: 'Không gian tập luyện xanh mát giữa lòng Thảo Điền đã sẵn sàng đón chào bạn. Hãy đặt chỗ lớp học trước 2 tiếng để shala chuẩn bị thảm và dụng cụ chu đáo nhất nhé!',
    },
    create: {
      organizationId: yogaOrg.id,
      postId: yogaPost.id,
      revisionNumber: 1,
      title: 'Chào mừng các Yogi đến với Shala Saigon Yoga Flow Thảo Điền 🌿',
      body: 'Không gian tập luyện xanh mát giữa lòng Thảo Điền đã sẵn sàng đón chào bạn. Hãy đặt chỗ lớp học trước 2 tiếng để shala chuẩn bị thảm và dụng cụ chu đáo nhất nhé!',
      checksum: 'chk_yoga_welcome',
      createdByStaffProfileId: 'staff_yoga_system',
    },
  })


  // =========================================================================
  // 3. User: customer@stuvin.com (Pure Customer Enrolled in 2 Studios)
  // =========================================================================
  const customerEmail = 'customer@stuvin.com'
  const customerUser = await prisma.user.upsert({
    where: { email: customerEmail },
    update: {
      name: 'Mai Phương (Customer 2 Studios)',
      emailVerified: true,
    },
    create: {
      id: 'usr_multi_customer_01',
      email: customerEmail,
      name: 'Mai Phương (Customer 2 Studios)',
      emailVerified: true,
    },
  })

  await prisma.account.upsert({
    where: { id: `account_${customerUser.id}` },
    update: { password: passwordHash },
    create: {
      id: `account_${customerUser.id}`,
      userId: customerUser.id,
      accountId: customerUser.id,
      providerId: 'credential',
      password: passwordHash,
    },
  })

  // --- STUDIO 1: Pilot Studio Linkage ---
  await prisma.userWorkspace.upsert({
    where: {
      userId_workspaceId_role: {
        userId: customerUser.id,
        workspaceId: pilotWsId,
        role: 'CUSTOMER',
      },
    },
    update: { status: 'ACTIVE' },
    create: {
      userId: customerUser.id,
      workspaceId: pilotWsId,
      role: 'CUSTOMER',
      status: 'ACTIVE',
    },
  })

  const pilotCustomerProfile = await prisma.customerProfile.upsert({
    where: { id: `cust_${pilotOrg.id}_maiphuong` },
    update: {
      userId: customerUser.id,
      fullName: 'Mai Phương',
      email: customerEmail,
      status: 'ACTIVE',
    },
    create: {
      id: `cust_${pilotOrg.id}_maiphuong`,
      organizationId: pilotOrg.id,
      userId: customerUser.id,
      fullName: 'Mai Phương',
      email: customerEmail,
      phone: '0909112233',
      status: 'ACTIVE',
    },
  })

  // Pilot Studio Active Membership Entitlement
  const pilotValidFrom = new Date(Date.now() - 5 * 24 * 3600 * 1000)
  const pilotValidUntil = new Date(Date.now() + 25 * 24 * 3600 * 1000)
  const pilotEntitlement = await prisma.entitlement.upsert({
    where: { id: `ent_${pilotOrg.id}_maiphuong` },
    update: {
      status: 'ACTIVE',
      validFrom: pilotValidFrom,
      validUntil: pilotValidUntil,
      remainingCredits: 8,
    },
    create: {
      id: `ent_${pilotOrg.id}_maiphuong`,
      organizationId: pilotOrg.id,
      customerId: pilotCustomerProfile.id,
      offeringId: pilotOffering.id,
      status: 'ACTIVE',
      validFrom: pilotValidFrom,
      validUntil: pilotValidUntil,
      remainingCredits: 8,
      initialCredits: 10,
    },
  })

  // Pilot Studio Class Enrollment
  await prisma.enrollment.upsert({
    where: { id: `enr_${pilotOrg.id}_maiphuong` },
    update: { status: 'ACTIVE' },
    create: {
      id: `enr_${pilotOrg.id}_maiphuong`,
      organizationId: pilotOrg.id,
      customerProfileId: pilotCustomerProfile.id,
      classScheduleId: pilotClass.id,
      entitlementId: pilotEntitlement.id,
      status: 'ACTIVE',
    },
  })

  // --- STUDIO 2: Saigon Yoga Flow Linkage ---
  await prisma.userWorkspace.upsert({
    where: {
      userId_workspaceId_role: {
        userId: customerUser.id,
        workspaceId: yogaWsId,
        role: 'CUSTOMER',
      },
    },
    update: { status: 'ACTIVE' },
    create: {
      userId: customerUser.id,
      workspaceId: yogaWsId,
      role: 'CUSTOMER',
      status: 'ACTIVE',
    },
  })

  const yogaCustomerProfile = await prisma.customerProfile.upsert({
    where: { id: `cust_${yogaOrg.id}_maiphuong` },
    update: {
      userId: customerUser.id,
      fullName: 'Mai Phương',
      email: customerEmail,
      status: 'ACTIVE',
    },
    create: {
      id: `cust_${yogaOrg.id}_maiphuong`,
      organizationId: yogaOrg.id,
      userId: customerUser.id,
      fullName: 'Mai Phương',
      email: customerEmail,
      phone: '0909112233',
      status: 'ACTIVE',
    },
  })

  // Yoga Active Entitlement
  const yogaValidFrom = new Date(Date.now() - 3 * 24 * 3600 * 1000)
  const yogaValidUntil = new Date(Date.now() + 57 * 24 * 3600 * 1000)
  const yogaEntitlement = await prisma.entitlement.upsert({
    where: { id: `ent_${yogaOrg.id}_maiphuong` },
    update: {
      status: 'ACTIVE',
      validFrom: yogaValidFrom,
      validUntil: yogaValidUntil,
      remainingCredits: 7,
    },
    create: {
      id: `ent_${yogaOrg.id}_maiphuong`,
      organizationId: yogaOrg.id,
      customerId: yogaCustomerProfile.id,
      offeringId: yogaOffering.id,
      status: 'ACTIVE',
      validFrom: yogaValidFrom,
      validUntil: yogaValidUntil,
      remainingCredits: 7,
      initialCredits: 10,
    },
  })

  // Yoga Class Enrollment
  await prisma.enrollment.upsert({
    where: { id: `enr_${yogaOrg.id}_maiphuong` },
    update: { status: 'ACTIVE' },
    create: {
      id: `enr_${yogaOrg.id}_maiphuong`,
      organizationId: yogaOrg.id,
      customerProfileId: yogaCustomerProfile.id,
      classScheduleId: yogaClass.id,
      entitlementId: yogaEntitlement.id,
      status: 'ACTIVE',
    },
  })

  // =========================================================================
  // 4. Multi-Role User (Host + Customer): duong@stuvin.com
  // =========================================================================
  const multiEmail = 'duong@stuvin.com'
  const multiUser = await prisma.user.upsert({
    where: { email: multiEmail },
    update: {
      name: 'Dương Trịnh (Studio Director & Yogi)',
      emailVerified: true,
    },
    create: {
      id: 'usr_multi_host_customer',
      email: multiEmail,
      name: 'Dương Trịnh (Studio Director & Yogi)',
      emailVerified: true,
    },
  })

  await prisma.account.upsert({
    where: { id: `account_${multiUser.id}` },
    update: { password: passwordHash },
    create: {
      id: `account_${multiUser.id}`,
      userId: multiUser.id,
      accountId: multiUser.id,
      providerId: 'credential',
      password: passwordHash,
    },
  })

  // Host Roles in Pilot Studio
  await prisma.userWorkspace.upsert({
    where: {
      userId_workspaceId_role: {
        userId: multiUser.id,
        workspaceId: pilotWsId,
        role: 'OWNER',
      },
    },
    update: { status: 'ACTIVE' },
    create: {
      userId: multiUser.id,
      workspaceId: pilotWsId,
      role: 'OWNER',
      status: 'ACTIVE',
    },
  })

  await prisma.userWorkspace.upsert({
    where: {
      userId_workspaceId_role: {
        userId: multiUser.id,
        workspaceId: pilotWsId,
        role: 'INSTRUCTOR',
      },
    },
    update: { status: 'ACTIVE' },
    create: {
      userId: multiUser.id,
      workspaceId: pilotWsId,
      role: 'INSTRUCTOR',
      status: 'ACTIVE',
    },
  })

  // Customer Role in Saigon Yoga Flow
  await prisma.userWorkspace.upsert({
    where: {
      userId_workspaceId_role: {
        userId: multiUser.id,
        workspaceId: yogaWsId,
        role: 'CUSTOMER',
      },
    },
    update: { status: 'ACTIVE' },
    create: {
      userId: multiUser.id,
      workspaceId: yogaWsId,
      role: 'CUSTOMER',
      status: 'ACTIVE',
    },
  })

  console.log('✅ Multi-Studio Customer & Multi-Role Dataset successfully seeded!')
  console.log('------------------------------------------------------------')
  console.log('🎯 TÀI KHOẢN CUSTOMER THAM GIA 2 STUDIOS ĐỂ TEST:')
  console.log(`- Email: ${customerEmail}`)
  console.log(`- Password: Password123!`)
  console.log(`- Studios:`)
  console.log(`  1. Pilot Studio Vietnam (http://pilot-studio.localhost:4000)`)
  console.log(`  2. Saigon Yoga Flow Center (http://saigon-yoga-flow.localhost:4000)`)
  console.log('------------------------------------------------------------')
  console.log('🎯 TÀI KHOẢN MULTI-ROLE (HOST + INSTRUCTOR + CUSTOMER - GIỐNG STUVIN):')
  console.log(`- Email: ${multiEmail}`)
  console.log(`- Password: Password123!`)
  console.log(`- Workspaces:`)
  console.log(`  1. Pilot Studio (Role: OWNER / Host Dashboard)`)
  console.log(`  2. Pilot Studio (Role: INSTRUCTOR / Teacher Dashboard)`)
  console.log(`  3. Saigon Yoga Flow (Role: CUSTOMER / Customer Dashboard)`)
  console.log('------------------------------------------------------------')
}

// Auto execute if called directly
if (process.argv[1]?.includes('seed-multi-studio-customer')) {
  seedMultiStudioCustomer()
    .catch((err) => {
      console.error('❌ Error executing seed:', err)
      process.exit(1)
    })
    .finally(() => prisma.$disconnect())
}
