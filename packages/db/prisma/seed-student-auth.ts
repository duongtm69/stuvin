/**
 * seed-student-auth.ts — Provisions User & Account credentials for student acceptance testing
 */
import { PrismaClient } from '../src/index.js'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  console.log('🌱 Creating student credentials for pilot-studio...')

  const passwordHash = await bcrypt.hash('Password123!', 10)

  const org = await prisma.organization.findUnique({
    where: { slug: 'pilot-studio' },
  })

  if (!org) throw new Error('pilot-studio org not found')

  const students = [
    { name: 'Nguyễn Thu Hà', email: 'thuha.nguyen@gmail.com' },
    { name: 'Trần Minh Quang', email: 'minhquang.tran@outlook.com' },
    { name: 'Lê Hoàng Yến', email: 'hoangyen.le@gmail.com' },
    { name: 'Vũ Đức Thịnh', email: 'ducthinh.vu@yahoo.com' },
    { name: 'Phạm Bảo Châu', email: 'baochau.pham@icloud.com' },
  ]

  for (const s of students) {
    const user = await prisma.user.upsert({
      where: { email: s.email },
      update: { name: s.name, emailVerified: true },
      create: { email: s.email, name: s.name, emailVerified: true },
    })

    await prisma.account.upsert({
      where: { id: `account_${user.id}` },
      update: { password: passwordHash },
      create: {
        id: `account_${user.id}`,
        userId: user.id,
        accountId: user.id,
        providerId: 'credential',
        password: passwordHash,
      },
    })

    // Link User ID to CustomerProfile
    await prisma.customerProfile.updateMany({
      where: { organizationId: org.id, email: s.email },
      data: { userId: user.id },
    })

    console.log(`✅ Student account created: ${s.email} / Password123!`)
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
