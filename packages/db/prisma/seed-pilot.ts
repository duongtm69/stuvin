/**
 * seed-pilot.ts — Provisions pilot-studio tenant with complete operational data
 */
import { PrismaClient } from '../src/index.js'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  console.log('🌱 Seeding pilot-studio tenant...')

  const passwordHash = await bcrypt.hash('Password123!', 10)

  // 1. Create / Upsert Founder / Studio Owner User
  const ownerEmail = 'founder@stuvin.com'
  const owner = await prisma.user.upsert({
    where: { email: ownerEmail },
    update: {
      name: 'Founder & Studio Director',
      emailVerified: true,
    },
    create: {
      email: ownerEmail,
      name: 'Founder & Studio Director',
      emailVerified: true,
      isSuperAdmin: true,
    },
  })

  await prisma.account.upsert({
    where: { id: `account_${owner.id}` },
    update: { password: passwordHash },
    create: {
      id: `account_${owner.id}`,
      userId: owner.id,
      accountId: owner.id,
      providerId: 'credential',
      password: passwordHash,
    },
  })

  // Also seed a second owner alias
  const studioOwnerEmail = 'owner@pilotstudio.vn'
  const studioOwner = await prisma.user.upsert({
    where: { email: studioOwnerEmail },
    update: { name: 'Pilot Studio Owner', emailVerified: true },
    create: {
      email: studioOwnerEmail,
      name: 'Pilot Studio Owner',
      emailVerified: true,
    },
  })

  await prisma.account.upsert({
    where: { id: `account_${studioOwner.id}` },
    update: { password: passwordHash },
    create: {
      id: `account_${studioOwner.id}`,
      userId: studioOwner.id,
      accountId: studioOwner.id,
      providerId: 'credential',
      password: passwordHash,
    },
  })

  // 2. Create / Upsert pilot-studio Organization
  const org = await prisma.organization.upsert({
    where: { slug: 'pilot-studio' },
    update: {
      name: 'STUVIN Pilot Studio (Quận 1)',
      planTier: 'SCALE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      settings: {
        brand: {
          primaryColor: '#4F46E5',
          logoUrl: 'https://cdn.stuvin.com/assets/stuvin-logo.png',
        },
        payments: {
          bankName: 'MB Bank',
          accountNumber: '888899992026',
          accountName: 'STUVIN PILOT STUDIO',
          vietQrEnabled: true,
        },
        integrations: {
          sepay: true,
          resend: true,
          zaloZns: true,
        },
        webchat: {
          color: '#4F46E5',
          greeting: 'Xin chào! Studio có thể giúp bạn chọn lớp học hoặc tư vấn gói tập nào hôm nay?',
        },
        studioLaunched: true,
      },
    },
    create: {
      id: 'org_pilot_studio',
      name: 'STUVIN Pilot Studio (Quận 1)',
      slug: 'pilot-studio',
      planTier: 'SCALE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi-VN',
      dateFormat: 'DD/MM/YYYY',
      timeFormat: '24h',
      settings: {
        brand: {
          primaryColor: '#4F46E5',
          logoUrl: 'https://cdn.stuvin.com/assets/stuvin-logo.png',
        },
        payments: {
          bankName: 'MB Bank',
          accountNumber: '888899992026',
          accountName: 'STUVIN PILOT STUDIO',
          vietQrEnabled: true,
        },
        integrations: {
          sepay: true,
          resend: true,
          zaloZns: true,
        },
        webchat: {
          color: '#4F46E5',
          greeting: 'Xin chào! Studio có thể giúp bạn chọn lớp học hoặc tư vấn gói tập nào hôm nay?',
        },
        studioLaunched: true,
      },
    },
  })

  // 3. Create Memberships (Owner)
  await prisma.membership.upsert({
    where: {
      userId_organizationId: {
        userId: owner.id,
        organizationId: org.id,
      },
    },
    update: { role: 'OWNER' },
    create: {
      userId: owner.id,
      organizationId: org.id,
      role: 'OWNER',
    },
  })

  await prisma.membership.upsert({
    where: {
      userId_organizationId: {
        userId: studioOwner.id,
        organizationId: org.id,
      },
    },
    update: { role: 'OWNER' },
    create: {
      userId: studioOwner.id,
      organizationId: org.id,
      role: 'OWNER',
    },
  })

  // 4. Create Platform Subscription
  const now = new Date()
  const periodEnd = new Date(now)
  periodEnd.setFullYear(periodEnd.getFullYear() + 1)

  await prisma.platformSubscription.upsert({
    where: { organizationId: org.id },
    update: {
      planTier: 'SCALE',
      status: 'ACTIVE',
    },
    create: {
      organizationId: org.id,
      planTier: 'SCALE',
      status: 'ACTIVE',
      billingCycle: 'YEARLY',
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
    },
  })

  // 5. Create Location & Room
  const location = await prisma.location.upsert({
    where: { id: `loc_${org.id}_01` },
    update: { name: 'Chi nhánh Quận 1 (Trụ sở chính)' },
    create: {
      id: `loc_${org.id}_01`,
      organizationId: org.id,
      name: 'Chi nhánh Quận 1 (Trụ sở chính)',
      address: 'Số 123 Nguyễn Thị Minh Khai, Phường Bến Thành, Quận 1',
    },
  })

  const room1 = await prisma.room.upsert({
    where: { id: `room_${org.id}_reformer` },
    update: { name: 'Phòng Group Reformer 01' },
    create: {
      id: `room_${org.id}_reformer`,
      organizationId: org.id,
      locationId: location.id,
      name: 'Phòng Group Reformer 01',
      capacity: 12,
    },
  })

  // 6. Create Staff & Instructors
  const staff1 = await prisma.staffProfile.upsert({
    where: { id: `staff_${org.id}_sarah` },
    update: { fullName: 'HLV Sarah Đỗ' },
    create: {
      id: `staff_${org.id}_sarah`,
      organizationId: org.id,
      fullName: 'HLV Sarah Đỗ',
      email: 'sarah.do@pilotstudio.vn',
      phone: '0988123456',
      status: 'ACTIVE',
    },
  })
  const instructor1 = await prisma.instructorProfile.upsert({
    where: { id: `ins_${org.id}_sarah` },
    update: { fullName: 'HLV Sarah Đỗ' },
    create: {
      id: `ins_${org.id}_sarah`,
      organizationId: org.id,
      staffProfileId: staff1.id,
      fullName: 'HLV Sarah Đỗ',
      bio: 'Chuyên gia Pilates Reformer & Phục hồi cột sống với 8 năm kinh nghiệm quốc tế.',
      status: 'ACTIVE',
    },
  })

  const staff2 = await prisma.staffProfile.upsert({
    where: { id: `staff_${org.id}_alex` },
    update: { fullName: 'HLV Alex Trần' },
    create: {
      id: `staff_${org.id}_alex`,
      organizationId: org.id,
      fullName: 'HLV Alex Trần',
      email: 'alex.tran@pilotstudio.vn',
      phone: '0977234567',
      status: 'ACTIVE',
    },
  })
  const instructor2 = await prisma.instructorProfile.upsert({
    where: { id: `ins_${org.id}_alex` },
    update: { fullName: 'HLV Alex Trần' },
    create: {
      id: `ins_${org.id}_alex`,
      organizationId: org.id,
      staffProfileId: staff2.id,
      fullName: 'HLV Alex Trần',
      bio: 'Master Trainer Thể hình & Huấn luyện viên chức năng Functional Fitness.',
      status: 'ACTIVE',
    },
  })

  // 7. Create Class Schedules
  const startClass1 = new Date()
  startClass1.setHours(18, 0, 0, 0)
  const endClass1 = new Date(startClass1)
  endClass1.setHours(19, 0, 0, 0)

  await prisma.classSchedule.upsert({
    where: { id: `cls_${org.id}_reformer` },
    update: { name: 'Group Reformer Pilates Classic', instructorProfileId: instructor1.id },
    create: {
      id: `cls_${org.id}_reformer`,
      organizationId: org.id,
      name: 'Group Reformer Pilates Classic',
      description: 'Lớp tập Pilates với máy Reformer giúp kéo giãn cột sống và săn chắc cơ cốt lõi.',
      instructorProfileId: instructor1.id,
      maxCapacity: 12,
      locationId: location.id,
      roomId: room1.id,
      startAt: startClass1,
      endAt: endClass1,
      status: 'SCHEDULED',
      enrollmentFeeAmount: 350000,
      enrollmentFeeCurrency: 'VND',
    },
  })

  const startClass2 = new Date()
  startClass2.setHours(19, 30, 0, 0)
  const endClass2 = new Date(startClass2)
  endClass2.setHours(20, 30, 0, 0)

  await prisma.classSchedule.upsert({
    where: { id: `cls_${org.id}_functional` },
    update: { name: 'Functional Core & HIIT Conditioning', instructorProfileId: instructor2.id },
    create: {
      id: `cls_${org.id}_functional`,
      organizationId: org.id,
      name: 'Functional Core & HIIT Conditioning',
      description: 'Lớp rèn luyện sức bền tim mạch và sức mạnh cơ bắp toàn thân.',
      instructorProfileId: instructor2.id,
      maxCapacity: 16,
      locationId: location.id,
      roomId: room1.id,
      startAt: startClass2,
      endAt: endClass2,
      status: 'SCHEDULED',
      enrollmentFeeAmount: 280000,
      enrollmentFeeCurrency: 'VND',
    },
  })

  // 8. Create Offerings (Packs & Passes)
  const off1 = await prisma.offering.upsert({
    where: {
      organizationId_name: {
        organizationId: org.id,
        name: 'Gói 10 Buổi Group Reformer Pilates',
      },
    },
    update: { description: 'Thẻ tập 10 buổi áp dụng cho tất cả các ca Pilates Reformer trong 90 ngày.' },
    create: {
      id: `off_${org.id}_10pack`,
      organizationId: org.id,
      name: 'Gói 10 Buổi Group Reformer Pilates',
      description: 'Thẻ tập 10 buổi áp dụng cho tất cả các ca Pilates Reformer trong 90 ngày.',
      type: 'CREDIT_PACK',
      status: 'ACTIVE',
    },
  })

  await prisma.offeringPrice.upsert({
    where: { id: `price_${off1.id}_default` },
    update: { amount: 3200000 },
    create: {
      id: `price_${off1.id}_default`,
      organizationId: org.id,
      offeringId: off1.id,
      amount: 3200000,
      currency: 'VND',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      status: 'ACTIVE',
    },
  })

  const off2 = await prisma.offering.upsert({
    where: {
      organizationId_name: {
        organizationId: org.id,
        name: 'Thẻ Hội Viên 1 Tháng Unlimited',
      },
    },
    update: { description: 'Tập không giới hạn tất cả các ca lớp nhóm trong 30 ngày.' },
    create: {
      id: `off_${org.id}_unlimited`,
      organizationId: org.id,
      name: 'Thẻ Hội Viên 1 Tháng Unlimited',
      description: 'Tập không giới hạn tất cả các ca lớp nhóm trong 30 ngày.',
      type: 'MEMBERSHIP',
      status: 'ACTIVE',
    },
  })

  await prisma.offeringPrice.upsert({
    where: { id: `price_${off2.id}_default` },
    update: { amount: 4500000 },
    create: {
      id: `price_${off2.id}_default`,
      organizationId: org.id,
      offeringId: off2.id,
      amount: 4500000,
      currency: 'VND',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      status: 'ACTIVE',
    },
  })

  // 9. Create Retail Products for POS
  await prisma.inventoryItem.upsert({
    where: { id: `inv_${org.id}_socks` },
    update: { name: 'Vớ Chống Trượt Pilates Grip Socks' },
    create: {
      id: `inv_${org.id}_socks`,
      organizationId: org.id,
      locationId: location.id,
      sku: 'ACC-SOCKS-01',
      name: 'Vớ Chống Trượt Pilates Grip Socks',
      barcode: '893600123001',
      unit: 'Đôi',
      costPrice: 65000,
      retailPrice: 150000,
      currentStock: 50,
      reorderPoint: 10,
    },
  })

  await prisma.inventoryItem.upsert({
    where: { id: `inv_${org.id}_bottle` },
    update: { name: 'Bình Nước Giữ Nhiệt STUVIN 750ml' },
    create: {
      id: `inv_${org.id}_bottle`,
      organizationId: org.id,
      locationId: location.id,
      sku: 'ACC-BOTTLE-02',
      name: 'Bình Nước Giữ Nhiệt STUVIN 750ml',
      barcode: '893600123002',
      unit: 'Bình',
      costPrice: 120000,
      retailPrice: 280000,
      currentStock: 30,
      reorderPoint: 5,
    },
  })

  // 10. Create Sample Students & Customers
  await prisma.customerProfile.upsert({
    where: { id: `cust_${org.id}_ha` },
    update: { fullName: 'Nguyễn Thu Hà' },
    create: {
      id: `cust_${org.id}_ha`,
      organizationId: org.id,
      fullName: 'Nguyễn Thu Hà',
      email: 'thuha.nguyen@gmail.com',
      phone: '0987654321',
      status: 'ACTIVE',
    },
  })

  console.log('✅ Pilot Studio successfully provisioned!')
  console.log(`- Subdomain URL: http://pilot-studio.localhost:4000`)
  console.log(`- Login Account: ${ownerEmail} (or ${studioOwnerEmail}) / Password123!`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
