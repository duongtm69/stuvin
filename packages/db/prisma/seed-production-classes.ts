/**
 * packages/db/prisma/seed-production-classes.ts
 *
 * Seeds authentic, production-ready class schedules and customer bookings
 * for Pilot Studio Vietnam (org_pilot_studio_01).
 */

import { prisma } from '../src/index'

async function main() {
  const orgId = 'org_pilot_studio_01'

  console.log('--- Cleaning legacy repetitive test schedules ---')
  const testSchedules = await prisma.classSchedule.findMany({
    where: {
      organizationId: orgId,
      name: { contains: 'Workflow Test Session' },
    },
    select: { id: true },
  })
  const testScheduleIds = testSchedules.map((s) => s.id)

  if (testScheduleIds.length > 0) {
    await prisma.enrollment.deleteMany({
      where: { classScheduleId: { in: testScheduleIds } },
    })
    await prisma.classSchedule.deleteMany({
      where: { id: { in: testScheduleIds } },
    })
    console.log(`Cleaned ${testScheduleIds.length} test schedules.`)
  }

  // Find valid instructors
  const tMaiHuong = await prisma.instructorProfile.findFirst({
    where: { organizationId: orgId, staffProfile: { fullName: { contains: 'Mai Hương' } } },
    include: { staffProfile: true },
  })
  const tSarah = await prisma.instructorProfile.findFirst({
    where: { organizationId: orgId, staffProfile: { fullName: { contains: 'Sarah' } } },
    include: { staffProfile: true },
  })
  const tNam = await prisma.instructorProfile.findFirst({
    where: { organizationId: orgId, staffProfile: { fullName: { contains: 'Hoàng Nam' } } },
    include: { staffProfile: true },
  })
  const tChau = await prisma.instructorProfile.findFirst({
    where: { organizationId: orgId, staffProfile: { fullName: { contains: 'Minh Châu' } } },
    include: { staffProfile: true },
  })

  const teacherMaiHuongId = tMaiHuong?.id || 'ins_pilot_2'
  const teacherSarahId = tSarah?.id || 'ins_org_pilot_studio_01_sarah'
  const teacherNamId = tNam?.id || 'ins_pilot_3'
  const teacherChauId = tChau?.id || 'ins_pilot_4'

  const locationId = 'loc_pilot_main'
  const roomCoreId = 'room_pilot_b' // 8 spots
  const roomReformerId = 'room_org_pilot_studio_01_reformer' // 12 spots
  const roomLotusId = 'room_pilot_a' // 15 spots

  const now = new Date()
  const todayMorning = new Date(now)
  todayMorning.setHours(todayMorning.getHours() + 3)
  todayMorning.setMinutes(0, 0, 0)
  const todayMorningEnd = new Date(todayMorning.getTime() + 60 * 60 * 1000)

  const todayEvening = new Date(now)
  todayEvening.setHours(todayEvening.getHours() + 7)
  todayEvening.setMinutes(0, 0, 0)
  const todayEveningEnd = new Date(todayEvening.getTime() + 60 * 60 * 1000)

  const tomorrowMorning = new Date(now.getTime() + 24 * 60 * 60 * 1000)
  tomorrowMorning.setHours(9, 0, 0, 0)
  const tomorrowMorningEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000)
  tomorrowMorningEnd.setHours(10, 0, 0, 0)

  const tomorrowEvening = new Date(now.getTime() + 24 * 60 * 60 * 1000)
  tomorrowEvening.setHours(18, 30, 0, 0)
  const tomorrowEveningEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000)
  tomorrowEveningEnd.setHours(19, 45, 0, 0)

  const day3Afternoon = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000)
  day3Afternoon.setHours(15, 0, 0, 0)
  const day3AfternoonEnd = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000)
  day3AfternoonEnd.setHours(16, 0, 0, 0)

  const day4Morning = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
  day4Morning.setHours(8, 0, 0, 0)
  const day4MorningEnd = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
  day4MorningEnd.setHours(9, 0, 0, 0)

  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  yesterday.setHours(18, 0, 0, 0)
  const yesterdayEnd = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  yesterdayEnd.setHours(19, 0, 0, 0)

  console.log('--- Seeding authentic production schedules ---')
  const schedulesToSeed = [
    {
      id: 'sched_reformer_foundations_01',
      name: 'Reformer Pilates Foundations & Alignment',
      description: 'Làm quen máy Reformer, tư thế cột sống trung tính (Neutral Spine) và chuỗi động tác Footwork chuẩn kỹ thuật.',
      startAt: todayMorning,
      endAt: todayMorningEnd,
      instructorProfileId: teacherMaiHuongId,
      locationId,
      roomId: roomCoreId,
      maxCapacity: 8,
      enrollmentFeeAmount: 300000,
      enrollmentFeeCurrency: 'VND',
      status: 'SCHEDULED',
    },
    {
      id: 'sched_reformer_advanced_02',
      name: 'Advanced Core & Flow Reformer',
      description: 'Khóa nâng cao tăng cường sức mạnh trọng tâm, chuỗi động tác dây kháng lực và giữ thăng bằng trên carriage.',
      startAt: todayEvening,
      endAt: todayEveningEnd,
      instructorProfileId: teacherSarahId,
      locationId,
      roomId: roomReformerId,
      maxCapacity: 12,
      enrollmentFeeAmount: 350000,
      enrollmentFeeCurrency: 'VND',
      status: 'SCHEDULED',
    },
    {
      id: 'sched_vinyasa_yoga_03',
      name: 'Vinyasa Flow Yoga - Khởi đầu ngày mới',
      description: 'Dòng chuyển động nhịp nhàng kết hợp hơi thở Ujjayi, tăng cường độ dẻo dai và giải tỏa áp lực cột sống.',
      startAt: tomorrowMorning,
      endAt: tomorrowMorningEnd,
      instructorProfileId: teacherNamId,
      locationId,
      roomId: roomLotusId,
      maxCapacity: 15,
      enrollmentFeeAmount: 250000,
      enrollmentFeeCurrency: 'VND',
      status: 'SCHEDULED',
    },
    {
      id: 'sched_sound_healing_04',
      name: 'Yin Yoga & Chuông xoay Tây Tạng (Sound Healing)',
      description: 'Trị liệu phục hồi chuyên sâu, kéo giãn mô liên kết fascia và tĩnh tâm cùng tần số âm thanh chuông xoay.',
      startAt: tomorrowEvening,
      endAt: tomorrowEveningEnd,
      instructorProfileId: teacherChauId,
      locationId,
      roomId: roomLotusId,
      maxCapacity: 15,
      enrollmentFeeAmount: 320000,
      enrollmentFeeCurrency: 'VND',
      status: 'SCHEDULED',
    },
    {
      id: 'sched_mat_pilates_05',
      name: 'Mat Pilates & Foam Roller giãn cơ sâu',
      description: 'Kích hoạt cơ bụng sâu (Transverse Abdominis) và giải tỏa căng cứng lưng hông bằng con lăn Foam Roller.',
      startAt: day3Afternoon,
      endAt: day3AfternoonEnd,
      instructorProfileId: teacherMaiHuongId,
      locationId,
      roomId: roomLotusId,
      maxCapacity: 15,
      enrollmentFeeAmount: 220000,
      enrollmentFeeCurrency: 'VND',
      status: 'SCHEDULED',
    },
    {
      id: 'sched_power_yoga_06',
      name: 'Power Yoga & Calisthenics Core',
      description: 'Thử thách sức mạnh thăng bằng tay (Arm Balances) và sức bền cơ bắp toàn thân với nhịp điệu nhanh.',
      startAt: day4Morning,
      endAt: day4MorningEnd,
      instructorProfileId: teacherNamId,
      locationId,
      roomId: roomLotusId,
      maxCapacity: 15,
      enrollmentFeeAmount: 250000,
      enrollmentFeeCurrency: 'VND',
      status: 'SCHEDULED',
    },
    {
      id: 'sched_past_vinyasa_07',
      name: 'Vinyasa Flow Yoga - Năng lượng cuối tuần',
      description: 'Buổi tập Vinyasa tuần trước đã hoàn thành.',
      startAt: yesterday,
      endAt: yesterdayEnd,
      instructorProfileId: teacherNamId,
      locationId,
      roomId: roomLotusId,
      maxCapacity: 15,
      enrollmentFeeAmount: 250000,
      enrollmentFeeCurrency: 'VND',
      status: 'COMPLETED',
    },
  ]

  for (const s of schedulesToSeed) {
    await prisma.classSchedule.upsert({
      where: { id: s.id },
      update: {
        name: s.name,
        description: s.description,
        startAt: s.startAt,
        endAt: s.endAt,
        instructorProfileId: s.instructorProfileId,
        locationId: s.locationId,
        roomId: s.roomId,
        maxCapacity: s.maxCapacity,
        enrollmentFeeAmount: s.enrollmentFeeAmount,
        enrollmentFeeCurrency: s.enrollmentFeeCurrency,
        status: s.status as any,
      },
      create: {
        id: s.id,
        organizationId: orgId,
        name: s.name,
        description: s.description,
        startAt: s.startAt,
        endAt: s.endAt,
        instructorProfileId: s.instructorProfileId,
        locationId: s.locationId,
        roomId: s.roomId,
        maxCapacity: s.maxCapacity,
        enrollmentFeeAmount: s.enrollmentFeeAmount,
        enrollmentFeeCurrency: s.enrollmentFeeCurrency,
        status: s.status as any,
      },
    })
  }
  console.log('Seeded 7 realistic class schedules.')

  // Seed authentic bookings for duong@stuvin.com
  const duongUser = await prisma.user.findUnique({ where: { email: 'duong@stuvin.com' } })
  if (duongUser) {
    const customer = await prisma.customerProfile.findFirst({
      where: {
        OR: [{ userId: duongUser.id }, { email: duongUser.email }],
        organizationId: orgId,
        deletedAt: null,
      },
    })

    if (customer) {
      console.log('Seeding customer bookings for Duong Trinh...')
      // Delete any previous messy enrollments
      await prisma.enrollment.deleteMany({
        where: {
          customerProfileId: customer.id,
          id: { notIn: ['enr_duong_upcoming_01', 'enr_duong_past_02'] },
        },
      })

      // Booking 1: Upcoming confirmed booking
      await prisma.enrollment.upsert({
        where: { id: 'enr_duong_upcoming_01' },
        update: {
          classScheduleId: 'sched_reformer_foundations_01',
          customerProfileId: customer.id,
          status: 'BOOKED',
          deletedAt: null,
        },
        create: {
          id: 'enr_duong_upcoming_01',
          organizationId: orgId,
          classScheduleId: 'sched_reformer_foundations_01',
          customerProfileId: customer.id,
          status: 'BOOKED',
        },
      })

      // Booking 2: Past completed booking
      await prisma.enrollment.upsert({
        where: { id: 'enr_duong_past_02' },
        update: {
          classScheduleId: 'sched_past_vinyasa_07',
          customerProfileId: customer.id,
          status: 'ATTENDED',
          deletedAt: null,
        },
        create: {
          id: 'enr_duong_past_02',
          organizationId: orgId,
          classScheduleId: 'sched_past_vinyasa_07',
          customerProfileId: customer.id,
          status: 'ATTENDED',
        },
      })
      console.log('Bookings seeded successfully.')
    }
  }

  console.log('--- Production database content standardization complete! ---')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
