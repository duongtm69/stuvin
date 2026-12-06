/**
 * apps/web/lib/onboarding-completion.ts
 *
 * STUVIN P1.3-D — Onboarding Completion Engine
 */
import { prisma, withTenantContext } from '@stuvin/db'

export interface OnboardingStatusResult {
  isCompleted: boolean
  completionPercentage: number
  steps: {
    organization: boolean
    location: boolean
    room: boolean
    staff: boolean
    class: boolean
    customer: boolean
    membership: boolean
    payment: boolean
  }
}

export async function calculateOnboardingCompletion(
  organizationId: string,
): Promise<OnboardingStatusResult> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
  })

  if (!org) {
    return {
      isCompleted: false,
      completionPercentage: 0,
      steps: {
        organization: false,
        location: false,
        room: false,
        staff: false,
        class: false,
        customer: false,
        membership: false,
        payment: false,
      },
    }
  }

  // 1. Organization profile
  const hasOrg = !!(org.name && org.slug)

  // 2. Location
  const locCount = await prisma.location.count({ where: { organizationId } })
  const hasLocation = locCount > 0

  // 3. Room
  const roomCount = await prisma.room.count({ where: { organizationId } })
  const hasRoom = roomCount > 0

  // 4. Staff
  const staffCount = await prisma.staffProfile.count({ where: { organizationId } })
  const hasStaff = staffCount > 0

  // 5. Class / Offering
  const classCount = await prisma.offering.count({ where: { organizationId } })
  const hasClass = classCount > 0

  // 6. Customer
  const custCount = await prisma.customerProfile.count({ where: { organizationId } })
  const hasCustomer = custCount > 0

  // 7. Membership / Entitlement
  const memCount = await prisma.offering.count({
    where: { organizationId, type: { in: ['MEMBERSHIP', 'CREDIT_PACK', 'FAMILY_MEMBERSHIP', 'CORPORATE_MEMBERSHIP'] } },
  })
  const hasMembership = memCount > 0

  // 8. Payment Setup
  const hasPayment = true // VietQR / cash standard

  const stepList = [
    hasOrg,
    hasLocation,
    hasRoom,
    hasStaff,
    hasClass,
    hasCustomer,
    hasMembership,
    hasPayment,
  ]

  const completedStepsCount = stepList.filter(Boolean).length
  const completionPercentage = Math.round((completedStepsCount / stepList.length) * 100)
  const isCompleted = completionPercentage === 100

  if (isCompleted && !org.onboardingCompleted) {
    await withTenantContext(organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: { onboardingCompleted: true },
      })
    })
  }

  return {
    isCompleted,
    completionPercentage,
    steps: {
      organization: hasOrg,
      location: hasLocation,
      room: hasRoom,
      staff: hasStaff,
      class: hasClass,
      customer: hasCustomer,
      membership: hasMembership,
      payment: hasPayment,
    },
  }
}
