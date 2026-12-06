import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [databaseName, ...extra] = process.argv.slice(2)
if (!/^stuvin_web_gate_[a-z0-9_]+$/.test(databaseName ?? '') || extra.length) {
  throw new Error('Pass one existing isolated stuvin_web_gate_* clone database name')
}
if (process.env.TEST_USE_APP_ROLE !== 'true') throw new Error('Recovery verification requires the real application role')
const env = { ...process.env }
for (const [key, role] of [
  ['DATABASE_URL', 'stuvin'],
  ['APP_DATABASE_URL', 'stuvin_app'],
  ['PLATFORM_DATABASE_URL', 'stuvin_platform_admin'],
]) {
  const source = new URL(env[key] ?? '')
  if (decodeURIComponent(source.username) !== role || source.pathname !== '/stuvin_dev'
    || !['127.0.0.1', 'localhost'].includes(source.hostname) || source.port !== '5434'
    || !['postgres:', 'postgresql:'].includes(source.protocol)) {
    throw new Error(`${key} must use the expected role on the local5434 source before selecting the clone`)
  }
  source.pathname = `/${databaseName}`
  env[key] = source.toString()
}
const root = dirname(dirname(fileURLToPath(import.meta.url)))
env.PG_CONTAINER = 'stuvin_local_postgres'
env.PG_CONTAINER_PORT = '5432'
env.STUVIN_RUN_RECOVERY_INTEGRATION = 'true'
env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --require=${join(root, 'scripts/block-test-http-egress.cjs')}`.trim()
const child = spawn(process.execPath, ['--test', join(root, 'scripts/db-recovery.integration.test.mjs')], {
  cwd: root, env, stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('error', () => {
  process.stderr.write('Could not start isolated database recovery verification\n')
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) process.stderr.write(`Isolated recovery stopped by ${signal}\n`)
  process.exitCode = code ?? 1
})
