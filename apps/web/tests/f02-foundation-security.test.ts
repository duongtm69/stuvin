/**
 * apps/web/tests/f02-foundation-security.test.ts
 *
 * STUVIN MASTER PRODUCTION AUDIT PROGRAM — DOMAIN 01: CORE FOUNDATION
 * Mission F02: Security Remediation, Canonicalization & Integrity Closing
 *
 * Integration test suite verifying remediations for:
 * - F01-FIND-01 & F01-FIND-02: Staff Invitation Engine Canonicalization & Identity Matching
 * - F01-FIND-03: Foreign Key Constraints & ON DELETE SET NULL on Profiles
 * - F01-FIND-08: Development Secret Fallback Fail-Closed Behavior
 */

import { describe, it, expect } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import {
  createInvitation,
  acceptInvitation,
  revokeInvitation,
} from '@stuvin/auth'
import { getPreviewSecret } from '@stuvin/blog'

const DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

const prisma = new PrismaClient({
  datasources: { db: { url: DB_URL } },
})

describe('F02 Core Foundation Security & Integrity Test Suite', () => {
  // ------------------------------------------------------------
  // SECTION 1: F01-FIND-01 & F01-FIND-02 (INVITATION IDENTITY BINDING)
  // ------------------------------------------------------------
  describe('F01-FIND-01 & F01-FIND-02: Invitation Engine & Cross-Account Acceptance Rejection', () => {
    it('1.1: Rejects invitation acceptance when session user email does not match invitation recipient', async () => {
      const ts = Date.now()
      const orgId = `org_f02_inv_1_${ts}`
      const inviterId = `usr_inviter_1_${ts}`
      const aliceEmail = `alice_1_${ts}@example.test`
      const bobEmail = `bob_1_${ts}@example.test`

      await prisma.organization.create({
        data: { id: orgId, name: 'F02 Test Studio 1', slug: `f02-studio-1-${ts}` },
      })
      await prisma.user.create({
        data: { id: inviterId, email: `inviter_1_${ts}@example.test`, name: 'Inviter' },
      })
      const bob = await prisma.user.create({
        data: { email: bobEmail, name: 'Bob' },
      })

      // Create invitation for Alice
      const { token } = await createInvitation({
        organizationId: orgId,
        email: aliceEmail,
        role: 'OPERATOR',
        invitedBy: inviterId,
      })

      // Bob tries to accept Alice's token
      await expect(
        acceptInvitation(token, bob.id, bob.email)
      ).rejects.toThrow(/Identity mismatch/)

      // Verify Bob did NOT gain membership
      const bobMembership = await prisma.membership.findUnique({
        where: { userId_organizationId: { userId: bob.id, organizationId: orgId } },
      })
      expect(bobMembership).toBeNull()

      // Verify invitation is still pending (acceptedAt is null)
      const inviteRecord = await prisma.invitation.findUnique({ where: { token } })
      expect(inviteRecord?.acceptedAt).toBeNull()
    })

    it('1.2: Allows invitation acceptance when session user email matches invitation recipient', async () => {
      const ts = Date.now()
      const orgId = `org_f02_inv_2_${ts}`
      const inviterId = `usr_inviter_2_${ts}`
      const aliceEmail = `alice_2_${ts}@example.test`

      await prisma.organization.create({
        data: { id: orgId, name: 'F02 Test Studio 2', slug: `f02-studio-2-${ts}` },
      })
      await prisma.user.create({
        data: { id: inviterId, email: `inviter_2_${ts}@example.test`, name: 'Inviter' },
      })
      const alice = await prisma.user.create({
        data: { email: aliceEmail, name: 'Alice' },
      })

      // Create invitation for Alice
      const { token } = await createInvitation({
        organizationId: orgId,
        email: aliceEmail,
        role: 'INSTRUCTOR',
        invitedBy: inviterId,
      })

      // Alice accepts her own invitation
      const result = await acceptInvitation(token, alice.id, alice.email)
      expect(result.membershipId).toBeDefined()

      // Verify Alice gained membership with correct role
      const aliceMembership = await prisma.membership.findUnique({
        where: { userId_organizationId: { userId: alice.id, organizationId: orgId } },
      })
      expect(aliceMembership).not.toBeNull()
      expect(aliceMembership?.role).toBe('INSTRUCTOR')

      // Verify invitation has acceptedAt populated
      const inviteRecord = await prisma.invitation.findUnique({ where: { token } })
      expect(inviteRecord?.acceptedAt).not.toBeNull()
    })

    it('1.3: Rejects acceptance of already accepted or revoked invitation', async () => {
      const ts = Date.now()
      const orgId = `org_f02_inv_3_${ts}`
      const inviterId = `usr_inviter_3_${ts}`
      const charlieEmail = `charlie_3_${ts}@example.test`
      const davidEmail = `david_3_${ts}@example.test`

      await prisma.organization.create({
        data: { id: orgId, name: 'F02 Test Studio 3', slug: `f02-studio-3-${ts}` },
      })
      await prisma.user.create({
        data: { id: inviterId, email: `inviter_3_${ts}@example.test`, name: 'Inviter' },
      })
      const charlie = await prisma.user.create({
        data: { email: charlieEmail, name: 'Charlie' },
      })
      const david = await prisma.user.create({
        data: { email: davidEmail, name: 'David' },
      })

      // 1. Create and accept invitation for Charlie
      const { token: charlieToken } = await createInvitation({
        organizationId: orgId,
        email: charlieEmail,
        role: 'FRONT_DESK',
        invitedBy: inviterId,
      })
      await acceptInvitation(charlieToken, charlie.id, charlie.email)

      // Second acceptance fails
      await expect(
        acceptInvitation(charlieToken, charlie.id, charlie.email)
      ).rejects.toThrow(/already been accepted/)

      // 2. Create and revoke invitation for David
      const { invitationId: davidInvId, token: davidToken } = await createInvitation({
        organizationId: orgId,
        email: davidEmail,
        role: 'FRONT_DESK',
        invitedBy: inviterId,
      })
      await revokeInvitation(davidInvId, inviterId)

      await expect(
        acceptInvitation(davidToken, david.id, david.email)
      ).rejects.toThrow(/has been revoked/)
    })
  })

  // ------------------------------------------------------------
  // SECTION 2: F01-FIND-03 (DATABASE REFERENTIAL INTEGRITY & ON DELETE SET NULL)
  // ------------------------------------------------------------
  describe('F01-FIND-03: Foreign Key Constraints & ON DELETE SET NULL Semantics', () => {
    it('2.1: Deleting a User cleanly sets CustomerProfile, StaffProfile, InstructorProfile userId to NULL without deleting the profile', async () => {
      const ts = Date.now()
      const testOrgId = `org_f03_fk_${ts}`
      const testUserEmail = `fk_test_${ts}@example.test`

      // 1. Create org
      await prisma.organization.create({
        data: { id: testOrgId, name: 'FK Test Studio', slug: `fk-studio-${ts}` },
      })

      // 2. Create user
      const user = await prisma.user.create({
        data: { email: testUserEmail, name: 'FK Test User' },
      })

      // 3. Create CustomerProfile linked to user
      const customer = await prisma.customerProfile.create({
        data: {
          organizationId: testOrgId,
          userId: user.id,
          fullName: 'Customer Test',
          email: testUserEmail,
        },
      })

      // 4. Create StaffProfile linked to user
      const staff = await prisma.staffProfile.create({
        data: {
          organizationId: testOrgId,
          userId: user.id,
          fullName: 'Staff Test',
          email: testUserEmail,
        },
      })

      // 5. Create InstructorProfile linked to user
      const instructor = await prisma.instructorProfile.create({
        data: {
          organizationId: testOrgId,
          userId: user.id,
          fullName: 'Instructor Test',
        },
      })

      // 6. Delete the User
      await prisma.user.delete({
        where: { id: user.id },
      })

      // 7. Verify all 3 profiles still exist and have userId === null
      const updatedCustomer = await prisma.customerProfile.findUnique({
        where: { id: customer.id },
      })
      expect(updatedCustomer).not.toBeNull()
      expect(updatedCustomer?.userId).toBeNull()

      const updatedStaff = await prisma.staffProfile.findUnique({
        where: { id: staff.id },
      })
      expect(updatedStaff).not.toBeNull()
      expect(updatedStaff?.userId).toBeNull()

      const updatedInstructor = await prisma.instructorProfile.findUnique({
        where: { id: instructor.id },
      })
      expect(updatedInstructor).not.toBeNull()
      expect(updatedInstructor?.userId).toBeNull()

      // Cleanup
      await prisma.customerProfile.delete({ where: { id: customer.id } })
      await prisma.instructorProfile.delete({ where: { id: instructor.id } })
      await prisma.staffProfile.delete({ where: { id: staff.id } })
      await prisma.organization.delete({ where: { id: testOrgId } })
    })
  })

  // ------------------------------------------------------------
  // SECTION 3: F01-FIND-08 (DEVELOPMENT SECRET FALLBACK REMOVAL)
  // ------------------------------------------------------------
  describe('F01-FIND-08: Development Secret Fallback Removal', () => {
    it('3.1: getPreviewSecret() throws in production mode when BETTER_AUTH_SECRET is missing', () => {
      const originalEnv = process.env.NODE_ENV
      const originalSecret = process.env.BETTER_AUTH_SECRET

      try {
        ;(process.env as Record<string, string | undefined>).NODE_ENV = 'production'
        delete process.env.BETTER_AUTH_SECRET

        expect(() => getPreviewSecret()).toThrow(/BETTER_AUTH_SECRET is required in production/)
      } finally {
        ;(process.env as Record<string, string | undefined>).NODE_ENV = originalEnv
        if (originalSecret) {
          process.env.BETTER_AUTH_SECRET = originalSecret
        }
      }
    })
  })
})
