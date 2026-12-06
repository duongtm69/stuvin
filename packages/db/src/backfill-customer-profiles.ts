/**
 * packages/db/src/backfill-customer-profiles.ts
 *
 * Deterministic Backfill Script for Phase 2.2 Customer CRM Foundation.
 * Iterates tenant-by-tenant through all existing Student records and provisions
 * a 1:1 CustomerProfile, setting Student.customerProfileId.
 */

import { PrismaClient, type Student } from '@prisma/client'

const prisma = new PrismaClient()

export async function backfillCustomerProfiles(targetOrgId?: string) {
  console.log('🔄 Starting deterministic CustomerProfile backfill...\n')
  const BATCH_SIZE = 100
  let backfilledCount = 0

  let hasMore = true
  let cursorId: string | undefined = undefined

  const whereClause = targetOrgId ? { customerProfileId: null, organizationId: targetOrgId } : { customerProfileId: null }

  while (hasMore) {
    const unbridgedStudents: Student[] = await prisma.student.findMany({
      where: whereClause,
      take: BATCH_SIZE,
      skip: cursorId ? 1 : 0,
      cursor: cursorId ? { id: cursorId } : undefined,
      orderBy: { id: 'asc' },
    })

    if (unbridgedStudents.length === 0) {
      hasMore = false
      break
    }

    console.log(`Processing batch of ${unbridgedStudents.length} unbridged Student records...`)
    cursorId = unbridgedStudents[unbridgedStudents.length - 1]?.id

    for (const student of unbridgedStudents) {
      try {
        await prisma.$transaction(async (tx) => {
          // Double-check inside transaction for concurrent rerun safety
          const currentStudent = await tx.student.findUnique({ where: { id: student.id } })
          if (currentStudent?.customerProfileId) return

          const customer = await tx.customerProfile.create({
            data: {
              organizationId: student.organizationId,
              code: `STUDENT:${student.id}`,
              fullName: student.fullName,
              email: student.email,
              phone: student.phone,
              dateOfBirth: student.dateOfBirth,
              gender: student.gender,
              avatarUrl: student.avatarUrl,
              status: student.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
            },
          })

          await tx.student.update({
            where: { id: student.id },
            data: { customerProfileId: customer.id },
          })

          // Provision SELF relationship record
          await tx.customerStudentRelationship.create({
            data: {
              organizationId: student.organizationId,
              customerId: customer.id,
              studentId: student.id,
              relationshipType: 'SELF',
              isPrimaryContact: true,
              isFinancialContact: true,
            },
          })
        })
        backfilledCount++
      } catch (err: unknown) {
        if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === 'P2002') {
          // Concurrent runner likely inserted it already. Read existing to ensure safety.
          const existingProfile = await prisma.student.findUnique({
            where: { id: student.id },
            select: { customerProfileId: true }
          })
          if (existingProfile?.customerProfileId) {
            console.log(`Concurrent backfill detected for student ${student.id}, safely skipping.`)
            continue
          }
        }
        console.warn(`⚠️ Skipped backfilling student ${student.id} due to conflict or error:`, err)
      }
    }
  }

  // Verification Step 1: Confirm 0 unbridged students remain
  const remainingUnbridged = await prisma.student.count({
    where: whereClause,
  })

  if (remainingUnbridged > 0) {
    throw new Error(`❌ Backfill verification failed: ${remainingUnbridged} unbridged students remain.`)
  }

  const mismatchedPointers: { id: string }[] = targetOrgId ? await prisma.$queryRaw`
    SELECT s.id 
    FROM "students" s
    LEFT JOIN "customer_student_relationships" csr 
      ON s.id = csr."studentId" 
      AND csr."relationshipType" = 'SELF' 
      AND csr.status = 'ACTIVE'
      AND s."organizationId" = csr."organizationId"
    WHERE (s."customerProfileId" IS DISTINCT FROM csr."customerId" OR csr."customerId" IS NULL)
      AND s."organizationId" = ${targetOrgId};
  ` : await prisma.$queryRaw`
    SELECT s.id 
    FROM "students" s
    LEFT JOIN "customer_student_relationships" csr 
      ON s.id = csr."studentId" 
      AND csr."relationshipType" = 'SELF' 
      AND csr.status = 'ACTIVE'
      AND s."organizationId" = csr."organizationId"
    WHERE s."customerProfileId" IS DISTINCT FROM csr."customerId" 
       OR csr."customerId" IS NULL;
  `
  
  if (Array.isArray(mismatchedPointers) && mismatchedPointers.length > 0) {
    throw new Error(`❌ Backfill verification failed: Found ${mismatchedPointers.length} mismatch between pointer and SELF relationship.`)
  }

  console.log(`\n✅ Deterministic CustomerProfile backfill complete: ${backfilledCount} records bridged cleanly!`)
}

// Execute script if run directly
if (process.argv[1]?.endsWith('backfill-customer-profiles.ts')) {
  backfillCustomerProfiles()
    .catch((e) => {
      console.error('❌ Backfill script failed:', e)
      process.exit(1)
    })
    .finally(async () => {
      await prisma.$disconnect()
    })
}
