import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const [databaseName, ...testFiles] = process.argv.slice(2)
if (!databaseName || !/^stuvin_web_gate_[a-z0-9_]+$/.test(databaseName)) {
  throw new Error('Pass an existing stuvin_web_gate_* database name')
}

const env = { ...process.env, NODE_ENV: 'test' }
env.BETTER_AUTH_URL = 'http://localhost:4000'
env.NEXT_PUBLIC_APP_URL = 'http://localhost:4000'
for (const key of ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL']) {
  if (!env[key]) throw new Error(`${key} is required`)
  const url = new URL(env[key])
  const expectedUser = key === 'APP_DATABASE_URL' ? 'stuvin_app' : key === 'PLATFORM_DATABASE_URL' ? 'stuvin_platform_admin' : 'stuvin'
  if (decodeURIComponent(url.username) !== expectedUser) {
    throw new Error(`${key} must use the ${expectedUser} PostgreSQL role for this certification gate`)
  }
  if (url.pathname !== '/stuvin_dev') {
    throw new Error(`${key} must point to the local stuvin_dev source before replacing it with a test clone`)
  }
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error(`${key} must use a local PostgreSQL host`)
  }
  url.pathname = `/${databaseName}`
  env[key] = url.toString()
}

// This gate must never contact production integrations while executing fixtures.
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

const args = ['--filter', 'web', 'exec', 'vitest', 'run', '--passWithNoTests', ...testFiles]
const child = spawn('pnpm', args, { env, stdio: 'inherit' })
child.on('error', (error) => {
  console.error('Could not start Web tests:', error.message)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) console.error(`Web tests stopped by ${signal}`)
  process.exitCode = code ?? 1
})
