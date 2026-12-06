import { prisma } from '@stuvin/db'
import { resolveUserWorkspaces } from '@stuvin/auth'

async function run() {
  const cust = await prisma.user.findUnique({ where: { email: 'customer@stuvin.com' } })
  if (cust) {
    const ws = await resolveUserWorkspaces(cust.id)
    console.log('Customer Workspaces for customer@stuvin.com:', ws)
  }

  const host = await prisma.user.findUnique({ where: { email: 'duong@stuvin.com' } })
  if (host) {
    const ws = await resolveUserWorkspaces(host.id)
    console.log('Host/Customer Workspaces for duong@stuvin.com:', ws)
  }
}

run().finally(() => prisma.$disconnect())











