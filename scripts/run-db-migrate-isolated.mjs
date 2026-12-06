import { spawn } from 'node:child_process'

const databaseName = process.argv[2]
if (!/^stuvin_web_gate_[a-z0-9_]+$/.test(databaseName ?? '')) {
  throw new Error('Pass an existing isolated stuvin_web_gate_* database name')
}

const source = process.env.DATABASE_URL
if (!source) throw new Error('DATABASE_URL is required')
const url = new URL(source)
if (
  decodeURIComponent(url.username) !== 'stuvin' ||
  !['127.0.0.1', 'localhost'].includes(url.hostname) ||
  url.pathname !== '/stuvin_dev'
) {
  throw new Error('DATABASE_URL must use the local stuvin role and stuvin_dev source')
}
url.pathname = `/${databaseName}`

const child = spawn('pnpm', ['--filter', '@stuvin/db', 'exec', 'prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], {
  env: { ...process.env, DATABASE_URL: url.toString() },
  stdio: 'inherit',
})
child.on('error', (error) => {
  console.error('Could not start isolated migration:', error.message)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) console.error(`Isolated migration stopped by ${signal}`)
  process.exitCode = code ?? 1
})
