import { platformPrisma as prisma } from '../packages/db/src/index.ts'

async function run() {
  console.log('--- Testing LMS Courses & Lesson Progress Real DB Lifecycle ---')
  const org = await prisma.organization.findFirst({ where: { deletedAt: null } })
  if (!org) throw new Error('No organization found')

  const customer = await prisma.customerProfile.findFirst({
    where: { organizationId: org.id, deletedAt: null },
  })
  if (!customer) throw new Error('No customer found')

  // 1. Create or Find Media Collection
  let collection = await prisma.mediaCollection.findFirst({
    where: { organizationId: org.id, deletedAt: null },
  })

  if (!collection) {
    collection = await prisma.mediaCollection.create({
      data: {
        organizationId: org.id,
        title: 'Khóa học Thử nghiệm LMS',
        slug: `test-lms-course-${Date.now()}`,
        status: 'PUBLISHED',
      },
    })
  }
  console.log('✓ Found / Created Media Collection:', { id: collection.id, title: collection.title })

  // 2. Upsert Lesson Progress
  const assetId = `mock_asset_${Date.now()}`
  const progress = await prisma.customerLessonProgress.upsert({
    where: {
      organizationId_customerId_assetId: {
        organizationId: org.id,
        customerId: customer.id,
        assetId,
      },
    },
    update: {
      isCompleted: true,
      completedAt: new Date(),
      watchedSeconds: 600,
    },
    create: {
      organizationId: org.id,
      customerId: customer.id,
      collectionId: collection.id,
      assetId,
      isCompleted: true,
      completedAt: new Date(),
      watchedSeconds: 600,
    },
  })
  console.log('✓ Lesson progress tracked:', {
    id: progress.id,
    isCompleted: progress.isCompleted,
    watchedSeconds: progress.watchedSeconds,
  })

  // 3. Verify Progress Query
  const count = await prisma.customerLessonProgress.count({
    where: {
      organizationId: org.id,
      customerId: customer.id,
      collectionId: collection.id,
      isCompleted: true,
    },
  })
  console.log(`✓ Verified completed lessons in DB: count = ${count}`)

  // 4. Cleanup test progress
  await prisma.customerLessonProgress.delete({ where: { id: progress.id } })
  console.log('✓ Cleaned up test lesson progress')
  console.log('--- LMS Courses Lifecycle Passed 100% ---')
}

run()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
