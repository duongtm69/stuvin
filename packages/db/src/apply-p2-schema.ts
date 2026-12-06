import { prisma } from './index'

async function main() {
  console.log('Applying Platform Admin 2.0 schema additions...')

  const enumVals = [
    'PENDING_ACTIVATION',
    'TRIAL',
    'GRACE_PERIOD',
    'RESTRICTED',
    'SUSPENDED',
    'CANCELLED',
    'TRIAL_EXPIRED',
    'ARCHIVED',
  ]
  for (const val of enumVals) {
    try {
      await prisma.$executeRawUnsafe(`ALTER TYPE "PlatformSubscriptionStatus" ADD VALUE IF NOT EXISTS '${val}';`)
    } catch (e: unknown) {
      console.log(`Enum val ${val} already exists or error:`, e instanceof Error ? e.message : String(e))
    }
  }

  // 2. User columns
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "users" 
    ADD COLUMN IF NOT EXISTS "disabledAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "disabledReason" TEXT;
  `)

  // 3. Platform Payments
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "platform_payments" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "invoiceId" TEXT NOT NULL REFERENCES "platform_invoices"("id") ON DELETE CASCADE,
      "organizationId" TEXT NOT NULL,
      "amount" DECIMAL(19,4) NOT NULL,
      "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
      "provider" "PlatformPaymentProvider" NOT NULL DEFAULT 'MANUAL',
      "transactionRef" TEXT NOT NULL,
      "paymentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "note" TEXT,
      "receiptUrl" TEXT,
      "recordedBy" TEXT,
      "providerPayload" JSONB,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "platform_payments_provider_transactionRef_key" UNIQUE ("provider", "transactionRef")
    );
  `)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "platform_payments_invoiceId_idx" ON "platform_payments"("invoiceId");`)
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "platform_payments_organizationId_idx" ON "platform_payments"("organizationId");`)

  // 4. Platform Roles & Permissions
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "platform_roles" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "name" TEXT NOT NULL UNIQUE,
      "description" TEXT,
      "isSystem" BOOLEAN NOT NULL DEFAULT false,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "platform_permissions" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "key" TEXT NOT NULL UNIQUE,
      "name" TEXT NOT NULL,
      "category" TEXT NOT NULL,
      "description" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "platform_role_permissions" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "roleId" TEXT NOT NULL REFERENCES "platform_roles"("id") ON DELETE CASCADE,
      "permissionId" TEXT NOT NULL REFERENCES "platform_permissions"("id") ON DELETE CASCADE,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "platform_role_permissions_roleId_permissionId_key" UNIQUE ("roleId", "permissionId")
    );
  `)

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "platform_role_assignments" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "roleId" TEXT NOT NULL REFERENCES "platform_roles"("id") ON DELETE CASCADE,
      "assignedBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "platform_role_assignments_userId_roleId_key" UNIQUE ("userId", "roleId")
    );
  `)

  console.log('✅ Platform Admin 2.0 schema tables and columns applied successfully!')
}

main().catch(console.error).finally(() => prisma.$disconnect())
