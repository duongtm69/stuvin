import { platformPrisma as prisma } from '../packages/db/src/index.ts'
import { IntakeFormService } from '../packages/customer/src/intake-form.service.ts'

async function run() {
  console.log('--- Testing Intake Forms Real DB Lifecycle ---')
  const org = await prisma.organization.findFirst({ where: { deletedAt: null } })
  if (!org) throw new Error('No organization found')

  // 1. Create Intake Form
  const form = await IntakeFormService.createForm({
    organizationId: org.id,
    title: 'Khảo sát thể trạng học viên thử nghiệm',
    description: 'Biểu mẫu kiểm tra tự động trước buổi tập',
    fields: [
      { id: 'f1', label: 'Tiền sử chấn thương', type: 'TEXTAREA', required: true },
      { id: 'f2', label: 'Kinh nghiệm Yoga', type: 'SELECT', required: true, options: ['Mới bắt đầu', 'Nâng cao'] },
      { id: 'f3', label: 'Cam kết miễn trừ trách nhiệm', type: 'WAIVER', required: true, waiverText: 'Tôi đồng ý miễn trừ trách nhiệm.' },
    ],
    isPublished: true,
    isRequired: true,
  })
  console.log('✓ Created Intake Form:', { id: form.id, title: form.title, fieldsCount: (form.fields as any[]).length })

  // 2. Query Form
  const fetched = await IntakeFormService.getForm(org.id, form.id)
  if (fetched.title !== form.title) throw new Error('Fetched form title mismatch')
  console.log('✓ Successfully retrieved Intake Form by ID')

  // 3. Submit Form
  const submission = await IntakeFormService.submitForm({
    organizationId: org.id,
    formId: form.id,
    customerName: 'Trần Văn Kiểm Thử',
    customerPhone: '0988776655',
    customerEmail: 'test_student@example.com',
    responses: {
      f1: 'Không có tiền sử phẫu thuật, hơi mỏi lưng khi ngồi văn phòng',
      f2: 'Mới bắt đầu',
      f3: true,
    },
    signatureUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  })
  console.log('✓ Submitted Intake Form:', {
    submissionId: submission.id,
    customerName: submission.customerName,
    status: submission.status,
    hasSignature: Boolean(submission.signatureUrl),
  })

  // 4. List Submissions
  const subs = await IntakeFormService.listSubmissions(org.id, { formId: form.id })
  if (subs.total < 1) throw new Error('Submission list empty!')
  console.log('✓ Listed submissions for form: total =', subs.total)

  // 5. Review Submission
  const reviewed = await IntakeFormService.markReviewed(org.id, submission.id, 'Quản lý Studio')
  if (reviewed.status !== 'REVIEWED' || !reviewed.reviewedBy) throw new Error('Submission review failed')
  console.log('✓ Marked submission reviewed:', { status: reviewed.status, reviewer: reviewed.reviewedBy })

  // 6. Cleanup
  await prisma.intakeFormSubmission.deleteMany({ where: { formId: form.id } })
  await prisma.intakeForm.delete({ where: { id: form.id } })
  console.log('✓ Cleaned up test form and submissions')
  console.log('--- Intake Forms Lifecycle Passed 100% ---')
}

run()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
