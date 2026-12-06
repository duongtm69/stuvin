import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [databaseName, port, ...specs] = process.argv.slice(2)
if (!databaseName || !/^stuvin_web_gate_[a-z0-9_]+$/.test(databaseName)) {
  throw new Error('Pass an existing stuvin_web_gate_* database name')
}
if (!port || !/^\d+$/.test(port) || Number(port) < 1024 || Number(port) > 65535) {
  throw new Error('Pass the isolated Web server port')
}
if (specs.length === 0) throw new Error('Pass at least one Playwright spec path')

const env = { ...process.env, CI: '1', NODE_ENV: 'test' }
for (const key of ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL']) {
  if (!env[key]) throw new Error(`${key} is required`)
  const url = new URL(env[key])
  const expectedUser = key === 'APP_DATABASE_URL' ? 'stuvin_app' : key === 'PLATFORM_DATABASE_URL' ? 'stuvin_platform_admin' : 'stuvin'
  if (decodeURIComponent(url.username) !== expectedUser) {
    throw new Error(`${key} must use the ${expectedUser} PostgreSQL role for this certification gate`)
  }
  if (url.pathname !== '/stuvin_dev' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error(`${key} must point to local stuvin_dev before selecting a test clone`)
  }
  url.pathname = `/${databaseName}`
  env[key] = url.toString()
}
for (const key of Object.keys(env)) {
  if (/^(MARKETING_RESEND_|RESEND_|BREVO_|R2_|STRIPE_|TWILIO_|TELNYX_|ZALO_|SEPAY_|FIREBASE_|FCM_|GEMINI_|OPENAI_)/.test(key)) {
    env[key] = ''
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
env.STUVIN_TEST_SERVER_PORT = port
env.STUVIN_TEST_SERVER_ENV = 'production'
env.BETTER_AUTH_URL = `http://localhost:${port}`
env.NEXT_PUBLIC_APP_URL = `http://localhost:${port}`
env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --require=${join(dirname(fileURLToPath(import.meta.url)), 'block-test-http-egress.cjs')}`.trim()

const child = spawn('pnpm', ['--filter', 'web', 'exec', 'playwright', 'test', ...specs, '--reporter=line'], {
  env,
  stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}
child.on('error', (error) => {
  console.error('Could not start isolated Playwright tests:', error.message)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) console.error(`Isolated Playwright tests stopped by ${signal}`)
  process.exitCode = code ?? 1
})
