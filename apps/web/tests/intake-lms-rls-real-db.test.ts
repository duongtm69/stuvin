import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, withTenantContext } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname && app.username === 'stuvin_app'
  } catch {
    return false
  }
})()

describe.skipIf(!isolatedDatabase)('Intake and LMS PostgreSQL tenant isolation', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const app = new PrismaClient({ datasources: { db: { url: process.env.APP_DATABASE_URL ?? '' } } })
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `intake_rls_a_${nonce}`
  const orgB = `intake_rls_b_${nonce}`
  let formAId = ''
  let formBId = ''
  let submissionBId = ''
  let progressBId = ''

  beforeAll(async () => {
    await admin.organization.createMany({ data: [
      { id: orgA, slug: orgA, name: 'Intake RLS A' },
      { id: orgB, slug: orgB, name: 'Intake RLS B' },
    ] })
    formAId = (await admin.intakeForm.create({ data: { organizationId: orgA, title: 'Form A', fields: [] } })).id
    formBId = (await admin.intakeForm.create({ data: { organizationId: orgB, title: 'Form B', fields: [] } })).id
    submissionBId = (await admin.intakeFormSubmission.create({
      data: { organizationId: orgB, formId: formBId, customerName: 'Customer B', responses: {} },
    })).id
    progressBId = (await admin.customerLessonProgress.create({
      data: { organizationId: orgB, customerId: `customer_${nonce}`, collectionId: `collection_${nonce}`, assetId: `asset_${nonce}` },
    })).id
  }, 30_000)

  afterAll(async () => {
    await admin.intakeFormSubmission.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await admin.customerLessonProgress.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await admin.intakeForm.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await admin.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await Promise.all([admin.$disconnect(), app.$disconnect()])
  }, 30_000)

  it('hides all three customer data tables outside the tenant context', async () => {
    expect(await app.intakeForm.findUnique({ where: { id: formAId } })).toBeNull()
    expect(await app.intakeFormSubmission.findUnique({ where: { id: submissionBId } })).toBeNull()
    expect(await app.customerLessonProgress.findUnique({ where: { id: progressBId } })).toBeNull()
  })

  it('shows only matching rows inside the tenant context', async () => {
    const ownForm = await withTenantContext(orgA, (tx) => tx.intakeForm.findUnique({ where: { id: formAId } }), app)
    const foreignForm = await withTenantContext(orgA, (tx) => tx.intakeForm.findUnique({ where: { id: formBId } }), app)
    const foreignSubmission = await withTenantContext(orgA, (tx) => tx.intakeFormSubmission.findUnique({ where: { id: submissionBId } }), app)
    const foreignProgress = await withTenantContext(orgA, (tx) => tx.customerLessonProgress.findUnique({ where: { id: progressBId } }), app)
    expect(ownForm?.id).toBe(formAId)
    expect(foreignForm).toBeNull()
    expect(foreignSubmission).toBeNull()
    expect(foreignProgress).toBeNull()
  })

  it('rejects a cross-tenant write even with a valid foreign form id', async () => {
    await expect(withTenantContext(orgA, (tx) => tx.intakeFormSubmission.create({
      data: { organizationId: orgB, formId: formBId, customerName: 'Forged', responses: {} },
    }), app)).rejects.toThrow()
    expect(await admin.intakeFormSubmission.count({ where: { organizationId: orgB, customerName: 'Forged' } })).toBe(0)
  })
})
