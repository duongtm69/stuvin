import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { IsolatedDatabasePreflightError, preflightIsolatedDatabase, preflightFailure, readPreflightOptions } from './lib/isolated-database-preflight.mjs'

const [packageName, databaseName, ...rawTestFiles] = process.argv.slice(2)
if (!/^@stuvin\/[a-z0-9-]+$/.test(packageName ?? '') && !['admin', 'web'].includes(packageName)) {
  throw new Error('Pass a @stuvin/* package name, admin or web')
}
if (!/^stuvin_web_gate_[a-z0-9_]+$/.test(databaseName ?? '')) {
  throw new Error('Pass an existing isolated stuvin_web_gate_* database name')
}

const env = { ...process.env, NODE_ENV: 'test' }
let ownership, testFiles
try { ({ ownership, testFiles } = readPreflightOptions(rawTestFiles)) }
catch (error) { console.error(JSON.stringify(preflightFailure(error, databaseName))); process.exit(1) }
try { for (const key of ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL']) {
  if (!env[key]) throw new Error(`${key} is required`)
  const url = new URL(env[key])
  const expectedUser = key === 'APP_DATABASE_URL' ? 'stuvin_app' : key === 'PLATFORM_DATABASE_URL' ? 'stuvin_platform_admin' : 'stuvin'
  if (decodeURIComponent(url.username) !== expectedUser || url.pathname !== '/stuvin_dev') {
    throw new Error(`${key} must use the ${expectedUser} role on the local stuvin_dev source`)
  }
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error(`${key} must use a local PostgreSQL host`)
  }
  url.pathname = `/${databaseName}`
  env[key] = url.toString()
} } catch {
  console.error(JSON.stringify(preflightFailure(new IsolatedDatabasePreflightError('PREFLIGHT_SOURCE_ENV_INVALID'), databaseName)))
  process.exit(1)
}

for (const key of Object.keys(env)) {
  if (/^(MARKETING_RESEND_|RESEND_|BREVO_|R2_|STRIPE_|TWILIO_|TELNYX_|ZALO_|SEPAY_|FIREBASE_|FCM_|GEMINI_|OPENAI_)/.test(key)) {
    delete env[key]
  }
}
env.EMAIL_PROVIDER = 'console'
env.AUTH_TRUSTED_PROXY_SECRET = ''
env.EMAIL_PAYLOAD_ENCRYPTION_KEY = ''
env.EMAIL_PAYLOAD_ENCRYPTION_KEY_ID = ''
env.EMAIL_PAYLOAD_PREVIOUS_KEYS = ''
env.EMAIL_RESEND_WEBHOOK_SECRET = ''
env.EMAIL_RESEND_WEBHOOK_PREVIOUS_SECRET = ''
env.MARKETING_RESEND_WEBHOOK_SECRET = ''
env.RESEND_API_KEY = ''
env.EMAIL_RESEND_READ_API_KEY = ''
const egressGuard = join(dirname(fileURLToPath(import.meta.url)), 'block-test-http-egress.cjs')
env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --require=${egressGuard}`.trim()

if (env.TEST_USE_APP_ROLE === 'true') {
  try {
    const { PrismaClient } = createRequire(new URL('../packages/db/package.json', import.meta.url))('@prisma/client')
    const result = await preflightIsolatedDatabase({ env, database: databaseName, ownership,
      // Current owned platform fixture role is nonsuper but deliberately BYPASSRLS.
      // This is verified explicitly; it is not a least-privilege certification.
      expectedPlatformBypassRls: true, createClient: url => new PrismaClient({ datasourceUrl: url }) })
    console.log(JSON.stringify(result))
  } catch (error) {
    console.error(JSON.stringify(preflightFailure(error, databaseName)))
    process.exit(1)
  }
}

// Use the package's exact test command when its normal parallelism is part of
// the regression oracle (for example concurrent catalog and DDL setup checks).
const packageScript = testFiles[0] === '--package-script'
if (packageScript) testFiles.shift()
const args = packageScript
  ? ['--filter', packageName, 'test', ...testFiles]
  : ['--filter', packageName, 'exec', 'vitest', 'run', '--exclude=**/dist/**', '--passWithNoTests', '--fileParallelism=false', ...testFiles]
const child = spawn('pnpm', args, { env, stdio: 'inherit' })
child.on('error', (error) => {
  console.error('Could not start package tests:', error.message)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) console.error(`Package tests stopped by ${signal}`)
  process.exitCode = code ?? 1
})
