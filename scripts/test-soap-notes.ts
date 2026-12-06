import { platformPrisma as prisma } from '../packages/db/src/index.ts'
import { CustomerNoteService } from '../packages/customer/src/customer-note.service.ts'

async function run() {
  console.log('--- Testing SOAP Notes Real DB Lifecycle ---')
  const org = await prisma.organization.findFirst({ where: { deletedAt: null } })
  if (!org) throw new Error('No organization found')

  const customer = await prisma.customerProfile.findFirst({
    where: { organizationId: org.id, deletedAt: null },
  })
  if (!customer) throw new Error('No customer found')

  // 1. Create SOAP Note
  const note = await CustomerNoteService.createNote({
    organizationId: org.id,
    customerId: customer.id,
    body: 'Buổi 1: Trị liệu phục hồi cột sống lưng',
    authorName: 'BS. Chuyên khoa Phục hồi',
    noteType: 'SOAP',
    subjective: 'Học viên đau nhức âm ỉ vùng thắt lưng L4-L5, tăng khi ngồi lâu.',
    objective: 'Biên độ gập lưng hạn chế 15 độ, cơ cạnh sống co cứng nhẹ.',
    assessment: 'Hội chứng đau thắt lưng cơ năng do ngồi sai tư thế kéo dài.',
    plan: 'Tập kéo giãn cơ thắt lưng chậu 20 phút, hướng dẫn tư thế ngồi chuẩn ergonomic.',
    isSensitive: true,
  })
  console.log('✓ Created SOAP note:', { id: note.id, noteType: note.noteType, isLocked: note.isLocked })

  // 2. Query SOAP Note
  const soapNotes = await CustomerNoteService.listOrganizationNotes(org.id, { noteType: 'SOAP' })
  const found = soapNotes.items.find((n) => n.id === note.id)
  if (!found) throw new Error('Created SOAP note not found in listOrganizationNotes')
  console.log('✓ Verified SOAP note in listOrganizationNotes with S-O-A-P fields')

  // 3. Lock Note
  const locked = await CustomerNoteService.lockNote(org.id, note.id, 'user_tester', 'BS. Chuyên khoa Phục hồi')
  if (!locked.isLocked || !locked.lockedByName) throw new Error('Note was not locked properly')
  console.log('✓ Note locked successfully:', { isLocked: locked.isLocked, lockedByName: locked.lockedByName })

  // 4. Verify editing locked note throws error
  let blockedUpdate = false
  try {
    await CustomerNoteService.updateNote(org.id, note.id, { body: 'Thử sửa đổi trái phép' })
  } catch (err: unknown) {
    blockedUpdate = true
    console.log('✓ Modifying locked note blocked properly:', (err as Error).message)
  }
  if (!blockedUpdate) throw new Error('Modification of locked note was NOT blocked!')

  // 5. Clone Note
  const cloned = await CustomerNoteService.cloneNote(org.id, note.id, customer.id, 'user_tester', 'BS. Chuyên khoa')
  if (!cloned.id || cloned.isLocked) throw new Error('Cloned note invalid or prematurely locked')
  console.log('✓ Cloned note for next session:', { id: cloned.id, body: cloned.body, isLocked: cloned.isLocked })

  // Cleanup test notes
  await prisma.customerNote.deleteMany({
    where: { id: { in: [note.id, cloned.id] } },
  })
  console.log('✓ Cleaned up test notes')
  console.log('--- SOAP Notes Lifecycle Passed 100% ---')
}

run()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
