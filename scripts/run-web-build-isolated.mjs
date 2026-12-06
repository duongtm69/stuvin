import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [databaseName, workspace = 'web'] = process.argv.slice(2)
if (!['web', 'admin', '@stuvin/worker', '@stuvin/mobile'].includes(workspace)) {
  throw new Error('Select web, admin, @stuvin/worker or @stuvin/mobile for the isolated build')
}
if (!/^stuvin_web_gate_[a-z0-9_]+$/.test(databaseName ?? '')) {
  throw new Error('Pass an existing isolated stuvin_web_gate_* database name')
}
const env = { ...process.env, NODE_ENV: 'production' }
for (const key of ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL']) {
  if (!env[key]) throw new Error(`${key} is required`)
  const url = new URL(env[key])
  const user = key === 'APP_DATABASE_URL' ? 'stuvin_app' : key === 'PLATFORM_DATABASE_URL' ? 'stuvin_platform_admin' : 'stuvin'
  if (decodeURIComponent(url.username) !== user || url.pathname !== '/stuvin_dev'
    || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error(`${key} must use the ${user} role on the local source database`)
  }
  url.pathname = `/${databaseName}`
  env[key] = url.toString()
}
// Empty values prevent Next.js from loading provider credentials from .env.local.
for (const key of Object.keys(env)) {
  if (/^(MARKETING_RESEND_|RESEND_|BREVO_|R2_|STRIPE_|TWILIO_|TELNYX_|ZALO_|SEPAY_|FIREBASE_|FCM_|GEMINI_|OPENAI_)/.test(key)) env[key] = ''
}
env.EMAIL_PROVIDER = 'console'
env.AUTH_TRUSTED_PROXY_SECRET = ''
env.EMAIL_PAYLOAD_ENCRYPTION_KEY = ''
env.EMAIL_PAYLOAD_ENCRYPTION_KEY_ID = ''
env.EMAIL_PAYLOAD_PREVIOUS_KEYS = ''
env.EMAIL_RESEND_WEBHOOK_SECRET = ''
env.EMAIL_RESEND_WEBHOOK_PREVIOUS_SECRET = ''
env.PRIVACY_EXPORT_ENCRYPTION_KEY = ''
env.MARKETING_RESEND_WEBHOOK_SECRET = ''
env.RESEND_API_KEY = ''
env.EMAIL_RESEND_READ_API_KEY = ''
env.E2E_TEST = 'false'
env.NEXT_PUBLIC_E2E = 'false'
env.ALLOW_LOCAL_DATABASE = 'true'
if (workspace === '@stuvin/mobile') {
  env.CI = '1'
  env.EXPO_OFFLINE = '1'
  env.EXPO_NO_TELEMETRY = '1'
}
const guard = join(dirname(fileURLToPath(import.meta.url)), 'block-test-http-egress.cjs')
env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --require=${guard}`.trim()
const child = spawn('pnpm', ['--filter', workspace, 'build'], { env, stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('error', (error) => {
  console.error(`Could not build isolated ${workspace}:`, error.message)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) console.error(`Isolated ${workspace} build stopped by ${signal}`)
  process.exitCode = code ?? 1
})
