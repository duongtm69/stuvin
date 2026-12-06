/**
 * packages/db/src/seed-pilot-password.ts
 *
 * Creates a Better Auth email+password account for the pilot studio owner.
 * Ensures both User and Account (credential) records exist in DB.
 * Only for local development / staging environments.
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { assertDemoSeedSafe } from './demo-seed-guard'

// Auto-load .env
if (!process.env.DATABASE_URL) {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(__dirname, '../../../.env'),
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try { process.loadEnvFile(p); if (process.env.DATABASE_URL) break } catch { /* ignore */ }
    }
  }
}

const prisma = new PrismaClient()

const PILOT_EMAIL = 'owner@pilotstudio.vn'
const PILOT_PASSWORD = process.env.STUVIN_DEMO_SEED_PASSWORD || crypto.randomBytes(24).toString('base64url')
const PILOT_ORG_ID = 'org_pilot_studio'

async function createPilotAccount() {
  assertDemoSeedSafe()
  console.log(`\n🔑 Provisioning Better Auth account for ${PILOT_EMAIL}...`)

  // Check existing user and account
  const existingUser = await prisma.user.findFirst({
    where: { email: PILOT_EMAIL },
  })

  let targetUserId = existingUser?.id

  if (!existingUser) {
    // Call Better Auth signup API to create User + Account with hashed password
    const res = await fetch('http://localhost:4000/api/auth/sign-up/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'http://localhost:4000',
        'Referer': 'http://localhost:4000/',
      },
      body: JSON.stringify({
        email: PILOT_EMAIL,
        password: PILOT_PASSWORD,
        name: 'Pilot Studio Owner',
      }),
    })

    if (!res.ok) {
      const body = await res.json().catch(() => ({ message: res.statusText }))
      const msg = body?.message ?? body?.error ?? res.statusText
      console.error(`❌ Failed to create account via Better Auth: ${msg}`)
      process.exit(1)
    }

    const createdUser = await prisma.user.findFirst({ where: { email: PILOT_EMAIL } })
    if (!createdUser) {
      console.error('❌ User creation failed silently')
      process.exit(1)
    }
    targetUserId = createdUser.id
  }

  if (targetUserId) {
    const passwordHash = await bcrypt.hash(PILOT_PASSWORD, 10)
    const credential = await prisma.account.findFirst({
      where: { userId: targetUserId, providerId: 'credential' },
      select: { id: true },
    })
    if (credential) {
      await prisma.account.update({
        where: { id: credential.id },
        data: { accountId: PILOT_EMAIL, password: passwordHash },
      })
    } else {
      await prisma.account.create({
        data: { userId: targetUserId, accountId: PILOT_EMAIL, providerId: 'credential', password: passwordHash },
      })
    }

    // Link created user to Pilot Studio Organization as OWNER
    await prisma.membership.upsert({
      where: {
        userId_organizationId: {
          userId: targetUserId,
          organizationId: PILOT_ORG_ID,
        },
      },
      update: { role: 'ADMIN' },
      create: {
        id: 'mem_pilot_owner_studio',
        organizationId: PILOT_ORG_ID,
        userId: targetUserId,
        role: 'ADMIN',
      },
    })

    // Upsert Workspace & UserWorkspace
    let ws = await prisma.workspace.findFirst({
      where: { organizationId: PILOT_ORG_ID, type: 'STUDIO' },
    })
    if (!ws) {
      const org = await prisma.organization.findUnique({ where: { id: PILOT_ORG_ID } })
      ws = await prisma.workspace.create({
        data: {
          id: 'ws_pilot_studio',
          name: org?.name ?? 'Pilot Studio',
          slug: org?.slug ?? 'pilot-studio',
          organizationId: PILOT_ORG_ID,
          type: 'STUDIO',
        },
      })
    }

    await prisma.userWorkspace.upsert({
      where: {
        userId_workspaceId_role: {
          userId: targetUserId,
          workspaceId: ws.id,
          role: 'OWNER',
        },
      },
      update: { status: 'ACTIVE' },
      create: {
        id: 'uws_pilot_owner_studio',
        userId: targetUserId,
        workspaceId: ws.id,
        role: 'OWNER',
        status: 'ACTIVE',
      },
    })
  }

  console.log('✅ Better Auth Credential Account verified & linked successfully!')
  console.log(`   Email    : ${PILOT_EMAIL}`)
  console.log(`   Password : ${PILOT_PASSWORD}`)
  console.log(`   Org Role : ADMIN (Pilot Studio Acceptance)`)
  console.log(`\n🌐 Login at: http://pilot-studio.localhost:4000/login`)
}

createPilotAccount()
  .catch(err => {
    console.error('❌ Error:', err instanceof Error ? err.message : String(err))
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
