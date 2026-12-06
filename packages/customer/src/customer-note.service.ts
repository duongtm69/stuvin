import { withTenantContext } from '@stuvin/db'

export interface CreateNoteInput {
  organizationId: string
  customerId: string
  body: string
  isSensitive?: boolean
  authorUserId?: string
  authorName: string

  // SOAP fields
  noteType?: 'GENERAL' | 'SOAP'
  subjective?: string
  objective?: string
  assessment?: string
  plan?: string
  appointmentId?: string
  classSessionId?: string
}

export interface SoapTemplate {
  id: string
  title: string
  description: string
  subjective: string
  objective: string
  assessment: string
  plan: string
}

export const SOAP_TEMPLATES: SoapTemplate[] = [
  {
    id: 'spine-rehab',
    title: 'Phục hồi cột sống & Lưng dưới',
    description: 'Dành cho học viên đau mỏi lưng dưới, thoát vị đĩa đệm nhẹ hoặc căng cứng cơ',
    subjective: 'Học viên chia sẻ mức độ đau lưng (thang điểm 1-10), thời điểm đau nhiều nhất trong ngày và tiền sử chấn thương.',
    objective: 'Biên độ gập duỗi cột sống, kiểm tra độ cân bằng hai vai và khung chậu, tư thế đứng tự nhiên.',
    assessment: 'Đánh giá mức độ căng thẳng cơ thắt lưng chậu, tiến triển khả năng chịu lực qua các tư thế cơ bản.',
    plan: 'Tập trung bài tập Cat-Cow, Bridge pose, kéo giãn gân kheo. Tránh gập người đột ngột. Tái khám sau 3 buổi.',
  },
  {
    id: 'posture-alignment',
    title: 'Căn chỉnh tư thế & Khớp vai',
    description: 'Đánh giá gù lưng nhẹ (upper crossed syndrome), căng cổ vai gáy dân văn phòng',
    subjective: 'Cảm giác mỏi vai gáy sau giờ làm việc, tê nhức nhẹ cánh tay khi ngồi máy tính lâu.',
    objective: 'Góc nghiêng đầu về trước, độ mở ngực, biên độ xoay ngoài và nâng cánh tay qua đầu.',
    assessment: 'Cơ ngực căng chặt, cơ lưng trên và cơ trám bị yếu, hạn chế tầm vận động khớp vai.',
    plan: 'Các bài tập mở ngực trên con lăn foam roller, kích hoạt cơ lưng trên, nhắc nhở điều chỉnh tư thế công sở.',
  },
  {
    id: 'prenatal-wellness',
    title: 'Yoga Mẹ bầu & Sức khỏe thai kỳ',
    description: 'Theo dõi thể trạng mẹ bầu theo từng tam cá nguyệt',
    subjective: 'Tuần thai hiện tại, mức độ năng lượng, cảm giác khó thở hoặc đau khớp háng, chuột rút.',
    objective: 'Huyết áp trước buổi tập, nhịp tim nghỉ, mức độ sưng phù cổ chân, tư thế nâng đỡ bụng bầu.',
    assessment: 'Khả năng hô hấp sâu và thư giãn khung sàn chậu tốt, không có dấu hiệu bất thường.',
    plan: 'Tập thở Pranayama nhẹ nhàng, tư thế góc cố định hỗ trợ gối bolster, nằm nghiêng trái khi thư giãn Savasana.',
  },
  {
    id: 'general-therapy',
    title: 'Trị liệu tổng quát 1:1',
    description: 'Phiếu ghi chú khám và theo dõi trị liệu cá nhân tiêu chuẩn',
    subjective: 'Mục tiêu buổi tập của học viên, phản ứng sau buổi tập trước, giấc ngủ và chế độ sinh hoạt.',
    objective: 'Quan sát nhịp thở, độ thăng bằng, sức bền nhóm cơ cốt lõi (core).',
    assessment: 'Mức độ tiếp thu bài tập, khả năng điều chỉnh biên độ an toàn.',
    plan: 'Kế hoạch luyện tập tuần tới, các động tác học viên tự thực hiện tại nhà 15 phút mỗi ngày.',
  },
]

