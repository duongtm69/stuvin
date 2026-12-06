import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [databaseName] = process.argv.slice(2)
if (!/^stuvin_web_gate_[a-z0-9_]+$/.test(databaseName ?? '')) {
  throw new Error('Pass an existing isolated stuvin_web_gate_* database name')
}

const env = { ...process.env, NODE_ENV: 'test' }
env.BETTER_AUTH_URL = 'http://localhost:4000'
env.NEXT_PUBLIC_APP_URL = 'http://localhost:4000'
for (const key of ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL']) {
  if (!env[key]) throw new Error(`${key} is required`)
  const url = new URL(env[key])
  const expectedUser = key === 'APP_DATABASE_URL' ? 'stuvin_app' : key === 'PLATFORM_DATABASE_URL' ? 'stuvin_platform_admin' : 'stuvin'
  if (decodeURIComponent(url.username) !== expectedUser || url.pathname !== '/stuvin_dev') {
    throw new Error(`${key} must use the ${expectedUser} role on local stuvin_dev before cloning`)
  }
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error(`${key} must point to local PostgreSQL`)
  }
  url.pathname = `/${databaseName}`
  env[key] = url.toString()
}

const redisUrl = new URL(env.REDIS_URL ?? '')
if (!['127.0.0.1', 'localhost'].includes(redisUrl.hostname) || redisUrl.port !== '6388') {
  throw new Error('REDIS_URL must point to the dedicated local test Redis on port 6388')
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

const child = spawn('pnpm', ['-r', '--no-bail', '--workspace-concurrency=1', '--if-present', 'test'], {
  env,
  stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}
child.on('error', (error) => {
  console.error('Could not start isolated monorepo tests:', error.message)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) console.error(`Isolated monorepo tests stopped by ${signal}`)
  process.exitCode = code ?? 1
})
