import { PrismaClient } from '@prisma/client'
import { platformPrisma } from './tenant-client'

export interface BackfillSummary {
  students: {
    total: number
    alreadyLinked: number
    relationshipLinked: number
    provisionedCanonical: number
    provisionedDependent: number
    quarantinedCollisions: number
  }
  domainBackfill: {
    enrollments: { total: number; updated: number; remainingNull: number }
    attendanceRecords: { total: number; updated: number; remainingNull: number; orphans: string[] }
    classReviews: { total: number; updated: number; remainingNull: number }
    invoices: { total: number; updated: number; remainingNull: number; orphans: string[] }
    appointments: { total: number; updated: number; remainingNull: number }
    staffTasks: { total: number; updated: number; remainingNull: number }
    paymentPlans: { total: number; updated: number; remainingNull: number; orphans: string[] }
    tuitionLedgerEntries: { total: number; updated: number; remainingNull: number; orphans: string[] }
    notifications: { total: number; updated: number; remainingNull: number; orphans: string[] }
  }
  quarantinedDetails: Array<{
    studentId: string
    studentName: string
    organizationId: string
    reason: string
  }>
  invariantsPassed: boolean
}

export async function runCustomerBackfill(
  prisma: PrismaClient = platformPrisma
): Promise<BackfillSummary> {
  const summary: BackfillSummary = {
    students: {
      total: 0,
      alreadyLinked: 0,
      relationshipLinked: 0,
      provisionedCanonical: 0,
      provisionedDependent: 0,
      quarantinedCollisions: 0,
    },
    domainBackfill: {
      enrollments: { total: 0, updated: 0, remainingNull: 0 },
      attendanceRecords: { total: 0, updated: 0, remainingNull: 0, orphans: [] },
      classReviews: { total: 0, updated: 0, remainingNull: 0 },
      invoices: { total: 0, updated: 0, remainingNull: 0, orphans: [] },
      appointments: { total: 0, updated: 0, remainingNull: 0 },
      staffTasks: { total: 0, updated: 0, remainingNull: 0 },
      paymentPlans: { total: 0, updated: 0, remainingNull: 0, orphans: [] },
      tuitionLedgerEntries: { total: 0, updated: 0, remainingNull: 0, orphans: [] },
      notifications: { total: 0, updated: 0, remainingNull: 0, orphans: [] },
    },
    quarantinedDetails: [],
    invariantsPassed: true,
  }

  // -------------------------------------------------------------
  // Phase A: Student to CustomerProfile Mapping & Provisioning
  // -------------------------------------------------------------
  const allStudents = await prisma.student.findMany({
    orderBy: { createdAt: 'asc' },
  })
  summary.students.total = allStudents.length

  const allCustomers = await prisma.customerProfile.findMany()
  const customerById = new Map(allCustomers.map((c) => [c.id, c]))

  const allRelationships = await prisma.customerStudentRelationship.findMany()

  // Track map of studentId -> customerProfileId
  const studentToCustomer = new Map<string, string>()

  for (const student of allStudents) {
    // Case 1: Already has direct customerProfileId
    if (student.customerProfileId) {
      const cust = customerById.get(student.customerProfileId)
      if (cust && cust.organizationId === student.organizationId) {
        summary.students.alreadyLinked++
        studentToCustomer.set(student.id, student.customerProfileId)
        continue
      } else {
        throw new Error(
          `Tenant violation or invalid link for student ${student.id}: profile ${student.customerProfileId}`
        )
      }
    }

    // Case 2: Relationship check (SELF)
    const selfRel = allRelationships.find(
      (r) =>
        r.studentId === student.id &&
        r.relationshipType === 'SELF' &&
        r.organizationId === student.organizationId
    )
    if (selfRel) {
      const relCust = customerById.get(selfRel.customerId)
      if (relCust && relCust.organizationId === student.organizationId) {
        await prisma.student.update({
          where: { id: student.id },
          data: { customerProfileId: relCust.id },
        })
        summary.students.relationshipLinked++
        studentToCustomer.set(student.id, relCust.id)
        continue
      }
    }

    // Case 4: Dependent relationship check (PARENT / GUARDIAN)
    const depRel = allRelationships.find(
      (r) =>
        r.studentId === student.id &&
        (r.relationshipType === 'PARENT' || r.relationshipType === 'GUARDIAN') &&
        r.organizationId === student.organizationId
    )

    // Case 5: Ambiguity / Quarantine check
    // If student has phone/email matching a different CustomerProfile in the same organization
    let isColliding = false
    if (student.phone) {
      const collidingCust = allCustomers.find(
        (c) =>
          c.organizationId === student.organizationId &&
          c.phone === student.phone &&
          c.fullName.toLowerCase().trim() !== student.fullName.toLowerCase().trim()
      )
      if (collidingCust) {
        isColliding = true
        summary.students.quarantinedCollisions++
        summary.quarantinedDetails.push({
          studentId: student.id,
          studentName: student.fullName,
          organizationId: student.organizationId,
          reason: `Phone ${student.phone} collides with CustomerProfile ${collidingCust.id} (${collidingCust.fullName})`,
        })
      }
    }

    // Provision new CustomerProfile
    const profileCode = depRel
      ? `DEP-${student.id.slice(-6).toUpperCase()}`
      : `CUST-${student.id.slice(-6).toUpperCase()}`

    const newProfile = await prisma.customerProfile.create({
      data: {
        organizationId: student.organizationId,
        fullName: student.fullName,
        code: profileCode,
        phone: isColliding ? null : student.phone, // Quarantine phone collision
        email: student.email,
        dateOfBirth: student.dateOfBirth,
        gender: student.gender,
        avatarUrl: student.avatarUrl,
        status: student.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      },
    })
    customerById.set(newProfile.id, newProfile)

    // Update student with newly provisioned customerProfileId
    await prisma.student.update({
      where: { id: student.id },
      data: { customerProfileId: newProfile.id },
    })

    // Establish SELF relationship for the newly provisioned participant
    await prisma.customerStudentRelationship.create({
      data: {
        organizationId: student.organizationId,
        customerId: newProfile.id,
        studentId: student.id,
        relationshipType: 'SELF',
        isPrimaryContact: !depRel,
        isEmergencyContact: false,
        isFinancialContact: !depRel,
        status: 'ACTIVE',
      },
    })

    if (depRel) {
      summary.students.provisionedDependent++
    } else {
      summary.students.provisionedCanonical++
    }

    studentToCustomer.set(student.id, newProfile.id)
  }

  // -------------------------------------------------------------
  // Phase B: Domain Record Backfill (customerProfileId)
  // -------------------------------------------------------------

  // 1. Enrollments
  const enrollments = await prisma.enrollment.findMany()
  summary.domainBackfill.enrollments.total = enrollments.length
  for (const enr of enrollments) {
    if (!enr.customerProfileId) {
      const custId = studentToCustomer.get(enr.studentId)
      if (custId) {
        await prisma.enrollment.update({
          where: { id: enr.id },
          data: { customerProfileId: custId },
        })
        summary.domainBackfill.enrollments.updated++
      } else {
        summary.domainBackfill.enrollments.remainingNull++
      }
    }
  }

  // 2. Attendance Records
  const attendanceRecords = await prisma.attendanceRecord.findMany()
  summary.domainBackfill.attendanceRecords.total = attendanceRecords.length
  for (const att of attendanceRecords) {
    if (!att.customerProfileId) {
      const custId = studentToCustomer.get(att.studentId)
      if (custId) {
        await prisma.attendanceRecord.update({
          where: { id: att.id },
          data: { customerProfileId: custId },
        })
        summary.domainBackfill.attendanceRecords.updated++
      } else {
        summary.domainBackfill.attendanceRecords.remainingNull++
        summary.domainBackfill.attendanceRecords.orphans.push(
          `id: ${att.id}, studentId: ${att.studentId}, org: ${att.organizationId}`
        )
      }
    }
  }

  // 3. Class Reviews
  const reviews = await prisma.classReview.findMany()
  summary.domainBackfill.classReviews.total = reviews.length
  for (const rev of reviews) {
    if (!rev.customerProfileId) {
      const custId = studentToCustomer.get(rev.studentId)
      if (custId) {
        await prisma.classReview.update({
          where: { id: rev.id },
          data: { customerProfileId: custId },
        })
        summary.domainBackfill.classReviews.updated++
      } else {
        summary.domainBackfill.classReviews.remainingNull++
      }
    }
  }

  // 4. Invoices
  const invoices = await prisma.invoice.findMany()
  summary.domainBackfill.invoices.total = invoices.length
  for (const inv of invoices) {
    if (!inv.customerProfileId) {
      let custId = studentToCustomer.get(inv.studentId)
      if (!custId && customerById.has(inv.studentId)) {
        // Handle walk-in case where studentId stored customerProfileId
        custId = inv.studentId
      }

      if (custId) {
        await prisma.invoice.update({
          where: { id: inv.id },
          data: { customerProfileId: custId },
        })
        summary.domainBackfill.invoices.updated++
      } else {
        summary.domainBackfill.invoices.remainingNull++
        summary.domainBackfill.invoices.orphans.push(
          `id: ${inv.id}, studentId: ${inv.studentId}, org: ${inv.organizationId}`
        )
      }
    }
  }

  // 5. Appointments
  const appointments = await prisma.appointment.findMany()
  summary.domainBackfill.appointments.total = appointments.length
  for (const apt of appointments) {
    if (!apt.customerProfileId) {
      let custId: string | undefined
      if (apt.customerId && customerById.has(apt.customerId)) {
        custId = apt.customerId
      } else if (apt.studentId) {
        custId = studentToCustomer.get(apt.studentId)
      }

      if (custId) {
        await prisma.appointment.update({
          where: { id: apt.id },
          data: { customerProfileId: custId },
        })
        summary.domainBackfill.appointments.updated++
      } else {
        summary.domainBackfill.appointments.remainingNull++
      }
    }
  }

  // 6. Staff Tasks
  const staffTasks = await prisma.staffTask.findMany()
  summary.domainBackfill.staffTasks.total = staffTasks.length
  for (const task of staffTasks) {
    if (!task.customerProfileId && task.studentId) {
      const custId = studentToCustomer.get(task.studentId)
      if (custId) {
        await prisma.staffTask.update({
          where: { id: task.id },
          data: { customerProfileId: custId },
        })
        summary.domainBackfill.staffTasks.updated++
      } else {
        summary.domainBackfill.staffTasks.remainingNull++
      }
    }
  }

  // 7. Payment Plans
  const paymentPlans = await prisma.paymentPlan.findMany()
  summary.domainBackfill.paymentPlans.total = paymentPlans.length
  for (const plan of paymentPlans) {
    if (!plan.customerProfileId) {
      let custId: string | undefined
      if (plan.customerId && customerById.has(plan.customerId)) {
        custId = plan.customerId
      } else if (plan.studentId) {
        custId = studentToCustomer.get(plan.studentId)
        if (!custId && customerById.has(plan.studentId)) {
          custId = plan.studentId
        }
      }

      if (custId) {
        await prisma.paymentPlan.update({
          where: { id: plan.id },
          data: { customerProfileId: custId },
        })
        summary.domainBackfill.paymentPlans.updated++
      } else {
        summary.domainBackfill.paymentPlans.remainingNull++
        summary.domainBackfill.paymentPlans.orphans.push(
          `id: ${plan.id}, studentId: ${plan.studentId}, org: ${plan.organizationId}`
        )
      }
    }
  }

  // 8. Tuition Ledger Entries
  const ledgerEntries = await prisma.tuitionLedgerEntry.findMany()
  summary.domainBackfill.tuitionLedgerEntries.total = ledgerEntries.length
  for (const entry of ledgerEntries) {
    if (!entry.customerProfileId) {
      let custId: string | undefined
      if (entry.customerId && customerById.has(entry.customerId)) {
        custId = entry.customerId
      } else if (entry.studentId) {
        custId = studentToCustomer.get(entry.studentId)
        if (!custId && customerById.has(entry.studentId)) {
          custId = entry.studentId
        }
      }

      if (custId) {
        await prisma.tuitionLedgerEntry.update({
          where: { id: entry.id },
          data: { customerProfileId: custId },
        })
        summary.domainBackfill.tuitionLedgerEntries.updated++
      } else {
        summary.domainBackfill.tuitionLedgerEntries.remainingNull++
        summary.domainBackfill.tuitionLedgerEntries.orphans.push(
          `id: ${entry.id}, studentId: ${entry.studentId}, org: ${entry.organizationId}`
        )
      }
    }
  }

  // 9. Notifications
  const notifications = await prisma.notification.findMany({
    where: { recipientStudentId: { not: null } },
  })
  summary.domainBackfill.notifications.total = notifications.length
  for (const notif of notifications) {
    if (!notif.recipientCustomerProfileId && notif.recipientStudentId) {
      const custId = studentToCustomer.get(notif.recipientStudentId)
      if (custId) {
        await prisma.notification.update({
          where: { id: notif.id },
          data: { recipientCustomerProfileId: custId },
        })
        summary.domainBackfill.notifications.updated++
      } else {
        summary.domainBackfill.notifications.remainingNull++
        summary.domainBackfill.notifications.orphans.push(
          `id: ${notif.id}, recipientStudentId: ${notif.recipientStudentId}, org: ${notif.organizationId}`
        )
      }
    }
  }

  // -------------------------------------------------------------
  // Phase C: Multi-Tenant Invariant Proof
  // -------------------------------------------------------------
  // Verify that NO student is linked to a customerProfile from another organization
  const verifiedStudents = await prisma.student.findMany({
    where: { customerProfileId: { not: null } },
    select: {
      id: true,
      organizationId: true,
      customerProfile: { select: { organizationId: true } },
    },
  })

  for (const s of verifiedStudents) {
    if (s.customerProfile && s.customerProfile.organizationId !== s.organizationId) {
      summary.invariantsPassed = false
      throw new Error(
        `FATAL: Cross-tenant link detected! Student ${s.id} (org: ${s.organizationId}) linked to Profile with org: ${s.customerProfile.organizationId}`
      )
    }
  }

  return summary
}

// Direct execution entrypoint
if (require.main === module || process.argv[1]?.endsWith('backfill-customer-profile.ts')) {
  console.log('--- Starting Gate R3-A1 Customer Backfill Engine ---')
  runCustomerBackfill()
    .then((res) => {
      console.log('=== Backfill Complete ===')
      console.log(JSON.stringify(res, null, 2))
      process.exit(0)
    })
    .catch((err) => {
      console.error('Backfill failed:', err)
      process.exit(1)
    })
}
