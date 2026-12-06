import { createRequire } from 'node:module'

const { PrismaClient } = createRequire(new URL('../packages/db/package.json', import.meta.url))('@prisma/client')
const url = new URL(process.env.DATABASE_URL)
const db = new PrismaClient({ datasourceUrl: url.toString(), log: [] })
try {
  // Verify the supplied host URL and credentials, not Docker's potentially trusted loopback login.
  const [connection] = await db.$queryRaw`SELECT current_database() AS database, current_user AS username`
  if (connection?.database !== decodeURIComponent(url.pathname.slice(1)) || connection?.username !== decodeURIComponent(url.username)) {
    throw new Error('Migration connection identity mismatch')
  }
  process.stdout.write('Migration endpoint connection and role verified.\n')
} catch (error) {
  const code = error?.code ?? error?.errorCode
  // Prisma 6 can omit errorCode for initialization failures; retain a precise,
  // internal-only fallback for its standard authentication diagnostic.
  const authenticationFailure = code === 'P1000' || (error?.name === 'PrismaClientInitializationError'
    && /Authentication failed against database server|password authentication failed|SASL authentication failed/i.test(String(error?.message ?? '')))
  process.stderr.write(authenticationFailure
    ? '[ERROR] Migration endpoint authentication failed\n'
    : '[ERROR] Migration endpoint connection or identity check failed\n')
  process.exitCode = 1
} finally {
  await db.$disconnect()
}
