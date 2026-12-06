import fs from 'node:fs'
import path from 'node:path'
import { platformPrisma as prisma } from '../packages/db/src/index.ts'

async function main() {
  console.log('--- Applying migration: 20261015010000_soap_notes_intake_forms_and_lms ---')
  const sqlPath = path.join(
    import.meta.dirname,
    '../packages/db/prisma/migrations/20261015010000_soap_notes_intake_forms_and_lms/migration.sql',
  )
  const sql = fs.readFileSync(sqlPath, 'utf-8')

  // Split and execute statements
  const statements = sql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)

  for (const statement of statements) {
    try {
      await prisma.$executeRawUnsafe(statement)
      console.log('✓ Executed:', statement.slice(0, 60).replace(/\n/g, ' ') + '...')
    } catch (err: unknown) {
      console.error('Error executing statement:', (err as Error).message)
      throw err
    }
  }

  console.log('--- Migration executed successfully ---')
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