export class CustomerNoteService {
  /**
   * Create a CustomerNote with tenant isolation.
   */
  static async createNote(input: CreateNoteInput) {
    if (!input.organizationId) {
      throw new Error('organizationId is required')
    }
    const isSoap = input.noteType === 'SOAP'
    const bodyContent = input.body?.trim() || (isSoap ? `Ghi chú SOAP: ${input.assessment?.slice(0, 100) || 'Buổi trị liệu'}` : '')
    if (!bodyContent && !isSoap) {
      throw new Error('Note body cannot be empty')
    }

    return withTenantContext(input.organizationId, async (tx) => {
      // Verify tenant ownership of customer
      const customer = await tx.customerProfile.findFirst({
        where: { id: input.customerId, organizationId: input.organizationId, deletedAt: null },
      })

      if (!customer) {
        throw new Error('CustomerProfile not found or access denied')
      }

      return tx.customerNote.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.customerId,
          body: bodyContent,
          isSensitive: !!input.isSensitive,
          authorUserId: input.authorUserId || null,
          authorName: input.authorName,
          noteType: input.noteType || 'GENERAL',
          subjective: input.subjective || null,
          objective: input.objective || null,
          assessment: input.assessment || null,
          plan: input.plan || null,
          appointmentId: input.appointmentId || null,
          classSessionId: input.classSessionId || null,
        },
      })
    })
  }

  /**
   * List notes for a Customer with sensitive note protection.
   * If includeSensitive is false, sensitive notes are strictly hidden.
   */
  static async listNotes(organizationId: string, customerId: string, includeSensitive = false) {
    const whereClause: import('@stuvin/db').Prisma.CustomerNoteWhereInput = {
      organizationId,
      customerId,
      deletedAt: null,
      ...(includeSensitive ? {} : { isSensitive: false }),
    }

    return withTenantContext(organizationId, async (tx) => {
      return tx.customerNote.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
      })
    })
  }

  /**
   * Update note body or SOAP fields (prohibited if locked).
   */
  static async updateNote(
    organizationId: string,
    noteId: string,
    updates: {
      body?: string
      subjective?: string
      objective?: string
      assessment?: string
      plan?: string
    }
  ) {
    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.customerNote.findFirst({
        where: { id: noteId, organizationId, deletedAt: null },
      })

      if (!existing) {
        throw new Error('CustomerNote not found or access denied')
      }

      if (existing.isLocked) {
        throw new Error('Ghi chú đã được khóa pháp lý, không thể chỉnh sửa.')
      }

      const newBody = updates.body !== undefined ? updates.body.trim() : existing.body

      return tx.customerNote.update({
        where: { id: noteId },
        data: {
          body: newBody,
          subjective: updates.subjective !== undefined ? updates.subjective : existing.subjective,
          objective: updates.objective !== undefined ? updates.objective : existing.objective,
          assessment: updates.assessment !== undefined ? updates.assessment : existing.assessment,
          plan: updates.plan !== undefined ? updates.plan : existing.plan,
          editedAt: new Date(),
        },
      })
    })
  }

  /**
   * Lock a note for legal/compliance purposes (prohibits future editing/deletion).
   */
  static async lockNote(organizationId: string, noteId: string, userId: string, userName: string) {
    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.customerNote.findFirst({
        where: { id: noteId, organizationId, deletedAt: null },
      })

      if (!existing) {
        throw new Error('CustomerNote not found or access denied')
      }

      if (existing.isLocked) {
        return existing
      }

      return tx.customerNote.update({
        where: { id: noteId },
        data: {
          isLocked: true,
          lockedAt: new Date(),
          lockedBy: userId,
          lockedByName: userName,
        },
      })
    })
  }

  /**
   * Clone / duplicate an existing note into a new note for the current or next session.
   */
  static async cloneNote(
    organizationId: string,
    noteId: string,
    targetCustomerId?: string,
    authorUserId?: string,
    authorName?: string
  ) {
    return withTenantContext(organizationId, async (tx) => {
      const original = await tx.customerNote.findFirst({
        where: { id: noteId, organizationId, deletedAt: null },
      })

      if (!original) {
        throw new Error('Original CustomerNote not found or access denied')
      }

      const custId = targetCustomerId || original.customerId
      const author = authorName || original.authorName

      return tx.customerNote.create({
        data: {
          organizationId,
          customerId: custId,
          body: `${original.body} (Bản sao)`,
          isSensitive: original.isSensitive,
          authorUserId: authorUserId || original.authorUserId,
          authorName: author,
          noteType: original.noteType,
          subjective: original.subjective,
          objective: original.objective,
          assessment: original.assessment,
          plan: original.plan,
          appointmentId: null,
          classSessionId: null,
          isLocked: false,
        },
      })
    })
  }

  /**
   * Archive / soft-delete a CustomerNote (prohibited if locked).
   */
  static async archiveNote(organizationId: string, noteId: string, actorUserId?: string) {
    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.customerNote.findFirst({
        where: { id: noteId, organizationId, deletedAt: null },
      })

      if (!existing) {
        throw new Error('CustomerNote not found or access denied')
      }

      if (existing.isLocked) {
        throw new Error('Ghi chú đã được khóa pháp lý, không thể xóa.')
      }

      return tx.customerNote.update({
        where: { id: noteId },
        data: {
          deletedAt: new Date(),
          deletedBy: actorUserId || null,
        },
      })
    })
  }

  /**
   * List all notes in an organization with customer details & search.
   */
  static async listOrganizationNotes(
    organizationId: string,
    options?: {
      search?: string
      noteType?: string
      includeSensitive?: boolean
      limit?: number
      offset?: number
    }
  ) {
    const { search, noteType, includeSensitive = true, limit = 50, offset = 0 } = options || {}
    const where: import('@stuvin/db').Prisma.CustomerNoteWhereInput = {
      organizationId,
      deletedAt: null,
      ...(noteType ? { noteType } : {}),
      ...(includeSensitive ? {} : { isSensitive: false }),
      ...(search
        ? {
            OR: [
              { body: { contains: search, mode: 'insensitive' } },
              { subjective: { contains: search, mode: 'insensitive' } },
              { objective: { contains: search, mode: 'insensitive' } },
              { assessment: { contains: search, mode: 'insensitive' } },
              { plan: { contains: search, mode: 'insensitive' } },
              { authorName: { contains: search, mode: 'insensitive' } },
              { customer: { fullName: { contains: search, mode: 'insensitive' } } },
              { customer: { phone: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    }

    return withTenantContext(organizationId, async (tx) => {
      const [items, total] = await Promise.all([
        tx.customerNote.findMany({
          where,
          include: {
            customer: {
              select: { id: true, fullName: true, phone: true, email: true, avatarUrl: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset,
        }),
        tx.customerNote.count({ where }),
      ])

      return { items, total }
    })
  }
}
