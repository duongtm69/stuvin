import { describe, it, expect, beforeEach } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import {
  CustomerProfileService,
  CustomerTagService,
  CustomerNoteService,
  CustomerCustomFieldService,
  CustomerTimelineService,
  CustomerPreferenceService,
} from '../src'

describe('CustomerProfile & CRM Foundation Service Tests', () => {
  const orgA = 'org_test_crm_a'
  const orgB = 'org_test_crm_b'

  beforeEach(async () => {
    // Ensure test organizations exist to satisfy customer_profiles_organizationId_fkey
    await platformPrisma.organization.upsert({
      where: { id: orgA },
      create: { id: orgA, name: 'Test Org A', slug: 'test-org-crm-a' },
      update: {},
    })
    await platformPrisma.organization.upsert({
      where: { id: orgB },
      create: { id: orgB, name: 'Test Org B', slug: 'test-org-crm-b' },
      update: {},
    })

    // Clean test tables idempotently via platformPrisma (BYPASSRLS)
    await platformPrisma.customerCommunicationPreference.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await platformPrisma.customerTimelineEvent.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await platformPrisma.customerCustomFieldValue.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await platformPrisma.customerCustomFieldDefinition.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await platformPrisma.customerNote.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await platformPrisma.customerTagAssignment.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await platformPrisma.customerTagDefinition.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await platformPrisma.customerRelationship.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
  })

  // ----------------------------------------------------------------
  // 1. Tenant Isolation Tests
  // ----------------------------------------------------------------
  it('enforces strict tenant isolation for CustomerProfile read and write', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Customer Org A',
      email: 'a@customer.local',
    })

    // Org B should NOT be able to read Org A profile
    await expect(CustomerProfileService.getProfileById(orgB, custA.id)).rejects.toThrow(
      'CustomerProfile not found or access denied'
    )

    // Org B list should contain 0 records
    const listB = await CustomerProfileService.listProfiles({ organizationId: orgB })
    expect(listB.items.length).toBe(0)
  })

  it('rejects cross-tenant tag assignment attempts', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Customer Org A',
    })
    const tagB = await CustomerTagService.createTagDefinition({
      organizationId: orgB,
      name: 'VIP Org B',
    })

    // Org A attempt to assign Org B tag must throw
    await expect(CustomerTagService.assignTag(orgA, custA.id, tagB.id)).rejects.toThrow(
      'CustomerTagDefinition not found or tenant access denied'
    )
  })

  it('rejects cross-tenant custom field value mutations', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Customer Org A',
    })
    const fieldB = await CustomerCustomFieldService.createDefinition({
      organizationId: orgB,
      key: 'membership_tier',
      label: 'Membership Tier',
      fieldType: 'TEXT',
    })

    // Org A attempt to write value for Org B field definition must throw
    await expect(
      CustomerCustomFieldService.setFieldValue({
        organizationId: orgA,
        customerId: custA.id,
        fieldDefinitionId: fieldB.id,
        value: 'Gold',
      })
    ).rejects.toThrow('CustomFieldDefinition not found or access denied')
  })

  it('rejects cross-tenant note creation and reading', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Customer Org A',
    })

    // Org B attempt to write note on Org A customer must throw
    await expect(
      CustomerNoteService.createNote({
        organizationId: orgB,
        customerId: custA.id,
        body: 'Unauthorized note',
        authorName: 'Attacker',
      })
    ).rejects.toThrow('CustomerProfile not found or access denied')

    // Read notes for Org B should return empty
    const notesB = await CustomerNoteService.listNotes(orgB, custA.id)
    expect(notesB.length).toBe(0)
  })

  // ----------------------------------------------------------------
  // 2. Sensitive Note Protection Tests
  // ----------------------------------------------------------------
  it('filters out sensitive notes when includeSensitive is false', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Customer Org A',
    })

    await CustomerNoteService.createNote({
      organizationId: orgA,
      customerId: custA.id,
      body: 'Standard note visible to reception',
      isSensitive: false,
      authorName: 'Staff Member',
    })

    await CustomerNoteService.createNote({
      organizationId: orgA,
      customerId: custA.id,
      body: 'Sensitive medical history note',
      isSensitive: true,
      authorName: 'Manager',
    })

    const publicNotes = await CustomerNoteService.listNotes(orgA, custA.id, false)
    expect(publicNotes.length).toBe(1)
    expect(publicNotes[0]?.body).toBe('Standard note visible to reception')

    const allNotes = await CustomerNoteService.listNotes(orgA, custA.id, true)
    expect(allNotes.length).toBe(2)
  })

  // ----------------------------------------------------------------
  // 3. Concurrency OCC & Student Synchronization Tests
  // ----------------------------------------------------------------
  it('enforces Optimistic Concurrency Control on profile updates', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Customer Original',
    })

    // Update with correct version (1 -> 2)
    const updated = await CustomerProfileService.updateProfile({
      organizationId: orgA,
      id: custA.id,
      version: 1,
      fullName: 'Customer Version 2',
    })
    expect(updated.version).toBe(2)

    // Update with stale version (1) must throw CONCURRENCY_CONFLICT
    await expect(
      CustomerProfileService.updateProfile({
        organizationId: orgA,
        id: custA.id,
        version: 1,
        fullName: 'Customer Stale Edit',
      })
    ).rejects.toThrow('CONCURRENCY_CONFLICT')
  })

  it('updates CustomerProfile identity and increments version', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'John Doe CRM',
      email: 'john.crm@stuvin.local',
    })

    // Update CustomerProfile
    const updated = await CustomerProfileService.updateProfile({
      organizationId: orgA,
      id: custA.id,
      version: custA.version,
      fullName: 'Johnathan Doe Updated',
      email: 'johnathan.updated@stuvin.local',
    })

    expect(updated.fullName).toBe('Johnathan Doe Updated')
    expect(updated.email).toBe('johnathan.updated@stuvin.local')
    expect(updated.version).toBe(custA.version + 1)
  })

  // ----------------------------------------------------------------
  // 4. Timeline Event Idempotency & Tag Assignment Tests
  // ----------------------------------------------------------------
  it('handles duplicate timeline event idempotency keys gracefully', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Timeline Customer',
    })

    const idempotencyKey = 'class:cls_123:STUDENT_ENROLLED'

    const event1 = await CustomerTimelineService.appendTimelineEvent({
      organizationId: orgA,
      customerId: custA.id,
      eventType: 'STUDENT_ENROLLED',
      sourceDomain: 'class',
      sourceEntityId: 'cls_123',
      idempotencyKey,
      payload: { classScheduleName: 'Yoga 101' },
    })

    // Duplicate submission with exact same idempotencyKey must return existing record
    const event2 = await CustomerTimelineService.appendTimelineEvent({
      organizationId: orgA,
      customerId: custA.id,
      eventType: 'STUDENT_ENROLLED',
      sourceDomain: 'class',
      sourceEntityId: 'cls_123',
      idempotencyKey,
      payload: { classScheduleName: 'Yoga 101' },
    })

    expect(event1?.id).toBe(event2?.id)

    const timeline = await CustomerTimelineService.getTimeline(orgA, custA.id)
    expect(timeline.length).toBe(1)
  })

  it('performs idempotent tag assignment without duplicate key failure', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Tagged Customer',
    })
    const tagA = await CustomerTagService.createTagDefinition({
      organizationId: orgA,
      name: 'VIP Member',
    })

    await CustomerTagService.assignTag(orgA, custA.id, tagA.id)
    // Repeat assignment
    await CustomerTagService.assignTag(orgA, custA.id, tagA.id)

    const profile = await CustomerProfileService.getProfileById(orgA, custA.id)
    expect(profile.tagAssignments.length).toBe(1)
  })

  // ----------------------------------------------------------------
  // 5. Communication Consent Preferences Tests
  // ----------------------------------------------------------------
  it('manages communication consent state per channel', async () => {
    const custA = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Consent Customer',
    })

    await CustomerPreferenceService.setPreference({
      organizationId: orgA,
      customerId: custA.id,
      channel: 'EMAIL',
      consentState: 'GRANTED',
      source: 'REGISTRATION_FORM',
    })

    const prefs = await CustomerPreferenceService.getPreferences(orgA, custA.id)
    expect(prefs.length).toBe(1)
    expect(prefs[0]?.channel).toBe('EMAIL')
    expect(prefs[0]?.consentState).toBe('GRANTED')
  })

  it('preserves CustomerRelationship when CustomerProfile is archived', async () => {
    const parent = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Archived Customer Parent',
    })
    const child = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Archived Customer Child',
    })
    const rel = await platformPrisma.customerRelationship.create({
      data: {
        organizationId: orgA,
        customerId: parent.id,
        relatedCustomerId: child.id,
        relationshipType: 'PARENT',
        status: 'ACTIVE',
      },
    })

    const archived = await CustomerProfileService.archiveProfile(orgA, parent.id)
    expect(archived.status).toBe('ARCHIVED')

    // Verify relationship remains intact
    const reloadedRel = await platformPrisma.customerRelationship.findUnique({ where: { id: rel.id } })
    expect(reloadedRel?.status).toBe('ACTIVE')
  })

  // ----------------------------------------------------------------
  // 6. Unicode & Vietnamese Diacritics Certification
  // ----------------------------------------------------------------
  it('correctly handles Vietnamese Unicode diacritics in creation, retrieval, and search', async () => {
    const vnNames = ['Nguyễn Thị Ánh', 'Trần Đức Minh', 'Đặng Hoàng Ân']
    const createdIds: string[] = []

    for (const name of vnNames) {
      const p = await CustomerProfileService.createProfile({
        organizationId: orgA,
        fullName: name,
        phone: '0901234567',
      })
      await CustomerNoteService.createNote({
        organizationId: orgA,
        customerId: p.id,
        body: `Ghi chú cho ${name}`,
        authorName: 'Staff Admin',
      })
      createdIds.push(p.id)
      expect(p.fullName).toBe(name)
    }

    // Verify list and search
    const list = await CustomerProfileService.listProfiles({ organizationId: orgA, search: 'Đặng Hoàng Ân' })
    expect(list.items.length).toBe(1)
    expect(list.items[0]?.fullName).toBe('Đặng Hoàng Ân')

    // Clean up
    await platformPrisma.customerProfile.deleteMany({ where: { id: { in: createdIds } } })
  })

  // ----------------------------------------------------------------
  // 7. D05-S02 Remediation Tests: Normalization, OCC, Consent Sync
  // ----------------------------------------------------------------
  it('rejects updateProfile when expectedVersion is omitted', async () => {
    const cust = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Version Test Customer',
    })

    await expect(
      CustomerProfileService.updateProfile({
        organizationId: orgA,
        id: cust.id,
        fullName: 'New Name Without Version',
      } as any)
    ).rejects.toThrow('VERSION_REQUIRED')
  })

  it('normalizes email and phone deterministically upon creation and update', async () => {
    const cust = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Normalization Test',
      email: '  User.Test@Example.COM  ',
      phone: '  0912 345 678  ',
    })

    expect(cust.email).toBe('User.Test@Example.COM')
    expect(cust.emailNormalized).toBe('user.test@example.com')
    expect(cust.phone).toBe('0912 345 678')
    expect(cust.phoneNormalized).toBe('+84912345678')

    // Update with new phone and email
    const updated = await CustomerProfileService.updateProfile({
      organizationId: orgA,
      id: cust.id,
      version: cust.version,
      email: '  Updated.Email@DOMAIN.VN ',
      phone: '+84988776655',
    })

    expect(updated.emailNormalized).toBe('updated.email@domain.vn')
    expect(updated.phoneNormalized).toBe('+84988776655')
  })

  it('enforces single registered profile per user in a tenant', async () => {
    const testUserId = 'user_test_crm_dup_guard'
    await platformPrisma.user.upsert({
      where: { id: testUserId },
      create: { id: testUserId, name: 'Registered User', email: 'reg@stuvin.test' },
      update: {},
    })

    // First creation succeeds
    const first = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'First Reg Profile',
      userId: testUserId,
    })
    expect(first.userId).toBe(testUserId)

    // Second creation for same (organizationId, userId) throws
    await expect(
      CustomerProfileService.createProfile({
        organizationId: orgA,
        fullName: 'Second Reg Profile',
        userId: testUserId,
      })
    ).rejects.toThrow('DUPLICATE_REGISTERED_CUSTOMER')

    await platformPrisma.customerProfile.deleteMany({ where: { userId: testUserId } })
    await platformPrisma.user.delete({ where: { id: testUserId } }).catch(() => {})
  })

  it('synchronizes customer communication preference revocation to marketing consent ledger', async () => {
    const cust = await CustomerProfileService.createProfile({
      organizationId: orgA,
      fullName: 'Marketing Consent Customer',
      email: 'consent.sync@stuvin.test',
      phone: '0909000111',
    })

    // Revoke SMS preference
    await CustomerPreferenceService.setPreference({
      organizationId: orgA,
      customerId: cust.id,
      channel: 'SMS',
      consentState: 'REVOKED',
      source: 'portal_privacy_toggle',
    })

    // Assert that a MarketingConsentRecord was created with WITHDRAWN status
    const consentRecords = await platformPrisma.marketingConsentRecord.findMany({
      where: {
        organizationId: orgA,
        subjectId: cust.id,
        channel: 'SMS',
      },
    })

    expect(consentRecords.length).toBeGreaterThan(0)
    expect(consentRecords[0]?.status).toBe('WITHDRAWN')
    expect(consentRecords[0]?.subjectType).toBe('CUSTOMER')
  })
})
