import { withTenantContext } from '@stuvin/db'

export interface FormFieldDefinition {
  id: string
  label: string
  type: 'TEXT' | 'TEXTAREA' | 'SELECT' | 'CHECKBOX' | 'DATE' | 'NUMBER' | 'WAIVER'
  required: boolean
  placeholder?: string
  options?: string[] // for SELECT
  waiverText?: string // for WAIVER
}

export interface CreateIntakeFormInput {
  organizationId: string
  title: string
  description?: string
  fields: FormFieldDefinition[]
  isPublished?: boolean
  isRequired?: boolean
  serviceIds?: string[]
}

export interface SubmitIntakeFormInput {
  organizationId: string
  formId: string
  customerId?: string
  customerName: string
  customerEmail?: string
  customerPhone?: string
  appointmentId?: string
  classSessionId?: string
  responses: Record<string, any>
  signatureUrl?: string
}

export class IntakeFormService {
  /**
   * Create a new IntakeForm
   */
  static async createForm(input: CreateIntakeFormInput) {
    if (!input.organizationId) throw new Error('organizationId is required')
    if (!input.title || !input.title.trim()) throw new Error('Form title is required')

    return withTenantContext(input.organizationId, async (tx) => {
      return tx.intakeForm.create({
        data: {
          organizationId: input.organizationId,
          title: input.title.trim(),
          description: input.description?.trim() || null,
          fields: input.fields as any,
          isPublished: input.isPublished ?? true,
          isRequired: input.isRequired ?? false,
          serviceIds: input.serviceIds || [],
        },
      })
    })
  }

  /**
   * List all intake forms for an organization
   */
  static async listForms(organizationId: string) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.intakeForm.findMany({
        where: { organizationId, deletedAt: null },
        include: {
          _count: {
            select: { submissions: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      })
    })
  }

  /**
   * Get single intake form by ID
   */
  static async getForm(organizationId: string, formId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const form = await tx.intakeForm.findFirst({
        where: { id: formId, organizationId, deletedAt: null },
      })
      if (!form) throw new Error('IntakeForm not found or access denied')
      return form
    })
  }

  /**
   * Update an existing intake form
   */
  static async updateForm(
    organizationId: string,
    formId: string,
    updates: Partial<CreateIntakeFormInput>
  ) {
    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.intakeForm.findFirst({
        where: { id: formId, organizationId, deletedAt: null },
      })
      if (!existing) throw new Error('IntakeForm not found or access denied')

      return tx.intakeForm.update({
        where: { id: formId },
        data: {
          title: updates.title !== undefined ? updates.title.trim() : existing.title,
          description: updates.description !== undefined ? updates.description?.trim() || null : existing.description,
          fields: updates.fields !== undefined ? (updates.fields as any) : (existing.fields as any),
          isPublished: updates.isPublished !== undefined ? updates.isPublished : existing.isPublished,
          isRequired: updates.isRequired !== undefined ? updates.isRequired : existing.isRequired,
          serviceIds: updates.serviceIds !== undefined ? updates.serviceIds : existing.serviceIds,
        },
      })
    })
  }

  /**
   * Soft delete an intake form
   */
  static async deleteForm(organizationId: string, formId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.intakeForm.findFirst({
        where: { id: formId, organizationId, deletedAt: null },
      })
      if (!existing) throw new Error('IntakeForm not found or access denied')

      return tx.intakeForm.update({
        where: { id: formId },
        data: { deletedAt: new Date() },
      })
    })
  }

  /**
   * Submit a completed intake form (student or staff on behalf of student)
   */
  static async submitForm(input: SubmitIntakeFormInput) {
    if (!input.organizationId || !input.formId) {
      throw new Error('organizationId and formId are required')
    }
    if (!input.customerName || !input.customerName.trim()) {
      throw new Error('Customer name is required')
    }

    return withTenantContext(input.organizationId, async (tx) => {
      const form = await tx.intakeForm.findFirst({
        where: { id: input.formId, organizationId: input.organizationId, deletedAt: null },
      })
      if (!form) throw new Error('Form not found')

      // Resolve customerId if phone or email matches existing profile
      let resolvedCustomerId = input.customerId
      if (!resolvedCustomerId && (input.customerPhone || input.customerEmail)) {
        const matched = await tx.customerProfile.findFirst({
          where: {
            organizationId: input.organizationId,
            deletedAt: null,
            OR: [
              input.customerPhone ? { phone: input.customerPhone.trim() } : {},
              input.customerEmail ? { email: input.customerEmail.trim() } : {},
            ],
          },
        })
        if (matched) resolvedCustomerId = matched.id
      }

      return tx.intakeFormSubmission.create({
        data: {
          organizationId: input.organizationId,
          formId: input.formId,
          customerId: resolvedCustomerId || null,
          customerName: input.customerName.trim(),
          customerEmail: input.customerEmail?.trim() || null,
          customerPhone: input.customerPhone?.trim() || null,
          appointmentId: input.appointmentId || null,
          classSessionId: input.classSessionId || null,
          responses: input.responses as any,
          signatureUrl: input.signatureUrl || null,
          status: 'SUBMITTED',
        },
      })
    })
  }

  /**
   * List submissions for a form or customer
   */
  static async listSubmissions(
    organizationId: string,
    options?: { formId?: string; customerId?: string; limit?: number; offset?: number }
  ) {
    const { formId, customerId, limit = 50, offset = 0 } = options || {}
    const where: import('@stuvin/db').Prisma.IntakeFormSubmissionWhereInput = {
      organizationId,
      ...(formId ? { formId } : {}),
      ...(customerId ? { customerId } : {}),
    }

    return withTenantContext(organizationId, async (tx) => {
      const [items, total] = await Promise.all([
        tx.intakeFormSubmission.findMany({
          where,
          include: {
            form: { select: { id: true, title: true, fields: true } },
          },
          orderBy: { submittedAt: 'desc' },
          take: limit,
          skip: offset,
        }),
        tx.intakeFormSubmission.count({ where }),
      ])

      return { items, total }
    })
  }

  /**
   * Mark submission as reviewed by staff
   */
  static async markReviewed(organizationId: string, submissionId: string, reviewerName: string) {
    return withTenantContext(organizationId, async (tx) => {
      const sub = await tx.intakeFormSubmission.findFirst({
        where: { id: submissionId, organizationId },
      })
      if (!sub) throw new Error('Submission not found')

      return tx.intakeFormSubmission.update({
        where: { id: submissionId },
        data: {
          status: 'REVIEWED',
          reviewedAt: new Date(),
          reviewedBy: reviewerName,
        },
      })
    })
  }
}
