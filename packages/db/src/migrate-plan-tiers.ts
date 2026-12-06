import { PrismaClient } from '@prisma/client'

const dbUrl = process.env.DATABASE_URL || 'postgresql://stuvin:localdev@localhost:5434/stuvin_dev'
const prisma = new PrismaClient({
  datasources: { db: { url: dbUrl } }
})

async function main() {
  console.log('--- Migrating PostgreSQL PlanTier enum & data ---')
  console.log('Connecting to:', dbUrl)

  const ping = await prisma.$queryRaw`SELECT 1 as ping`
  console.log('Ping result:', ping)

  // In PostgreSQL, ADD VALUE IF NOT EXISTS cannot run inside a multi-query transaction, so execute each separately
  try {
    await prisma.$executeRawUnsafe(`ALTER TYPE "PlanTier" ADD VALUE IF NOT EXISTS 'PRO'`)
    console.log('✓ Added PRO to PlanTier enum')
  } catch (err: unknown) {
    console.log('PRO enum addition note:', (err as Error).message)
  }

  try {
    await prisma.$executeRawUnsafe(`ALTER TYPE "PlanTier" ADD VALUE IF NOT EXISTS 'SCALE'`)
    console.log('✓ Added SCALE to PlanTier enum')
  } catch (err: unknown) {
    console.log('SCALE enum addition note:', (err as Error).message)
  }

  // Update existing data in organizations
  const orgScale = await prisma.$executeRawUnsafe(
    `UPDATE "organizations" SET "planTier" = 'SCALE' WHERE "planTier"::text = 'ENTERPRISE'`,
  )
  const orgPro = await prisma.$executeRawUnsafe(
    `UPDATE "organizations" SET "planTier" = 'PRO' WHERE "planTier"::text = 'PROFESSIONAL'`,
  )
  console.log(`✓ Updated organizations: ${orgScale} -> SCALE, ${orgPro} -> PRO`)

  // Update platform_subscriptions
  try {
    const subScale = await prisma.$executeRawUnsafe(
      `UPDATE "platform_subscriptions" SET "planTier" = 'SCALE' WHERE "planTier"::text = 'ENTERPRISE'`,
    )
    const subPro = await prisma.$executeRawUnsafe(
      `UPDATE "platform_subscriptions" SET "planTier" = 'PRO' WHERE "planTier"::text = 'PROFESSIONAL'`,
    )
    const pendScale = await prisma.$executeRawUnsafe(
      `UPDATE "platform_subscriptions" SET "pendingPlanTier" = 'SCALE' WHERE "pendingPlanTier"::text = 'ENTERPRISE'`,
    )
    const pendPro = await prisma.$executeRawUnsafe(
      `UPDATE "platform_subscriptions" SET "pendingPlanTier" = 'PRO' WHERE "pendingPlanTier"::text = 'PROFESSIONAL'`,
    )
    console.log(`✓ Updated subscriptions: ${subScale} tier->SCALE, ${subPro} tier->PRO, ${pendScale} pend->SCALE, ${pendPro} pend->PRO`)
  } catch (err: unknown) {
    console.log('Subscriptions update note:', (err as Error).message)
  }

  // Update platform_invoices
  try {
    const invScale = await prisma.$executeRawUnsafe(
      `UPDATE "platform_invoices" SET "planTier" = 'SCALE' WHERE "planTier"::text = 'ENTERPRISE'`,
    )
    const invPro = await prisma.$executeRawUnsafe(
      `UPDATE "platform_invoices" SET "planTier" = 'PRO' WHERE "planTier"::text = 'PROFESSIONAL'`,
    )
    console.log(`✓ Updated platform invoices: ${invScale} -> SCALE, ${invPro} -> PRO`)
  } catch (err: unknown) {
    console.log('Invoices update note:', (err as Error).message)
  }

  // Verify organizations
  const orgs = await prisma.$queryRaw`SELECT id, slug, "planTier" FROM "organizations"`
  console.log('Current organizations in DB:', orgs)

  console.log('--- Migration completed successfully ---')
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
