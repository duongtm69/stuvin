import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@stuvin/db'
import { assertIsolatedDatabase } from './isolated-database'
/** A real, tenant-scoped database rejection; always remove our own trigger, including on assertion failure. */
export async function withFinanceAuditFault(organizationId: string, run: () => Promise<void>) {
  assertIsolatedDatabase()
  if (!/^[A-Za-z0-9_]+$/.test(organizationId)) throw new Error('Unsafe test organization identifier')
  const name = `mi_fault_${randomUUID().replaceAll('-', '')}`
  const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
  try {
    const rows = await owner.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
    if (!rows[0]?.ownership?.startsWith('STUVIN isolated ')) throw new Error('Audit fault requires an owned clone')
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'STUVIN deliberate audit rollback fixture'; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE INSERT ON audit_logs_business FOR EACH ROW WHEN (NEW."organizationId"='${organizationId}') EXECUTE FUNCTION ${name}()`)
    await run()
  } finally {
    try {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON audit_logs_business`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${name}()`)
    } finally { await owner.$disconnect() }
  }
}
