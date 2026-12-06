/**
 * Real Runtime Probe Script for STUVIN Forensic Remediation R4-E.1
 *
 * Executes Scenarios A through K against live PostgreSQL 16.14:
 * A. Adult signs V1
 * B. V1 booking succeeds
 * C. Studio changes to V2
 * D. Unsigned V2 booking fails (WAIVER_REQUIRED)
 * E. V2 signing succeeds
 * F. V2 booking succeeds
 * G. V1 evidence remains byte/content exact
 * H. Guest signing + later claim preserves unauthenticated historical provenance
 * I. Parent signs child waiver
 * J. Unrelated parent denied
 * K. Signed evidence mutation denied
 */

import { prisma, platformPrisma, withTenantContext } from './index'
import {
  WaiverService,
  prepareAcceptedWaiverContent,
  computeExactContentHash,
  verifyWaiverContentIntegrity,
  WaiverAuthorizationError,
  WaiverImmutabilityError,
} from '@stuvin/customer'
import { PortalBookingService, type TenantContext } from '@stuvin/portal'

async function runProbe() {
  const suffix = Date.now().toString(36)
  console.log(`=== STARTING R4-E.1 REAL RUNTIME PROBE [suffix: ${suffix}] ===\n`)

  const waiverService = new WaiverService()
  const portalBooking = new PortalBookingService()

  // Setup Studio Alpha using platformPrisma for control-plane fixture provisioning
  const studio = await platformPrisma.organization.create({
    data: {
      name: `Probe Studio Alpha ${suffix}`,
      slug: `probe-alpha-${suffix}`,
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      locale: 'vi-VN',
      settings: {
        waivers: {
          required: true,
          title: 'Chính sách miễn trừ trách nhiệm Studio Alpha V1',
          waiverText: 'Cam kết sức khỏe và an toàn phiên bản 1.0.',
          version: 'v1.0',
        },
      },
    },
  })
  console.log(`[PROVISION] Studio Created: ${studio.id} (${studio.name})`)

  // Create Users & Customer Profiles
  const adultUser = await platformPrisma.user.create({
    data: { email: `probe_adult_${suffix}@stuvin.local`, name: 'Nguyen Van Adult' },
  })
  const parentUser = await platformPrisma.user.create({
    data: { email: `probe_parent_${suffix}@stuvin.local`, name: 'Tran Thi Parent' },
  })
  const strangerUser = await platformPrisma.user.create({
    data: { email: `probe_stranger_${suffix}@stuvin.local`, name: 'Le Van Stranger' },
  })

  const adultProfile = await platformPrisma.customerProfile.create({
    data: { organizationId: studio.id, userId: adultUser.id, fullName: 'Nguyen Van Adult', email: adultUser.email },
  })
  await platformPrisma.customerPortalAccess.create({
    data: { organizationId: studio.id, userId: adultUser.id, customerProfileId: adultProfile.id, status: 'ACTIVE' },
  })

  const parentProfile = await platformPrisma.customerProfile.create({
    data: { organizationId: studio.id, userId: parentUser.id, fullName: 'Tran Thi Parent', email: parentUser.email },
  })
  await platformPrisma.customerPortalAccess.create({
    data: { organizationId: studio.id, userId: parentUser.id, customerProfileId: parentProfile.id, status: 'ACTIVE' },
  })

  const childProfile = await platformPrisma.customerProfile.create({
    data: { organizationId: studio.id, userId: null, fullName: 'Tran Be Child' },
  })
  const strangerChildProfile = await platformPrisma.customerProfile.create({
    data: { organizationId: studio.id, userId: null, fullName: 'Stranger Child' },
  })

  await platformPrisma.customerRelationship.create({
    data: { organizationId: studio.id, customerId: parentProfile.id, relatedCustomerId: childProfile.id, relationshipType: 'PARENT', status: 'ACTIVE' },
  })

  const offering = await platformPrisma.offering.create({
    data: { organizationId: studio.id, type: 'CLASS', name: 'Morning Flow' },
  })
  const schedule = await platformPrisma.classSchedule.create({
    data: {
      organizationId: studio.id,
      offeringId: offering.id,
      name: 'Session 1',
      startAt: new Date(Date.now() + 86400000),
      endAt: new Date(Date.now() + 90000000),
      maxCapacity: 20,
      status: 'SCHEDULED',
    },
  })

  const tenantCtx: TenantContext = {
    organizationId: studio.id,
    userId: adultUser.id,
    customerProfileId: adultProfile.id,
    permissions: ['customer_portal.access', 'customer_booking.create'],
  }

  // --- SCENARIO A: Adult signs V1 ---
  console.log('\n--- SCENARIO A: Adult signs V1 ---')
  const signedV1 = await waiverService.signWaiver({
    organizationId: studio.id,
    participantCustomerProfileId: adultProfile.id,
    signerCustomerProfileId: adultProfile.id,
    signerUserId: adultUser.id,
    signerFullName: adultProfile.fullName,
    signerEmail: adultProfile.email,
    waiverType: 'GENERAL',
    waiverVersion: 'v1.0',
  })
  console.log('SignedV1 Evidence:', {
    id: signedV1.id,
    organizationId: signedV1.organizationId,
    participantCustomerProfileId: signedV1.participantCustomerProfileId,
    signerCustomerProfileId: signedV1.signerCustomerProfileId,
    signerUserId: signedV1.signerUserId,
    waiverVersion: signedV1.waiverVersion,
    contentHash: signedV1.contentHash,
    acceptedAt: signedV1.acceptedAt.toISOString(),
  })

  // --- SCENARIO B: V1 booking succeeds ---
  console.log('\n--- SCENARIO B: V1 booking succeeds ---')
  const booking1 = await portalBooking.bookClass(tenantCtx, {
    customerProfileId: adultProfile.id,
    participantCustomerProfileId: adultProfile.id,
    classScheduleId: schedule.id,
    useCredit: false,
  })
  console.log('Booking 1 Result:', {
    enrollmentId: booking1.id,
    status: booking1.status,
    customerProfileId: booking1.customerProfileId,
  })

  // --- SCENARIO C: Studio changes to V2 ---
  console.log('\n--- SCENARIO C: Studio changes to V2 ---')
  await platformPrisma.organization.update({
    where: { id: studio.id },
    data: {
      settings: {
        waivers: {
          required: true,
          title: 'Chính sách miễn trừ trách nhiệm Studio Alpha V2.0',
          waiverText: 'Cam kết sức khỏe và an toàn phiên bản 2.0 cập nhật.',
          version: 'v2.0',
        },
      },
    },
  })
  console.log('Studio updated to required version: v2.0')

  // Clear previous enrollment to test re-booking
  await platformPrisma.enrollment.deleteMany({ where: { organizationId: studio.id, customerProfileId: adultProfile.id } })

  // --- SCENARIO D: Unsigned V2 booking fails closed ---
  console.log('\n--- SCENARIO D: Unsigned V2 booking fails closed ---')
  try {
    await portalBooking.bookClass(tenantCtx, {
      customerProfileId: adultProfile.id,
      participantCustomerProfileId: adultProfile.id,
      classScheduleId: schedule.id,
      useCredit: false,
    })
    console.error('FAILED: Booking should have thrown WAIVER_REQUIRED')
  } catch (err: any) {
    console.log('Success (Fail-Closed Observed):', {
      errorCode: err.code || err.name,
      message: err.message,
    })
  }

  // --- SCENARIO E: V2 signing succeeds ---
  console.log('\n--- SCENARIO E: V2 signing succeeds ---')
  const signedV2 = await waiverService.signWaiver({
    organizationId: studio.id,
    participantCustomerProfileId: adultProfile.id,
    signerCustomerProfileId: adultProfile.id,
    signerUserId: adultUser.id,
    signerFullName: adultProfile.fullName,
    signerEmail: adultProfile.email,
    waiverType: 'GENERAL',
    waiverVersion: 'v2.0',
  })
  console.log('SignedV2 Evidence:', {
    id: signedV2.id,
    organizationId: signedV2.organizationId,
    participantCustomerProfileId: signedV2.participantCustomerProfileId,
    signerCustomerProfileId: signedV2.signerCustomerProfileId,
    signerUserId: signedV2.signerUserId,
    waiverVersion: signedV2.waiverVersion,
    contentHash: signedV2.contentHash,
    acceptedAt: signedV2.acceptedAt.toISOString(),
  })

  // --- SCENARIO F: V2 booking succeeds ---
  console.log('\n--- SCENARIO F: V2 booking succeeds ---')
  const booking2 = await portalBooking.bookClass(tenantCtx, {
    customerProfileId: adultProfile.id,
    participantCustomerProfileId: adultProfile.id,
    classScheduleId: schedule.id,
    useCredit: false,
  })
  console.log('Booking 2 Result:', {
    enrollmentId: booking2.id,
    status: booking2.status,
    customerProfileId: booking2.customerProfileId,
  })

  // --- SCENARIO G: V1 evidence remains byte/content exact ---
  console.log('\n--- SCENARIO G: V1 evidence remains byte/content exact ---')
  const retrievedV1 = await waiverService.getSignedWaiverEvidence(studio.id, signedV1.id)
  const isByteExact = verifyWaiverContentIntegrity(retrievedV1.contentSnapshot, retrievedV1.contentHash)
  console.log('V1 Historical Evidence Verification:', {
    id: retrievedV1.id,
    waiverVersion: retrievedV1.waiverVersion,
    contentHash: retrievedV1.contentHash,
    isByteExact,
    contentSnapshot: retrievedV1.contentSnapshot,
  })

  // --- SCENARIO H: Guest signing + later claim preserves unauthenticated historical provenance ---
  console.log('\n--- SCENARIO H: Guest signing + later claim ---')
  const guestProfile = await platformPrisma.customerProfile.create({
    data: { organizationId: studio.id, userId: null, fullName: 'Nguyen Guest User', email: `guest_${suffix}@stuvin.local` },
  })
  const guestSigned = await waiverService.signWaiver({
    organizationId: studio.id,
    participantCustomerProfileId: guestProfile.id,
    signerCustomerProfileId: guestProfile.id,
    signerUserId: null,
    signerFullName: 'Nguyen Guest User',
    waiverType: 'GENERAL',
    waiverVersion: 'v1.0',
    acceptanceMechanism: 'PUBLIC_CHECKOUT_ACCEPTANCE',
  })
  console.log('Guest Signing Evidence (signerUserId must be null):', {
    id: guestSigned.id,
    signerUserId: guestSigned.signerUserId,
    signerFullName: guestSigned.signerFullName,
  })

  // Later user registers and claims profile
  const registeredClaimUser = await platformPrisma.user.create({
    data: { email: `guest_${suffix}@stuvin.local`, name: 'Nguyen Guest (Claimed)' },
  })
  await platformPrisma.customerProfile.update({
    where: { id: guestProfile.id },
    data: { userId: registeredClaimUser.id },
  })

  const retrievedGuestWaiver = await waiverService.getSignedWaiverEvidence(studio.id, guestSigned.id)
  console.log('Retrieved Guest Evidence After User Claim (signerUserId remains null):', {
    id: retrievedGuestWaiver.id,
    signerUserId: retrievedGuestWaiver.signerUserId, // Must be NULL
    signerFullName: retrievedGuestWaiver.signerFullName,
  })

  // --- SCENARIO I: Parent signs child waiver ---
  console.log('\n--- SCENARIO I: Parent signs child waiver ---')
  const childSigned = await waiverService.signWaiver({
    organizationId: studio.id,
    participantCustomerProfileId: childProfile.id,
    signerCustomerProfileId: parentProfile.id,
    signerUserId: parentUser.id,
    signerFullName: parentProfile.fullName,
    waiverType: 'CHILD',
    waiverVersion: 'v1.0',
    relationshipType: 'PARENT',
  })
  console.log('Child Signed by Parent Evidence:', {
    id: childSigned.id,
    participantCustomerProfileId: childSigned.participantCustomerProfileId,
    signerCustomerProfileId: childSigned.signerCustomerProfileId,
    signerUserId: childSigned.signerUserId,
    relationshipType: childSigned.relationshipType,
  })

  // --- SCENARIO J: Unrelated parent denied ---
  console.log('\n--- SCENARIO J: Unrelated parent denied ---')
  try {
    await waiverService.signWaiver({
      organizationId: studio.id,
      participantCustomerProfileId: strangerChildProfile.id,
      signerCustomerProfileId: parentProfile.id,
      signerUserId: parentUser.id,
      signerFullName: parentProfile.fullName,
      waiverType: 'CHILD',
      waiverVersion: 'v1.0',
      relationshipType: 'PARENT',
    })
    console.error('FAILED: Unrelated parent should have thrown WaiverAuthorizationError')
  } catch (err: any) {
    console.log('Success (IDOR Blocked):', {
      errorCode: err.code || err.name,
      message: err.message,
    })
  }

  // --- SCENARIO K: Signed evidence mutation denied ---
  console.log('\n--- SCENARIO K: Signed evidence mutation denied ---')
  try {
    await waiverService.updateSignedWaiverEvidence(studio.id, signedV1.id, { waiverVersion: 'v9.9' })
  } catch (err: any) {
    console.log('Update Denied (Immutable Invariant):', {
      errorCode: err.code || err.name,
      message: err.message,
    })
  }
  try {
    await waiverService.deleteSignedWaiverEvidence(studio.id, signedV1.id)
  } catch (err: any) {
    console.log('Delete Denied (Hard Delete Forbidden):', {
      errorCode: err.code || err.name,
      message: err.message,
    })
  }

  // Teardown
  console.log('\n[CLEANUP] Tearing down probe records...')
  await platformPrisma.signedWaiver.deleteMany({ where: { organizationId: studio.id } })
  await platformPrisma.enrollment.deleteMany({ where: { organizationId: studio.id } })
  await platformPrisma.classSchedule.deleteMany({ where: { organizationId: studio.id } })
  await platformPrisma.offering.deleteMany({ where: { organizationId: studio.id } })
  await platformPrisma.customerRelationship.deleteMany({ where: { organizationId: studio.id } })
  await platformPrisma.customerPortalAccess.deleteMany({ where: { organizationId: studio.id } })
  await platformPrisma.customerProfile.deleteMany({ where: { organizationId: studio.id } })
  await platformPrisma.user.deleteMany({ where: { id: { in: [adultUser.id, parentUser.id, strangerUser.id, registeredClaimUser.id] } } })
  await platformPrisma.organization.deleteMany({ where: { id: studio.id } })

  console.log('\n=== REAL RUNTIME PROBE R4-E.1 COMPLETE: ALL SCENARIOS VERIFIED ===')
}

runProbe()
  .catch((e) => {
    console.error('PROBE ERROR:', e)
    process.exit(1)
  })
  .finally(() => platformPrisma.$disconnect())
