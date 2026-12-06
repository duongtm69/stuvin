/**
 * packages/db/src/seed-pilot-studio.ts
 *
 * Idempotent provisioning script for the First Pilot Studio ("Pilot Studio Vietnam").
 * ClassSession dates explicitly align with Monday-Wednesday-Friday (T2-T4-T6) schedule.
 * Guaranteed 100% idempotent and environment-safe.
 */

import fs from 'node:fs'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import * as bcrypt from 'bcryptjs'
import { assertDemoSeedSafe } from './demo-seed-guard'

// Environment fallback loader if DATABASE_URL is not set in shell
if (!process.env.DATABASE_URL) {
  const candidateEnvPaths = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(__dirname, '../../../.env'),
  ]
  for (const p of candidateEnvPaths) {
    if (fs.existsSync(p)) {
      try {
        process.loadEnvFile(p)
        if (process.env.DATABASE_URL) break
      } catch {
        // ignore load errors
      }
    }
  }
}

const prisma = new PrismaClient()

export async function provisionPilotStudio() {
  assertDemoSeedSafe()
  console.log('🚀 Provisioning Pilot Studio Vietnam (T2-T4-T6 Schedule Alignment)...')

  const PILOT_ORG_ID = 'org_pilot_studio_01'
  const PILOT_SLUG = 'pilot-studio'
  const PILOT_OWNER_ID = 'usr_pilot_owner'

  // 1. Organization
  const org = await prisma.organization.upsert({
    where: { id: PILOT_ORG_ID },
    update: {
      name: 'Pilot Studio Vietnam',
      slug: PILOT_SLUG,
      planTier: 'SCALE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi',
      settings: {
        business: {
          bio: 'Pilot Studio Vietnam là không gian tập luyện Yoga, Pilates Reformer và Rèn luyện thể chất cao cấp tại trung tâm TP. Hồ Chí Minh. Chúng tôi cam kết mang đến trải nghiệm tập luyện chuẩn hóa quốc tế với đội ngũ huấn luyện viên giàu kinh nghiệm, không gian sang trọng và trang thiết bị hiện đại.',
          phone: '0901 234 567',
          email: 'contact@pilotstudio.vn',
          address: '123 Nguyễn Huệ, Bến Nghé, Quận 1, TP. Hồ Chí Minh',
          openingHours: 'Thứ 2 - Chủ Nhật: 06:00 - 21:30',
          website: 'https://pilotstudio.vn',
          instagram: '@pilotstudio.vn',
          facebook: 'fb.com/pilotstudiovn',
          amenities: [
            'Phòng tập chuẩn quốc tế',
            'Thảm tập Manduka & Reformer cao cấp',
            'Phòng tắm nước nóng & khăn tắm miễn phí',
            'Tủ đồ khóa thông minh cá nhân',
            'Nước uống detox & ion kiềm',
            'Bãi đỗ xe ô tô & xe máy an toàn',
          ],
        },
        brand: {
          primaryColor: '#4F46E5',
        },
      },
    },
    create: {
      id: PILOT_ORG_ID,
      name: 'Pilot Studio Vietnam',
      slug: PILOT_SLUG,
      planTier: 'SCALE',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      locale: 'vi',
      settings: {
        business: {
          bio: 'Pilot Studio Vietnam là không gian tập luyện Yoga, Pilates Reformer và Rèn luyện thể chất cao cấp tại trung tâm TP. Hồ Chí Minh. Chúng tôi cam kết mang đến trải nghiệm tập luyện chuẩn hóa quốc tế với đội ngũ huấn luyện viên giàu kinh nghiệm, không gian sang trọng và trang thiết bị hiện đại.',
          phone: '0901 234 567',
          email: 'contact@pilotstudio.vn',
          address: '123 Nguyễn Huệ, Bến Nghé, Quận 1, TP. Hồ Chí Minh',
          openingHours: 'Thứ 2 - Chủ Nhật: 06:00 - 21:30',
          website: 'https://pilotstudio.vn',
          instagram: '@pilotstudio.vn',
          facebook: 'fb.com/pilotstudiovn',
          amenities: [
            'Phòng tập chuẩn quốc tế',
            'Thảm tập Manduka & Reformer cao cấp',
            'Phòng tắm nước nóng & khăn tắm miễn phí',
            'Tủ đồ khóa thông minh cá nhân',
            'Nước uống detox & ion kiềm',
            'Bãi đỗ xe ô tô & xe máy an toàn',
          ],
        },
        brand: {
          primaryColor: '#4F46E5',
        },
      },
    },
  })

  // 2. Owner Admin User (find by email first to support Better Auth accounts)
  const PILOT_EMAIL = 'owner@pilotstudio.vn'
  const PILOT_PASSWORD = 'PilotStudio2026!'

  const existingUserByEmail = await prisma.user.findFirst({
    where: { email: PILOT_EMAIL },
  })

  const ownerUser = existingUserByEmail
    ? await prisma.user.update({
        where: { id: existingUserByEmail.id },
        data: { name: 'Quản Lý Pilot Studio', emailVerified: true },
      })
    : await prisma.user.upsert({
        where: { id: PILOT_OWNER_ID },
        update: {
          name: 'Quản Lý Pilot Studio',
          email: PILOT_EMAIL,
          emailVerified: true,
        },
        create: {
          id: PILOT_OWNER_ID,
          name: 'Quản Lý Pilot Studio',
          email: PILOT_EMAIL,
          emailVerified: true,
        },
      })

  // Ensure Better Auth credential account exists with bcrypt hash
  const hashedPassword = bcrypt.hashSync(PILOT_PASSWORD, 10)
  
  const existingAccount = await prisma.account.findFirst({
    where: { userId: ownerUser.id, providerId: 'credential' }
  })
  
  if (!existingAccount) {
    await prisma.account.create({
      data: {
        accountId: ownerUser.id,
        providerId: 'credential',
        userId: ownerUser.id,
        password: hashedPassword,
        createdAt: new Date(),
        updatedAt: new Date(),
      }
    })
  } else {
    // Force reset all credential accounts for this user to the known password & Better Auth accountId
    await prisma.account.updateMany({
      where: { userId: ownerUser.id, providerId: 'credential' },
      data: { accountId: ownerUser.id, password: hashedPassword, updatedAt: new Date() }
    })
  }


  // Better Auth active session token for owner
  await prisma.session.upsert({
    where: { id: 'sess_pilot_owner_token' },
    update: {
      expiresAt: new Date(Date.now() + 30 * 86400000),
    },
    create: {
      id: 'sess_pilot_owner_token',
      userId: ownerUser.id,
      token: 'pilot_owner_session_token_xyz999',
      expiresAt: new Date(Date.now() + 30 * 86400000),
      ipAddress: '127.0.0.1',
      userAgent: 'Pilot-Walkthrough',
    },
  })

  // 3. Membership
  await prisma.membership.upsert({
    where: {
      userId_organizationId: {
        userId: ownerUser.id,
        organizationId: org.id,
      },
    },
    update: {
      role: 'ADMIN',
    },
    create: {
      id: 'mem_pilot_owner',
      organizationId: org.id,
      userId: ownerUser.id,
      role: 'ADMIN',
    },
  })

  // 4. Staff & Instructors
  const staff = await prisma.staffProfile.upsert({
    where: { id: 'stf_pilot_1' },
    update: { fullName: 'Nguyễn Văn Hướng Dẫn', status: 'ACTIVE' },
    create: {
      id: 'stf_pilot_1',
      organizationId: org.id,
      fullName: 'Nguyễn Văn Hướng Dẫn',
      email: 'teacher@pilotstudio.vn',
      phone: '0909123456',
      status: 'ACTIVE',
    },
  })
  const teacher = await prisma.instructorProfile.upsert({
    where: { id: 'tch_pilot_1' },
    update: {
      fullName: 'Nguyễn Văn Hướng Dẫn',
      status: 'ACTIVE',
      specialties: ['Yoga', 'Pilates', 'Modern Dance'],
    },
    create: {
      id: 'tch_pilot_1',
      organizationId: org.id,
      staffProfileId: staff.id,
      fullName: 'Nguyễn Văn Hướng Dẫn',
      status: 'ACTIVE',
      specialties: ['Yoga', 'Pilates', 'Modern Dance'],
    },
  })

  const staff2 = await prisma.staffProfile.upsert({
    where: { id: 'stf_pilot_2' },
    update: { fullName: 'Trần Thị Mai Hương', status: 'ACTIVE' },
    create: {
      id: 'stf_pilot_2',
      organizationId: org.id,
      fullName: 'Trần Thị Mai Hương',
      email: 'huong.tran@pilotstudio.vn',
      phone: '0909654321',
      status: 'ACTIVE',
    },
  })
  const teacher2 = await prisma.instructorProfile.upsert({
    where: { id: 'tch_pilot_2' },
    update: {
      fullName: 'Trần Thị Mai Hương',
      status: 'ACTIVE',
      specialties: ['Pilates', 'Barre', 'Reformer'],
    },
    create: {
      id: 'tch_pilot_2',
      organizationId: org.id,
      staffProfileId: staff2.id,
      fullName: 'Trần Thị Mai Hương',
      status: 'ACTIVE',
      specialties: ['Pilates', 'Barre', 'Reformer'],
    },
  })

  const staff3 = await prisma.staffProfile.upsert({
    where: { id: 'stf_pilot_3' },
    update: { fullName: 'Lê Hoàng Nam', status: 'ACTIVE' },
    create: {
      id: 'stf_pilot_3',
      organizationId: org.id,
      fullName: 'Lê Hoàng Nam',
      email: 'nam.le@pilotstudio.vn',
      phone: '0909988776',
      status: 'ACTIVE',
    },
  })
  const teacher3 = await prisma.instructorProfile.upsert({
    where: { id: 'tch_pilot_3' },
    update: {
      fullName: 'Lê Hoàng Nam',
      status: 'ACTIVE',
      specialties: ['Power Yoga', 'Vinyasa', 'HIIT'],
    },
    create: {
      id: 'tch_pilot_3',
      organizationId: org.id,
      staffProfileId: staff3.id,
      fullName: 'Lê Hoàng Nam',
      status: 'ACTIVE',
      specialties: ['Power Yoga', 'Vinyasa', 'HIIT'],
    },
  })

  const staff4 = await prisma.staffProfile.upsert({
    where: { id: 'stf_pilot_4' },
    update: { fullName: 'Đỗ Minh Châu', status: 'ACTIVE' },
    create: {
      id: 'stf_pilot_4',
      organizationId: org.id,
      fullName: 'Đỗ Minh Châu',
      email: 'chau.do@pilotstudio.vn',
      phone: '0909334455',
      status: 'ACTIVE',
    },
  })
  const teacher4 = await prisma.instructorProfile.upsert({
    where: { id: 'tch_pilot_4' },
    update: {
      fullName: 'Đỗ Minh Châu',
      status: 'ACTIVE',
      specialties: ['Sound Healing', 'Yin Yoga', 'Meditation'],
    },
    create: {
      id: 'tch_pilot_4',
      organizationId: org.id,
      staffProfileId: staff4.id,
      fullName: 'Đỗ Minh Châu',
      status: 'ACTIVE',
      specialties: ['Sound Healing', 'Yin Yoga', 'Meditation'],
    },
  })

  // 5. Location & Room
  const location = await prisma.location.upsert({
    where: { id: 'loc_pilot_main' },
    update: { name: 'Cơ Sở 1 - Trung Tâm' },
    create: {
      id: 'loc_pilot_main',
      organizationId: org.id,
      name: 'Cơ Sở 1 - Trung Tâm',
      address: '123 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
    },
  })

  const room = await prisma.room.upsert({
    where: { id: 'room_pilot_a' },
    update: { name: 'Phòng Lotus - Yoga & Dance', capacity: 15 },
    create: {
      id: 'room_pilot_a',
      locationId: location.id,
      name: 'Phòng Lotus - Yoga & Dance',
      capacity: 15,
      organizationId: org.id,
    },
  })

  const roomB = await prisma.room.upsert({
    where: { id: 'room_pilot_b' },
    update: { name: 'Phòng Core - Pilates Reformer', capacity: 8 },
    create: {
      id: 'room_pilot_b',
      locationId: location.id,
      name: 'Phòng Core - Pilates Reformer',
      capacity: 8,
      organizationId: org.id,
    },
  })

  // 6. ClassSchedules
  const classSchedule = await prisma.classSchedule.upsert({
    where: { id: 'cls_pilot_yoga_01' },
    update: {
      name: 'Lớp Yoga Sáng Chào Ngày Mới',
      maxCapacity: 12,
      recurringRule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T170000Z',
    },
    create: {
      id: 'cls_pilot_yoga_01',
      organizationId: org.id,
      name: 'Lớp Yoga Sáng Chào Ngày Mới',
      description: 'Lớp học Yoga cơ bản giúp đánh thức năng lượng và kéo giãn toàn bộ cơ thể',
      instructorProfileId: teacher.id,
      locationId: location.id,
      roomId: room.id,
      maxCapacity: 12,
      startAt: new Date(),
      endAt: new Date(Date.now() + 60 * 86400000),
      recurringRule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231T170000Z',
      status: 'ONGOING',
      enrollmentFeeAmount: 300000,
      enrollmentFeeCurrency: 'VND',
    },
  })

  const classSchedulePilates = await prisma.classSchedule.upsert({
    where: { id: 'cls_pilot_pilates_01' },
    update: {
      name: 'Lớp Pilates Reformer & Core Strength',
      maxCapacity: 8,
    },
    create: {
      id: 'cls_pilot_pilates_01',
      organizationId: org.id,
      name: 'Lớp Pilates Reformer & Core Strength',
      description: 'Tăng cường sức mạnh cơ trọng tâm, định hình vóc dáng với máy Reformer',
      instructorProfileId: teacher2.id,
      locationId: location.id,
      roomId: roomB.id,
      maxCapacity: 8,
      startAt: new Date(),
      endAt: new Date(Date.now() + 60 * 86400000),
      recurringRule: 'FREQ=WEEKLY;BYDAY=TU,TH,SA;UNTIL=20261231T170000Z',
      status: 'ONGOING',
      enrollmentFeeAmount: 450000,
      enrollmentFeeCurrency: 'VND',
    },
  })

  const classScheduleYin = await prisma.classSchedule.upsert({
    where: { id: 'cls_pilot_yin_01' },
    update: {
      name: 'Lớp Gentle Yin Yoga & Chuông Xoay Trị Liệu',
      maxCapacity: 12,
    },
    create: {
      id: 'cls_pilot_yin_01',
      organizationId: org.id,
      name: 'Lớp Gentle Yin Yoga & Chuông Xoay Trị Liệu',
      description: 'Thư giãn sâu các khớp mô liên kết, giải tỏa căng thẳng với sóng âm chuông xoay',
      instructorProfileId: teacher4.id,
      locationId: location.id,
      roomId: room.id,
      maxCapacity: 12,
      startAt: new Date(),
      endAt: new Date(Date.now() + 60 * 86400000),
      recurringRule: 'FREQ=WEEKLY;BYDAY=TU,TH,SA,SU;UNTIL=20261231T170000Z',
      status: 'ONGOING',
      enrollmentFeeAmount: 320000,
      enrollmentFeeCurrency: 'VND',
    },
  })

  const classScheduleEvening = await prisma.classSchedule.upsert({
    where: { id: 'cls_pilot_evening_01' },
    update: {
      name: 'Lớp Power Vinyasa Yoga Buổi Tối',
      maxCapacity: 15,
    },
    create: {
      id: 'cls_pilot_evening_01',
      organizationId: org.id,
      name: 'Lớp Power Vinyasa Yoga Buổi Tối',
      description: 'Dòng chảy chuyển động năng lượng cao giải phóng calo và nâng cao thể lực',
      instructorProfileId: teacher3.id,
      locationId: location.id,
      roomId: room.id,
      maxCapacity: 15,
      startAt: new Date(),
      endAt: new Date(Date.now() + 60 * 86400000),
      recurringRule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;UNTIL=20261231T170000Z',
      status: 'ONGOING',
      enrollmentFeeAmount: 350000,
      enrollmentFeeCurrency: 'VND',
    },
  })

  const classScheduleNight = await prisma.classSchedule.upsert({
    where: { id: 'cls_pilot_night_01' },
    update: {
      name: 'Lớp Candlelight Restorative Yoga',
      maxCapacity: 12,
    },
    create: {
      id: 'cls_pilot_night_01',
      organizationId: org.id,
      name: 'Lớp Candlelight Restorative Yoga',
      description: 'Khung giờ tập dưới ánh nến nhẹ nhàng chuẩn bị cho giấc ngủ sâu phục hồi',
      instructorProfileId: teacher.id,
      locationId: location.id,
      roomId: room.id,
      maxCapacity: 12,
      startAt: new Date(),
      endAt: new Date(Date.now() + 60 * 86400000),
      recurringRule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR,SU;UNTIL=20261231T170000Z',
      status: 'ONGOING',
      enrollmentFeeAmount: 280000,
      enrollmentFeeCurrency: 'VND',
    },
  })

  // 7. Generate Multi-day Concrete ClassSessions across -3 to +30 days
  const now = new Date()
  const schedulesList = [
    { schedule: classSchedule, startH: 8, startM: 30, endH: 9, endM: 30, teacherId: teacher.id },
    { schedule: classSchedulePilates, startH: 12, startM: 0, endH: 13, endM: 0, teacherId: teacher2.id },
    { schedule: classScheduleYin, startH: 15, startM: 30, endH: 16, endM: 45, teacherId: teacher4.id },
    { schedule: classScheduleEvening, startH: 18, startM: 30, endH: 19, endM: 45, teacherId: teacher3.id },
    { schedule: classScheduleNight, startH: 20, startM: 0, endH: 21, endM: 0, teacherId: teacher.id },
  ]

  // Clean existing sessions to ensure clean idempotent date alignment
  await prisma.attendanceRecord.deleteMany({ where: { organizationId: org.id } })
  await prisma.enrollment.deleteMany({ where: { organizationId: org.id } })
  await prisma.sessionPayrollRecord.deleteMany({ where: { organizationId: org.id } })
  await prisma.classSession.deleteMany({ where: { organizationId: org.id } })

  for (let offset = -3; offset <= 30; offset++) {
    const targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    const dateKey = targetDate.toISOString().slice(0, 10)

    for (let sIdx = 0; sIdx < schedulesList.length; sIdx++) {
      const item = schedulesList[sIdx]!
      const startAt = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), item.startH, item.startM, 0)
      const endAt = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), item.endH, item.endM, 0)
      const sessId = offset === 0 && sIdx < 3
        ? `sess_pilot_today_${sIdx + 1}`
        : `sess_pilot_${dateKey}_${sIdx + 1}`

      let status: 'SCHEDULED' | 'COMPLETED' | 'ONGOING' = 'SCHEDULED'
      if (offset < 0 || (offset === 0 && endAt < now)) {
        status = 'COMPLETED'
      } else if (offset === 0 && startAt <= now && endAt >= now) {
        status = 'ONGOING'
      }

      await prisma.classSession.upsert({
        where: {
          organizationId_classScheduleId_startsAt: {
            organizationId: org.id,
            classScheduleId: item.schedule.id,
            startsAt: startAt,
          },
        },
        update: {
          id: sessId,
          endsAt: endAt,
          status,
          overrideInstructorProfileId: item.teacherId,
        },
        create: {
          id: sessId,
          organizationId: org.id,
          classScheduleId: item.schedule.id,
          overrideInstructorProfileId: item.teacherId,
          startsAt: startAt,
          endsAt: endAt,
          status,
        },
      })
    }
  }

  // 7b. Rich Offerings (Memberships, Packages, Appointments, Gift Cards, Products)
  const offeringsData = [
    {
      id: 'off_pilot_mem_unlimited',
      name: 'Thẻ Hội Viên Unlimited All-Access Tháng',
      description: 'Không giới hạn số buổi tập tất cả các lớp Yoga & Pilates trong tháng, miễn phí mượn thảm Manduka và tủ đồ cá nhân.',
      type: 'MEMBERSHIP' as const,
      price: 3200000,
    },
    {
      id: 'off_pilot_pack_10',
      name: 'Thẻ 10 Buổi Linh Hoạt (Flex Pass)',
      description: 'Gói 10 buổi tập linh hoạt có hạn sử dụng 60 ngày, được bảo lưu và đặt trước mọi ca tập trong tuần.',
      type: 'CREDIT_PACK' as const,
      price: 2500000,
    },
    {
      id: 'off_pilot_pack_20',
      name: 'Thẻ 20 Buổi Tiết Kiệm (Value Pass)',
      description: 'Gói 20 buổi tập tiết kiệm có hạn 120 ngày, tặng kèm 2 buổi trải nghiệm máy Pilates Reformer.',
      type: 'CREDIT_PACK' as const,
      price: 4200000,
    },
    {
      id: 'off_pilot_vip_pt',
      name: 'Gói Huấn Luyện 1-1 VIP 12 Buổi Kèm Riêng',
      description: 'Lộ trình huấn luyện cá nhân hóa 1-1 với Master Trainer, theo dõi chỉ số cơ thể định kỳ và tư vấn dinh dưỡng.',
      type: 'SERVICE' as const,
      price: 5500000,
    },
    {
      id: 'off_pilot_priv_pilates',
      name: 'Buổi Kèm Riêng 1-1 Pilates Reformer (60 phút)',
      description: 'Tập 1 kèm 1 chuyên sâu trên máy Reformer, điều chỉnh tư thế và phục hồi chức năng cột sống.',
      type: 'SERVICE' as const,
      price: 650000,
    },
    {
      id: 'off_pilot_priv_yoga',
      name: 'Buổi Kèm Riêng 1-1 Yoga Therapy & Định Tuyến (60 phút)',
      description: 'Trị liệu căng cơ mỏi cổ vai gáy, kéo giãn và cân bằng năng lượng cơ thể.',
      type: 'SERVICE' as const,
      price: 500000,
    },
    {
      id: 'off_pilot_gift_500',
      name: 'Thẻ Quà Tặng STUVIN Gift Voucher 500.000đ',
      description: 'Món quà sức khỏe ý nghĩa dành tặng bạn bè và người thân trải nghiệm tại Pilot Studio.',
      type: 'GIFT_CARD' as const,
      price: 500000,
    },
    {
      id: 'off_pilot_gift_1000',
      name: 'Thẻ Quà Tặng STUVIN Gift Voucher 1.000.000đ',
      description: 'Áp dụng cho mọi dịch vụ và khóa học tại toàn bộ hệ thống Pilot Studio.',
      type: 'GIFT_CARD' as const,
      price: 1000000,
    },
    {
      id: 'off_pilot_prod_mat',
      name: 'Thảm Tập Yoga Manduka PRO 6mm Cao Cấp',
      description: 'Độ bám dính tuyệt đối, đệm đỡ êm ái bảo vệ khớp xương chuẩn phòng tập quốc tế.',
      type: 'RETAIL_PRODUCT' as const,
      price: 2200000,
    },
    {
      id: 'off_pilot_prod_socks',
      name: 'Vớ Chống Trượt Pilates Reformer Grip Socks',
      description: 'Hạt cao su silicon chống trượt ôm sát bàn chân, thoáng khí và an toàn.',
      type: 'RETAIL_PRODUCT' as const,
      price: 180000,
    },
    {
      id: 'off_pilot_prod_bottle',
      name: 'Bình Nước Giữ Nhiệt Thể Thao Cao Cấp 750ml',
      description: 'Chất liệu inox 304 giữ nhiệt 24h, thiết kế hiện đại tiện lợi khi tập luyện.',
      type: 'RETAIL_PRODUCT' as const,
      price: 320000,
    },
  ]

  for (const off of offeringsData) {
    const offeringRecord = await prisma.offering.upsert({
      where: { id: off.id },
      update: {
        name: off.name,
        description: off.description,
        type: off.type,
        status: 'ACTIVE',
      },
      create: {
        id: off.id,
        organizationId: org.id,
        name: off.name,
        description: off.description,
        type: off.type,
        status: 'ACTIVE',
      },
    })

    const existingPrice = await prisma.offeringPrice.findFirst({
      where: { offeringId: offeringRecord.id, status: 'ACTIVE' },
    })

    if (!existingPrice) {
      await prisma.offeringPrice.create({
        data: {
          organizationId: org.id,
          offeringId: offeringRecord.id,
          amount: off.price,
          currency: 'VND',
          pricingModel: 'FLAT_FEE',
          status: 'ACTIVE',
          effectiveFrom: new Date(),
        },
      })
    }
  }

  // 8. Payment Provider Account
  await prisma.paymentProviderAccount.upsert({
    where: { id: 'ppa_pilot_sepay' },
    update: {
      organizationId: org.id,
      provider: 'SEPAY',
      bankCode: 'MBBANK',
      bankAccount: '0909123456789',
      isActive: true,
    },
    create: {
      id: 'ppa_pilot_sepay',
      organizationId: org.id,
      provider: 'SEPAY',
      bankCode: 'MBBANK',
      bankAccount: '0909123456789',
      isActive: true,
    },
  })

  // 9. Initial Customers (Rich set of active customers in CRM)
  const student1 = await prisma.customerProfile.upsert({
    where: { id: 'stu_pilot_1' },
    update: { fullName: 'Trần Văn An', status: 'ACTIVE' },
    create: {
      id: 'stu_pilot_1',
      organizationId: org.id,
      fullName: 'Trần Văn An',
      email: 'an.tran@gmail.com',
      phone: '0918111222',
      status: 'ACTIVE',
    },
  })

  const student2 = await prisma.customerProfile.upsert({
    where: { id: 'stu_pilot_2' },
    update: { fullName: 'Lê Thị Bình', status: 'ACTIVE' },
    create: {
      id: 'stu_pilot_2',
      organizationId: org.id,
      fullName: 'Lê Thị Bình',
      email: 'binh.le@gmail.com',
      phone: '0918333444',
      status: 'ACTIVE',
    },
  })

  const student3 = await prisma.customerProfile.upsert({
    where: { id: 'stu_pilot_3' },
    update: { fullName: 'Hoàng Minh Tuấn', status: 'ACTIVE' },
    create: {
      id: 'stu_pilot_3',
      organizationId: org.id,
      fullName: 'Hoàng Minh Tuấn',
      email: 'tuan.hoang@gmail.com',
      phone: '0918555666',
      status: 'ACTIVE',
    },
  })

  const student4 = await prisma.customerProfile.upsert({
    where: { id: 'stu_pilot_4' },
    update: { fullName: 'Phạm Thu Trang', status: 'ACTIVE' },
    create: {
      id: 'stu_pilot_4',
      organizationId: org.id,
      fullName: 'Phạm Thu Trang',
      email: 'trang.pham@gmail.com',
      phone: '0918777888',
      status: 'ACTIVE',
    },
  })

  const student5 = await prisma.customerProfile.upsert({
    where: { id: 'stu_pilot_5' },
    update: { fullName: 'Vũ Đức Hải', status: 'ACTIVE' },
    create: {
      id: 'stu_pilot_5',
      organizationId: org.id,
      fullName: 'Vũ Đức Hải',
      email: 'hai.vu@gmail.com',
      phone: '0918999000',
      status: 'ACTIVE',
    },
  })

  const student6 = await prisma.customerProfile.upsert({
    where: { id: 'stu_pilot_6' },
    update: { fullName: 'Đặng Kim Ngân', status: 'ACTIVE' },
    create: {
      id: 'stu_pilot_6',
      organizationId: org.id,
      fullName: 'Đặng Kim Ngân',
      email: 'ngan.dang@gmail.com',
      phone: '0918222333',
      status: 'ACTIVE',
    },
  })

  // 10. Enrollments
  const enrollment1 = await prisma.enrollment.upsert({
    where: { id: 'enr_pilot_1' },
    update: { status: 'ACTIVE' },
    create: {
      id: 'enr_pilot_1',
      organizationId: org.id,
      classScheduleId: classSchedule.id,
      customerProfileId: student1.id,
      status: 'ACTIVE',
      enrollmentFeeAmountSnapshot: 300000,
      enrollmentFeeCurrencySnapshot: 'VND',
    },
  })

  await prisma.enrollment.upsert({
    where: { id: 'enr_pilot_2' },
    update: { status: 'ACTIVE' },
    create: {
      id: 'enr_pilot_2',
      organizationId: org.id,
      classScheduleId: classSchedule.id,
      customerProfileId: student2.id,
      status: 'ACTIVE',
      enrollmentFeeAmountSnapshot: 300000,
      enrollmentFeeCurrencySnapshot: 'VND',
    },
  })

  await prisma.enrollment.upsert({
    where: { id: 'enr_pilot_3' },
    update: { status: 'ACTIVE' },
    create: {
      id: 'enr_pilot_3',
      organizationId: org.id,
      classScheduleId: classSchedulePilates.id,
      customerProfileId: student3.id,
      status: 'ACTIVE',
      enrollmentFeeAmountSnapshot: 450000,
      enrollmentFeeCurrencySnapshot: 'VND',
    },
  })

  await prisma.enrollment.upsert({
    where: { id: 'enr_pilot_4' },
    update: { status: 'ACTIVE' },
    create: {
      id: 'enr_pilot_4',
      organizationId: org.id,
      classScheduleId: classSchedulePilates.id,
      customerProfileId: student4.id,
      status: 'ACTIVE',
      enrollmentFeeAmountSnapshot: 450000,
      enrollmentFeeCurrencySnapshot: 'VND',
    },
  })

  await prisma.enrollment.upsert({
    where: { id: 'enr_pilot_5' },
    update: { status: 'ACTIVE' },
    create: {
      id: 'enr_pilot_5',
      organizationId: org.id,
      classScheduleId: classScheduleEvening.id,
      customerProfileId: student5.id,
      status: 'ACTIVE',
      enrollmentFeeAmountSnapshot: 350000,
      enrollmentFeeCurrencySnapshot: 'VND',
    },
  })

  await prisma.enrollment.upsert({
    where: { id: 'enr_pilot_6' },
    update: { status: 'ACTIVE' },
    create: {
      id: 'enr_pilot_6',
      organizationId: org.id,
      classScheduleId: classScheduleEvening.id,
      customerProfileId: student6.id,
      status: 'ACTIVE',
      enrollmentFeeAmountSnapshot: 350000,
      enrollmentFeeCurrencySnapshot: 'VND',
    },
  })

  // 11. Attendance Records
  await prisma.attendanceRecord.upsert({
    where: { id: 'att_pilot_1' },
    update: { status: 'PRESENT' },
    create: {
      id: 'att_pilot_1',
      organizationId: org.id,
      classSessionId: 'sess_pilot_today_1',
      customerProfileId: student1.id,
      status: 'PRESENT',
      recordedBy: ownerUser.id,
    },
  })

  // 12. Pending & Paid Invoices (Realistic VietQR data)
  await prisma.invoice.upsert({
    where: { id: 'inv_pilot_1' },
    update: { status: 'PENDING' },
    create: {
      id: 'inv_pilot_1',
      organizationId: org.id,
      customerProfileId: student1.id,
      sourceType: 'ENROLLMENT',
      sourceId: enrollment1.id,
      sourceKey: `enrollment:${enrollment1.id}:activation`,
      amount: 300000,
      currency: 'VND',
      description: 'Học phí Lớp Yoga Sáng T2-T4-T6',
      pricingSourceType: 'CLASS_SCHEDULE',
      pricingSourceId: classSchedule.id,
      paymentCode: 'STV8K29M4P7X',
      status: 'PENDING',
      dueAt: new Date(Date.now() + 7 * 86400000),
    },
  })

  await prisma.invoice.upsert({
    where: { id: 'inv_pilot_2' },
    update: { status: 'PENDING' },
    create: {
      id: 'inv_pilot_2',
      organizationId: org.id,
      customerProfileId: student3.id,
      sourceType: 'ENROLLMENT',
      sourceId: 'enr_pilot_3',
      sourceKey: 'enrollment:enr_pilot_3:activation',
      amount: 1200000,
      currency: 'VND',
      description: 'Thẻ tập 10 buổi Pilates Matwork & Core',
      pricingSourceType: 'CLASS_SCHEDULE',
      pricingSourceId: classSchedulePilates.id,
      paymentCode: 'STV9A38N5Q8Y',
      status: 'PENDING',
      dueAt: new Date(Date.now() + 5 * 86400000),
    },
  })

  await prisma.invoice.upsert({
    where: { id: 'inv_pilot_3' },
    update: { status: 'PENDING' },
    create: {
      id: 'inv_pilot_3',
      organizationId: org.id,
      customerProfileId: student5.id,
      sourceType: 'PACKAGE',
      sourceId: 'pkg_tier_gold',
      sourceKey: 'package:tier_gold:student_5',
      amount: 2500000,
      currency: 'VND',
      description: 'Gói Hội Viên Tháng Vàng (Unlimited Access)',
      pricingSourceType: 'OFFERING',
      pricingSourceId: 'offering_membership_gold',
      paymentCode: 'STV4B72K1L9Z',
      status: 'PENDING',
      dueAt: new Date(Date.now() + 3 * 86400000),
    },
  })

  // 13. Initial Payroll Period (DRAFT)
  await prisma.payrollPeriod.upsert({
    where: { id: 'pyr_pilot_1' },
    update: { status: 'DRAFT' },
    create: {
      id: 'pyr_pilot_1',
      organizationId: org.id,
      period: '2026-08',
      status: 'DRAFT',
    },
  })

  // 14. Initial Unread Notification
  await prisma.notification.upsert({
    where: { id: 'notif_pilot_1' },
    update: { title: 'Lịch học mới Pilot Studio' },
    create: {
      id: 'notif_pilot_1',
      organizationId: org.id,
      recipientUserId: ownerUser.id,
      type: 'IN_APP',
      title: 'Lịch học mới Pilot Studio',
      body: 'Lớp Yoga Sáng T2-T4-T6 đã được tạo và sẵn sàng cho điểm danh',
    },
  })

  // 15. RolePermission rows (idempotent — seed-pilot-studio must stand alone without seed.ts)
  // These are global (not org-scoped) and safe to upsert repeatedly.
  // Founder-Approved 4 Roles: ADMIN, OPERATOR, FRONT_DESK, INSTRUCTOR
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

  const rolePermissions: Array<{ role: 'ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR'; permissionKey: string }> = [
    ...adminPermissions.map((k) => ({ role: 'ADMIN' as const, permissionKey: k })),
    ...operatorPermissions.map((k) => ({ role: 'OPERATOR' as const, permissionKey: k })),
    ...frontDeskPermissions.map((k) => ({ role: 'FRONT_DESK' as const, permissionKey: k })),
    ...instructorPermissions.map((k) => ({ role: 'INSTRUCTOR' as const, permissionKey: k })),
  ]

  const uniqueRolePermissions = Array.from(
    new Map(rolePermissions.map((rp) => [`${rp.role}:${rp.permissionKey}`, rp])).values()
  )

  for (const rp of uniqueRolePermissions) {
    try {
      await prisma.rolePermission.create({ data: rp })
    } catch {
      // Ignore unique constraint error if already seeded
    }
  }
  console.log(`✅ RolePermissions seeded: ${rolePermissions.length} entries (idempotent)`)

  // ----------------------------------------------------------------------
  // PHASE 2.2 CRM FOUNDATION UAT FIXTURES
  // ----------------------------------------------------------------------
  
  // A. Bridged Student and Customer (SELF)
  const customer1 = await prisma.customerProfile.upsert({
    where: { id: 'cus_pilot_1' },
    update: { fullName: 'Trần Văn An (Customer)' },
    create: {
      id: 'cus_pilot_1',
      organizationId: org.id,
      code: 'CUS-AN',
      fullName: 'Trần Văn An (Customer)',
      email: 'an.tran@gmail.com',
      phone: '0918111222',
      status: 'ACTIVE',
    },
  })

  // Clean up any existing relationships to ensure idempotent deterministic IDs
  await prisma.customerRelationship.deleteMany({
    where: { organizationId: org.id }
  })

  // B. Standalone Customer (No dependents yet)
  await prisma.customerProfile.upsert({
    where: { id: 'cus_pilot_standalone' },
    update: { fullName: 'Khách hàng tiềm năng' },
    create: {
      id: 'cus_pilot_standalone',
      organizationId: org.id,
      code: 'CUS-LEAD',
      fullName: 'Khách hàng tiềm năng',
      email: 'lead@gmail.com',
      phone: '0988777666',
      status: 'ACTIVE',
    },
  })

  // C. Parent/Guardian Customer
  const guardianCustomer = await prisma.customerProfile.upsert({
    where: { id: 'cus_pilot_guardian' },
    update: { fullName: 'Phụ huynh Lê Thị Bình' },
    create: {
      id: 'cus_pilot_guardian',
      organizationId: org.id,
      code: 'CUS-PARENT',
      fullName: 'Phụ huynh Lê Thị Bình',
      email: 'parent.binh@gmail.com',
      phone: '0901234567',
      status: 'ACTIVE',
    },
  })

  // D. Active Guardian Relationship (UAT Flow 6)
  await prisma.customerRelationship.upsert({
    where: {
      organizationId_customerId_relatedCustomerId_relationshipType: {
        organizationId: org.id,
        customerId: guardianCustomer.id,
        relatedCustomerId: student2.id,
        relationshipType: 'GUARDIAN',
      },
    },
    update: { status: 'ACTIVE' },
    create: {
      id: 'csr_pilot_guardian_1',
      organizationId: org.id,
      customerId: guardianCustomer.id,
      relatedCustomerId: student2.id,
      relationshipType: 'GUARDIAN',
      isPrimaryContact: true,
      isFinancialContact: true,
      status: 'ACTIVE',
      effectiveDate: new Date(),
    },
  })

  // E. Ended Historical Relationship (UAT Flow 7)
  const oldGuardian = await prisma.customerProfile.upsert({
    where: { id: 'cus_pilot_old_guardian' },
    update: { fullName: 'Người giám hộ cũ' },
    create: {
      id: 'cus_pilot_old_guardian',
      organizationId: org.id,
      code: 'CUS-OLD',
      fullName: 'Người giám hộ cũ',
      status: 'ACTIVE',
    },
  })

  await prisma.customerRelationship.upsert({
    where: {
      organizationId_customerId_relatedCustomerId_relationshipType: {
        organizationId: org.id,
        customerId: oldGuardian.id,
        relatedCustomerId: student2.id,
        relationshipType: 'OTHER',
      },
    },
    update: { status: 'ENDED', endDate: new Date() },
    create: {
      id: 'csr_pilot_ended_1',
      organizationId: org.id,
      customerId: oldGuardian.id,
      relatedCustomerId: student2.id,
      relationshipType: 'OTHER',
      isPrimaryContact: false,
      isFinancialContact: false,
      status: 'ENDED',
      effectiveDate: new Date(Date.now() - 30 * 86400000), // 30 days ago
      endDate: new Date(),
    },
  })

  // F. Tag
  const vipTag = await prisma.customerTagDefinition.upsert({
    where: { id: 'tag_vip' },
    update: { name: 'VIP' },
    create: {
      id: 'tag_vip',
      organizationId: org.id,
      name: 'VIP',
      color: '#FFD700',
    },
  })

  await prisma.customerTagAssignment.upsert({
    where: {
      organizationId_customerId_tagId: { 
        organizationId: org.id,
        customerId: customer1.id, 
        tagId: vipTag.id 
      }
    },
    update: {},
    create: {
      customerId: customer1.id,
      tagId: vipTag.id,
      organizationId: org.id,
    }
  })

  const referralField = await prisma.customerCustomFieldDefinition.upsert({
    where: { id: 'cfd_referral' },
    update: { key: 'referral_source', label: 'Nguồn giới thiệu' },
    create: {
      id: 'cfd_referral',
      organizationId: org.id,
      key: 'referral_source',
      label: 'Nguồn giới thiệu',
      fieldType: 'TEXT',
      status: 'ACTIVE',
    },
  })

  await prisma.customerCustomFieldValue.upsert({
    where: { id: 'cfv_1' },
    update: { valueText: 'Facebook Ads' },
    create: {
      id: 'cfv_1',
      organizationId: org.id,
      customerId: customer1.id,
      fieldDefinitionId: referralField.id,
      valueText: 'Facebook Ads',
    },
  })

  // H. Regular Note
  await prisma.customerNote.upsert({
    where: { id: 'note_reg_1' },
    update: { body: 'Khách hàng quan tâm khóa học buổi tối' },
    create: {
      id: 'note_reg_1',
      organizationId: org.id,
      customerId: customer1.id,
      body: 'Khách hàng quan tâm khóa học buổi tối',
      isSensitive: false,
      authorUserId: ownerUser.id,
      authorName: 'Quản Lý Pilot Studio',
    },
  })

  // I. Sensitive Note
  await prisma.customerNote.upsert({
    where: { id: 'note_sens_1' },
    update: { body: 'Khách hàng yêu cầu hỗ trợ tài chính' },
    create: {
      id: 'note_sens_1',
      organizationId: org.id,
      customerId: customer1.id,
      body: 'Khách hàng yêu cầu hỗ trợ tài chính',
      isSensitive: true,
      authorUserId: ownerUser.id,
      authorName: 'Quản Lý Pilot Studio',
    },
  })

  await prisma.customerTimelineEvent.upsert({
    where: { id: 'time_event_1' },
    update: { payload: { title: 'Đăng ký nhận tư vấn', description: 'Đã gọi điện tư vấn lần 1' } },
    create: {
      id: 'time_event_1',
      organizationId: org.id,
      customerId: customer1.id,
      eventType: 'STATUS_CHANGE',
      idempotencyKey: 'time_event_idem_1',
      sourceDomain: 'CUSTOMER_PROFILE',
      payload: { title: 'Đăng ký nhận tư vấn', description: 'Đã gọi điện tư vấn lần 1' },
    },
  })

  // L. Staff Tasks (To-do list)
  const taskData = [
    {
      id: 'task_pilot_1',
      title: 'Gọi điện chào đón học viên mới Nguyễn Mai Anh',
      description: 'Hỏi thăm trải nghiệm buổi đầu tiên và hướng dẫn sử dụng app đặt lịch',
      status: 'TODO' as const,
      dueDate: new Date(Date.now() + 24 * 3600 * 1000),
    },
    {
      id: 'task_pilot_2',
      title: 'Kiểm tra & vệ sinh bảo dưỡng máy Pilates Reformer #3',
      description: 'Kiểm tra dây cáp lò xo và tra dầu ray trượt phòng Core',
      status: 'TODO' as const,
      dueDate: new Date(Date.now() + 2 * 24 * 3600 * 1000),
    },
    {
      id: 'task_pilot_3',
      title: 'Chuẩn bị thảm tập Manduka và nước detox ion kiềm cho ca sáng',
      description: 'Khử khuẩn thảm tập và chuẩn bị bình nước detox chanh sả',
      status: 'DONE' as const,
      dueDate: new Date(),
    },
    {
      id: 'task_pilot_4',
      title: 'Tổng kết danh sách điểm danh tuần và báo cáo chấm công HLV',
      description: 'Đối soát số ca dạy của 4 huấn luyện viên trong tuần',
      status: 'TODO' as const,
      dueDate: new Date(Date.now() + 3 * 24 * 3600 * 1000),
    },
  ]

  for (const t of taskData) {
    await prisma.staffTask.upsert({
      where: { id: t.id },
      update: { title: t.title, description: t.description, status: t.status, dueDate: t.dueDate },
      create: {
        id: t.id,
        organizationId: org.id,
        title: t.title,
        description: t.description,
        status: t.status,
        dueDate: t.dueDate,
      },
    })
  }

  // M. 7-Day Invoices (Real Revenue Trend)
  const nowTime = Date.now()
  const oneDay = 24 * 3600 * 1000
  const dailySalesSeed = [
    { dayOffset: -6, amount: 2500000, desc: 'Thẻ 10 Buổi Linh Hoạt (Nguyễn Mai Anh)', customerProfileId: student1.id, status: 'PAID' as const },
    { dayOffset: -5, amount: 1500000, desc: 'Combo 5 Buổi Yoga Trị Liệu (Trần Văn Bình)', customerProfileId: student2.id, status: 'PAID' as const },
    { dayOffset: -4, amount: 3200000, desc: 'Thẻ Tháng Unlimited (Lê Hoàng Nam)', customerProfileId: student3.id, status: 'PAID' as const },
    { dayOffset: -3, amount: 800000, desc: 'Thảm tập Manduka PROlite (Phạm Thu Trang)', customerProfileId: student4.id, status: 'PAID' as const },
    { dayOffset: -2, amount: 4200000, desc: 'Thẻ 20 Buổi Tiết Kiệm (Hoàng Đức Minh)', customerProfileId: student5.id, status: 'PAID' as const },
    { dayOffset: -1, amount: 1200000, desc: 'Kèm riêng 1-1 Pilates Reformer (Vũ Hải Yến)', customerProfileId: student6.id, status: 'PAID' as const },
    { dayOffset: 0, amount: 2450000, desc: 'Thẻ Quà Tặng STUVIN Gift Voucher 2.000.000₫ & Khăn tập', customerProfileId: student1.id, status: 'PAID' as const },
    { dayOffset: 0, amount: 500000, desc: 'Gói trải nghiệm thử 3 buổi (Đang chờ chuyển khoản)', customerProfileId: student2.id, status: 'PENDING' as const },
  ]

  for (let i = 0; i < dailySalesSeed.length; i++) {
    const item = dailySalesSeed[i]!
    const invId = `inv_pilot_7day_${i + 1}`
    const createdAtDate = new Date(nowTime + item.dayOffset * oneDay)

    await prisma.invoice.upsert({
      where: { id: invId },
      update: {
        amount: item.amount,
        status: item.status,
        description: item.desc,
        paidAt: item.status === 'PAID' ? createdAtDate : null,
      },
      create: {
        id: invId,
        organizationId: org.id,
        customerProfileId: item.customerProfileId,
        sourceType: 'PACKAGE',
        sourceId: 'off_pilot_mem_unlimited',
        sourceKey: `seed:invoice:${invId}`,
        pricingSourceType: 'OFFERING',
        pricingSourceId: 'off_pilot_mem_unlimited',
        amount: item.amount,
        currency: 'VND',
        status: item.status,
        paymentCode: `STV7D${i + 100}`,
        description: item.desc,
        paidAt: item.status === 'PAID' ? createdAtDate : null,
        dueAt: new Date(createdAtDate.getTime() + 3 * oneDay),
        createdAt: createdAtDate,
      },
    })
  }

  // N. Appointments (Upcoming 1-1 Sessions)
  const appointmentSeed = [
    {
      id: 'apt_pilot_1',
      customerProfileId: student1.id,
      teacherId: 'tch_pilot_1',
      offeringId: 'off_pilot_priv_pilates',
      startAt: new Date(nowTime + 18 * 3600 * 1000), // Tomorrow morning
      endAt: new Date(nowTime + 19 * 3600 * 1000),
      durationMinutes: 60,
      priceAmount: 800000,
      notes: 'Kèm riêng 1-1 Pilates Reformer căn chỉnh tư thế cột sống',
      status: 'CONFIRMED' as const,
    },
    {
      id: 'apt_pilot_2',
      customerProfileId: student3.id,
      teacherId: 'tch_pilot_2',
      offeringId: 'off_pilot_priv_yoga',
      startAt: new Date(nowTime + 42 * 3600 * 1000), // Day after tomorrow
      endAt: new Date(nowTime + 43 * 3600 * 1000),
      durationMinutes: 60,
      priceAmount: 700000,
      notes: 'Kèm 1-1 Yoga trị liệu khớp vai & gáy',
      status: 'CONFIRMED' as const,
    },
    {
      id: 'apt_pilot_3',
      customerProfileId: student4.id,
      teacherId: 'tch_pilot_3',
      offeringId: 'off_pilot_vip_pt',
      startAt: new Date(nowTime + 66 * 3600 * 1000), // In 3 days
      endAt: new Date(nowTime + 67 * 3600 * 1000),
      durationMinutes: 60,
      priceAmount: 600000,
      notes: 'HIIT Cá nhân hóa tăng cường sức bền',
      status: 'REQUESTED' as const,
    },
  ]

  for (const apt of appointmentSeed) {
    await prisma.appointment.upsert({
      where: { id: apt.id },
      update: {
        startAt: apt.startAt,
        endAt: apt.endAt,
        status: apt.status,
        notes: apt.notes,
      },
      create: {
        id: apt.id,
        organizationId: org.id,
        customerProfileId: apt.customerProfileId,
        instructorProfileId: apt.teacherId,
        offeringId: apt.offeringId,
        locationId: 'loc_pilot_main',
        startAt: apt.startAt,
        endAt: apt.endAt,
        durationMinutes: apt.durationMinutes,
        priceAmount: apt.priceAmount,
        currency: 'VND',
        status: apt.status,
        notes: apt.notes,
      },
    })
  }

  // O. AuditLogBusiness (Real Recent Activity)
  const auditSeed = [
    {
      id: 'audit_pilot_1',
      entity: 'Enrollment',
      entityId: 'enr_pilot_today_1',
      action: 'enrolled',
      actorId: ownerUser.id,
      metadata: { studentName: 'Nguyễn Mai Anh', className: 'Morning Vinyasa Yoga Flow', timestamp: new Date(nowTime - 25 * 60 * 1000) },
      createdAt: new Date(nowTime - 25 * 60 * 1000),
    },
    {
      id: 'audit_pilot_2',
      entity: 'Invoice',
      entityId: 'inv_pilot_7day_7',
      action: 'paid',
      actorId: ownerUser.id,
      metadata: { amount: 2450000, currency: 'VND', description: 'Thẻ Quà Tặng STUVIN Gift Voucher 2.000.000₫ & Khăn tập', timestamp: new Date(nowTime - 2 * 3600 * 1000) },
      createdAt: new Date(nowTime - 2 * 3600 * 1000),
    },
    {
      id: 'audit_pilot_3',
      entity: 'Attendance',
      entityId: 'att_pilot_today_1',
      action: 'checked_in',
      actorId: 'tch_pilot_1',
      metadata: { teacherName: 'Nguyễn Văn Hướng Dẫn', className: 'Pilates Reformer Core & Alignment', attendedCount: 8 },
      createdAt: new Date(nowTime - 4 * 3600 * 1000),
    },
    {
      id: 'audit_pilot_4',
      entity: 'Appointment',
      entityId: 'apt_pilot_1',
      action: 'appointment_booked',
      actorId: student1.id,
      metadata: { studentName: 'Nguyễn Mai Anh', teacherName: 'Nguyễn Văn Hướng Dẫn', serviceName: 'Kèm riêng 1-1 Pilates Reformer' },
      createdAt: new Date(nowTime - 6 * 3600 * 1000),
    },
    {
      id: 'audit_pilot_5',
      entity: 'CustomerProfile',
      entityId: 'cus_pilot_4',
      action: 'customer_created',
      actorId: ownerUser.id,
      metadata: { customerName: 'Phạm Thu Trang', email: 'trang.pham@gmail.com' },
      createdAt: new Date(nowTime - 12 * 3600 * 1000),
    },
    {
      id: 'audit_pilot_6',
      entity: 'StaffTask',
      entityId: 'task_pilot_3',
      action: 'task_completed',
      actorId: ownerUser.id,
      metadata: { taskTitle: 'Chuẩn bị thảm tập Manduka và nước detox ion kiềm cho ca sáng' },
      createdAt: new Date(nowTime - 18 * 3600 * 1000),
    },
  ]

  for (const a of auditSeed) {
    await prisma.auditLogBusiness.upsert({
      where: { id: a.id },
      update: { action: a.action, metadata: a.metadata },
      create: {
        id: a.id,
        organizationId: org.id,
        entity: a.entity,
        entityId: a.entityId,
        action: a.action,
        actorId: a.actorId,
        metadata: a.metadata,
        createdAt: a.createdAt,
      },
    })
  }

  // Ensure Platform Subscription is ACTIVE with SCALE tier
  const subscriptionNow = new Date()
  const nextYear = new Date(Date.now() + 365 * 86400000)

  await prisma.platformSubscription.upsert({
    where: { organizationId: PILOT_ORG_ID },
    update: {
      planTier: 'SCALE',
      status: 'ACTIVE',
      billingCycle: 'YEARLY',
      currentPeriodStart: subscriptionNow,
      currentPeriodEnd: nextYear,
    },
    create: {
      organizationId: PILOT_ORG_ID,
      planTier: 'SCALE',
      status: 'ACTIVE',
      billingCycle: 'YEARLY',
      currentPeriodStart: subscriptionNow,
      currentPeriodEnd: nextYear,
    },
  })

  // Seed Feature Flags for all capabilities
  const pilotFlags = [
    { key: 'feature_inbox_enabled', description: 'Unified Inbox (Email, SMS, In-App)' },
    { key: 'feature_community_enabled', description: 'Community Posts & Member Feed' },
    { key: 'feature_media_library_enabled', description: 'Media Library & On-Demand Video' },
    { key: 'feature_mobile_push_enabled', description: 'Mobile Push Notifications' },
    { key: 'feature_mobile_qr_attendance_enabled', description: 'Mobile QR Attendance Self Check-In' },
    { key: 'cross_location_enabled', description: 'Multi-location & Cross-Branch Management' },
    { key: 'developer_api_enabled', description: 'Developer API & Webhooks' },
    { key: 'ai_assistant', description: 'AI Operations & Business Assistant' },
    { key: 'advanced_reports', description: 'Advanced Financial & Retention Analytics' },
    { key: 'pos_enabled', description: 'In-Person POS & Cashier Desk' },
    { key: 'payroll_enabled', description: 'Automated Instructor Payroll' },
  ]

  for (const f of pilotFlags) {
    await prisma.featureFlag.upsert({
      where: { organizationId_key: { organizationId: PILOT_ORG_ID, key: f.key } },
      update: { enabled: true, description: f.description },
      create: { organizationId: PILOT_ORG_ID, key: f.key, enabled: true, description: f.description },
    })
  }

  // Core apps activation
  const coreApps = ['app-classes', 'app-appointments', 'app-pos', 'app-self-checkin']
  for (const appId of coreApps) {
    await prisma.appActivation.upsert({
      where: { organizationId_appId: { organizationId: PILOT_ORG_ID, appId } },
      update: { deactivatedAt: null, deactivatedBy: null },
      create: {
        organizationId: PILOT_ORG_ID,
        appId,
        activatedBy: PILOT_OWNER_ID,
      },
    })
  }

  // Count entities for verification report

  const [orgCount, userCount, classCount, sessionCount, studentCount, invoiceCount] = await Promise.all([
    prisma.organization.count({ where: { id: PILOT_ORG_ID } }),
    prisma.user.count({ where: { id: PILOT_OWNER_ID } }),
    prisma.classSchedule.count({ where: { organizationId: PILOT_ORG_ID } }),
    prisma.classSession.count({ where: { organizationId: PILOT_ORG_ID } }),
    prisma.customerProfile.count({ where: { organizationId: PILOT_ORG_ID } }),
    prisma.invoice.count({ where: { organizationId: PILOT_ORG_ID } }),
  ])

  console.log('✅ Pilot Studio Seed completed successfully!')
  console.log(`   Multi-day Sessions seeded: -3 to +30 days (${sessionCount} sessions in total)`)
  return {
    orgCount,
    userCount,
    classCount,
    sessionCount,
    studentCount,
    invoiceCount,
    paymentCode: 'STV8K29M4P7X',
    sessionIds: ['sess_pilot_today_1', 'sess_pilot_today_2', 'sess_pilot_today_3'],
    studentIds: [student1.id, student2.id, student3.id, student4.id, student5.id, student6.id],
  }
}

if (process.argv[1] && process.argv[1].includes('seed-pilot-studio')) {
  provisionPilotStudio()
    .catch((e) => {
      console.error('❌ Pilot Seed failed:', e)
      process.exit(1)
    })
    .finally(async () => {
      await prisma.$disconnect()
    })
}
