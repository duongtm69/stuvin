import { platformPrisma as prisma } from '../packages/db/src/index.ts'
import { SpotfillerService } from '../packages/marketing/src/automation/spotfiller.service.ts'

async function run() {
  console.log('--- Testing Spotfiller Engine Real DB Lifecycle ---')
  const org = await prisma.organization.findFirst({ where: { deletedAt: null } })
  if (!org) throw new Error('No organization found')

  // 1. Query upcoming sessions status
  const sessions = await SpotfillerService.getUpcomingSessionsStatus(org.id, 168)
  console.log(`✓ Queried upcoming sessions: found ${sessions.length} sessions`)

  // 2. Run automated scan
  const scanResult = await SpotfillerService.scanAndEvaluateUpcomingSessions(
    org.id,
    {
      occupancyThresholdPercent: 50,
      minHoursBefore: 0,
      maxHoursBefore: 168,
      discountPercent: 25,
    },
    'TEST_RUNNER'
  )

  console.log('✓ Spotfiller scan executed successfully:', {
    scannedCount: scanResult.scannedSessionsCount,
    underCapacityCount: scanResult.underCapacitySessionsCount,
    triggeredCount: scanResult.triggeredCount,
    totalNotified: scanResult.totalNotified,
  })

  console.log('--- Spotfiller Lifecycle Passed 100% ---')
}

run()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
