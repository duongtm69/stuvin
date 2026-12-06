/**
 * packages/db/src/migrate-dependents-r3-a2.ts
 *
 * Phase 1 Migration: Dependent Domain Canonicalization
 * Migrates real guardian/parent relationships from CustomerStudentRelationship
 * into canonical CustomerRelationship (CustomerProfile <-> CustomerProfile).
 */

import { platformPrisma } from './tenant-client'

async function migrateDependents() {
  console.log('--- Starting R3-A2 Dependent Domain Migration ---')

  // 1. Provision / Ensure canonical CustomerProfile for dependent student stu_pilot_2 (Lê Minh Khôi)
  const minhkhoi = await platformPrisma.customerProfile.upsert({
    where: { id: 'cus_pilot_minhkhoi' },
    update: {
      fullName: 'Lê Minh Khôi',
      organizationId: 'org_pilot_studio_01',
      status: 'ACTIVE',
    },
    create: {
      id: 'cus_pilot_minhkhoi',
      organizationId: 'org_pilot_studio_01',
      code: 'DEP-MINHKHOI',
      fullName: 'Lê Minh Khôi',
      userId: null,
      status: 'ACTIVE',
      locale: 'vi-VN',
      timezone: 'Asia/Ho_Chi_Minh',
    },
  })
  console.log('Provisioned dependent CustomerProfile:', minhkhoi.id, minhkhoi.fullName)

  // 2. Update stu_pilot_2 to point to its own canonical CustomerProfile
  await platformPrisma.student.update({
    where: { id: 'stu_pilot_2' },
    data: {
      customerProfileId: minhkhoi.id,
      fullName: 'Lê Minh Khôi',
    },
  })
  console.log('Updated stu_pilot_2 customerProfileId ->', minhkhoi.id)

  // 3. Update related enrollment for stu_pilot_2
  const updatedEnr = await platformPrisma.enrollment.updateMany({
    where: { studentId: 'stu_pilot_2' },
    data: { customerProfileId: minhkhoi.id },
  })
  console.log('Updated enrollments for stu_pilot_2:', updatedEnr.count)

  // 4. Update related invoices for stu_pilot_2
  const updatedInv = await platformPrisma.invoice.updateMany({
    where: { studentId: 'stu_pilot_2' },
    data: {
      customerProfileId: minhkhoi.id,
    },
  })
  console.log('Updated invoices for stu_pilot_2:', updatedInv.count)

  // 5. Populate customer_relationships
  const relationshipsToMigrate = [
    {
      id: 'csr_pilot_guardian_1',
      organizationId: 'org_pilot_studio_01',
      customerId: 'cus_pilot_guardian',
      relatedCustomerId: minhkhoi.id,
      relationshipType: 'GUARDIAN' as const,
      isPrimaryContact: true,
      isEmergencyContact: false,
      isFinancialContact: true,
      status: 'ACTIVE' as const,
    },
    {
      id: 'csr_pilot_ended_1',
      organizationId: 'org_pilot_studio_01',
      customerId: 'cus_pilot_old_guardian',
      relatedCustomerId: minhkhoi.id,
      relationshipType: 'OTHER' as const,
      isPrimaryContact: false,
      isEmergencyContact: false,
      isFinancialContact: false,
      status: 'ENDED' as const,
    },
    {
      id: 'rel_e2e_guardian_sarah',
      organizationId: 'org_e2e_studio1',
      customerId: 'cust_e2e_guardian_mom',
      relatedCustomerId: 'cust_e2e_sarah',
      relationshipType: 'GUARDIAN' as const,
      isPrimaryContact: true,
      isEmergencyContact: false,
      isFinancialContact: true,
      status: 'ACTIVE' as const,
    },
    {
      id: 'cmtkus5q3000gi18xxxf90u72',
      organizationId: 'org_rel_a',
      customerId: 'cmtkus5q1000ei18xbizs1qdt',
      relatedCustomerId: 'cmtpg9p56002oi1bwt40wmyxv',
      relationshipType: 'PARENT' as const,
      isPrimaryContact: false,
      isEmergencyContact: true,
      isFinancialContact: false,
      status: 'ACTIVE' as const,
    },
  ]

  for (const rel of relationshipsToMigrate) {
    const upserted = await platformPrisma.customerRelationship.upsert({
      where: {
        organizationId_customerId_relatedCustomerId_relationshipType: {
          organizationId: rel.organizationId,
          customerId: rel.customerId,
          relatedCustomerId: rel.relatedCustomerId,
          relationshipType: rel.relationshipType,
        },
      },
      update: {
        isPrimaryContact: rel.isPrimaryContact,
        isEmergencyContact: rel.isEmergencyContact,
        isFinancialContact: rel.isFinancialContact,
        status: rel.status,
      },
      create: {
        id: rel.id,
        organizationId: rel.organizationId,
        customerId: rel.customerId,
        relatedCustomerId: rel.relatedCustomerId,
        relationshipType: rel.relationshipType,
        isPrimaryContact: rel.isPrimaryContact,
        isEmergencyContact: rel.isEmergencyContact,
        isFinancialContact: rel.isFinancialContact,
        status: rel.status,
      },
    })
    console.log(`Migrated CustomerRelationship: ${upserted.id} (${upserted.relationshipType}) customer=${upserted.customerId} -> related=${upserted.relatedCustomerId}`)
  }

  const totalMigrated = await platformPrisma.customerRelationship.count()
  console.log(`Total canonical customer_relationships: ${totalMigrated}`)
  console.log('--- Migration Complete ---')
}

migrateDependents()
  .catch((err) => {
    console.error('Migration failed:', err)
    process.exit(1)
  })
  .finally(() => process.exit(0))
