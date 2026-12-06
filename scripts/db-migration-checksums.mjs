import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

const [directory, ...extra] = process.argv.slice(2)
if (!directory || extra.length) throw new Error('Pass the migration directory')
let verified = 0
for (const line of readFileSync(0, 'utf8').split(/\r?\n/)) {
  if (!line) continue
  const [name, checksum, ...unexpected] = line.split('\t')
  if (unexpected.length || !/^[A-Za-z0-9_-]+$/.test(name) || !/^[a-f0-9]{64}$/.test(checksum ?? '')) {
    throw new Error('Invalid completed migration metadata')
  }
  const bytes = readFileSync(join(directory, name, 'migration.sql'))
  if (createHash('sha256').update(bytes).digest('hex') !== checksum) throw new Error(`Applied migration checksum differs: ${name}`)
  verified++
}
process.stdout.write(`Verified ${verified} completed migration checksums.\n`)
