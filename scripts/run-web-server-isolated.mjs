import { spawn } from 'node:child_process'
import { isolatedEmailSendProfile } from './lib/isolated-email-send-profile.mjs'
import { Buffer } from 'node:buffer'
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [databaseName, port = '4001', mode = 'production', profile, workspace = 'web'] = process.argv.slice(2)
if (!['web', 'admin'].includes(workspace)) throw new Error('Select web or admin for the isolated server')
if (!databaseName || !/^stuvin_web_gate_[a-z0-9_]+$/.test(databaseName)) {
  throw new Error('Pass an existing stuvin_web_gate_* database name')
}
if (!/^\d+$/.test(port) || Number(port) < 1024 || Number(port) > 65535) {
  throw new Error('Pass an unprivileged TCP port')
}
if (!['production', 'development'].includes(mode)) {
  throw new Error('Mode must be production or development')
}
if (profile && !['member-webhook-signature', 'media-s3', 'marketing-delivery', 'email-receipt', 'email-send'].includes(profile)) throw new Error('Unknown isolated server profile')

const env = { ...process.env, NODE_ENV: mode }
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

// Keep these names present so Next.js does not reload live provider keys from .env.local.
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
env.STUVIN_TEST_EMAIL_SEND_MODE = ''
env.EMAIL_RESEND_READ_API_KEY = ''
env.PUSH_ENCRYPTION_KEY = ''
env.PRIVACY_EXPORT_ENCRYPTION_KEY = ''
if (env.STUVIN_TEST_EMAIL_PAYLOAD_ENCRYPTION_KEY) {
  const key = env.STUVIN_TEST_EMAIL_PAYLOAD_ENCRYPTION_KEY
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('Pass an isolated 32-byte email payload encryption key')
  env.EMAIL_PAYLOAD_ENCRYPTION_KEY = key
  env.EMAIL_PAYLOAD_ENCRYPTION_KEY_ID = 'isolated-email-v1'
  env.EMAIL_PROVIDER = 'resend'
  env.EMAIL_FROM = 'STUVIN <email-gate@example.invalid>'
}
if (profile === 'email-send') Object.assign(env, isolatedEmailSendProfile(env, databaseName))
if (env.STUVIN_TEST_PRIVACY_EXPORT_ENCRYPTION_KEY) {
  if (!/^[a-f0-9]{64}$/i.test(env.STUVIN_TEST_PRIVACY_EXPORT_ENCRYPTION_KEY)) throw new Error('Pass an isolated 32-byte hex privacy export encryption key')
  env.PRIVACY_EXPORT_ENCRYPTION_KEY = env.STUVIN_TEST_PRIVACY_EXPORT_ENCRYPTION_KEY
}
if (env.STUVIN_TEST_PUSH_ENCRYPTION_KEY) {
  const key = env.STUVIN_TEST_PUSH_ENCRYPTION_KEY
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('Pass an isolated 32-byte hex push encryption key')
  env.PUSH_ENCRYPTION_KEY = key
}
env.E2E_TEST = 'false'
env.NEXT_PUBLIC_E2E = 'false'
if (profile === 'marketing-delivery') {
  const secret = env.STUVIN_TEST_MARKETING_WEBHOOK_SECRET
  if (!secret?.startsWith('whsec_') || Buffer.from(secret.slice(6), 'base64').length !== 32) throw new Error('An isolated 32-byte marketing webhook signing secret is required')
  env.MARKETING_RESEND_WEBHOOK_SECRET = secret
}
if (profile === 'email-receipt') {
  const secret = env.STUVIN_TEST_EMAIL_RECEIPT_WEBHOOK_SECRET
  if (!secret?.startsWith('whsec_') || Buffer.from(secret.slice(6), 'base64').length !== 32) throw new Error('An isolated 32-byte email receipt signing secret is required')
  env.EMAIL_RESEND_WEBHOOK_SECRET = secret
  if (env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT) {
    const fixture = new URL(env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT)
    if (fixture.protocol !== 'http:' || !['127.0.0.1','localhost'].includes(fixture.hostname) || !fixture.port
      || fixture.username || fixture.password || fixture.pathname !== '/' || fixture.search || fixture.hash) throw new Error('Email lookup requires a plain HTTP loopback fixture origin')
    env.EMAIL_RESEND_READ_API_KEY = 'isolated-read-only-lookup-fixture'
  }
}
if (profile === 'media-s3') {
  const endpoint = new URL(env.STUVIN_TEST_S3_ENDPOINT ?? '')
  if (endpoint.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(endpoint.hostname)
    || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
    throw new Error('Media rehearsal requires a plain HTTP loopback S3 endpoint')
  }
  if (!/^stuvin-web-gate-[a-z0-9-]+$/.test(env.STUVIN_TEST_S3_BUCKET ?? '')
    || !env.STUVIN_TEST_S3_ACCESS_KEY || !env.STUVIN_TEST_S3_SECRET_KEY || !env.STUVIN_TEST_MEDIA_SIGNING_SECRET) {
    throw new Error('Media rehearsal requires isolated bucket credentials and signing secret')
  }
  // Prevent inherited credentials and Next.js dotenv loading from selecting a live bucket.
  for (const key of [
    'STORAGE_R2_BUCKET_NAME', 'STORAGE_R2_ACCESS_KEY_ID', 'STORAGE_R2_SECRET_ACCESS_KEY',
    'STORAGE_R2_ACCOUNT_ID', 'STORAGE_R2_ENDPOINT', 'STORAGE_R2_REGION', 'AWS_SESSION_TOKEN',
  ]) env[key] = ''
  env.S3_ENDPOINT = endpoint.toString()
  env.S3_BUCKET_NAME = env.STUVIN_TEST_S3_BUCKET
  env.AWS_ACCESS_KEY_ID = env.STUVIN_TEST_S3_ACCESS_KEY
  env.AWS_SECRET_ACCESS_KEY = env.STUVIN_TEST_S3_SECRET_KEY
  env.AWS_REGION = 'us-east-1'
  env.MEDIA_SIGNING_SECRET = env.STUVIN_TEST_MEDIA_SIGNING_SECRET
  env.MEDIA_STORAGE_DRIVER = 's3'
  env.E2E_TEST = 'false'
  env.NEXT_PUBLIC_E2E = 'false'
}
if (profile === 'member-webhook-signature') {
  // This key is deliberately invalid for provider network calls; signature verification is local.
  env.STRIPE_SECRET_KEY = 'sk_test_isolated_http_signature_only'
  env.STRIPE_MEMBER_WEBHOOK_SECRET = 'whsec_isolated_member_http_signature_only'
  env.STRIPE_MEMBER_WEBHOOK_MODE = 'test'
}
env.BETTER_AUTH_URL = `http://localhost:${port}`
env.NEXT_PUBLIC_APP_URL = `http://localhost:${port}`
if (workspace === 'admin') env.ADMIN_APP_URL = `http://localhost:${port}`
env.APP_DOMAIN = 'localhost'
env.ALLOW_LOCAL_DATABASE = 'true'
env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --require=${join(dirname(fileURLToPath(import.meta.url)), 'block-test-http-egress.cjs')}`.trim()

const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const webRoot = join(repositoryRoot, 'apps', workspace)
const standaloneRoot = join(webRoot, '.next/standalone/apps', workspace)
if (mode === 'production') {
  if (!existsSync(join(standaloneRoot, 'server.js'))) throw new Error('Build isolated Web before starting its standalone server')
  // Match the Docker runner: Next's standalone build does not copy these assets.
  cpSync(join(webRoot, 'public'), join(standaloneRoot, 'public'), { recursive: true })
  mkdirSync(join(standaloneRoot, '.next'), { recursive: true })
  cpSync(join(webRoot, '.next/static'), join(standaloneRoot, '.next/static'), { recursive: true })
  // Match the Docker runner's prisma-runtime copy using the generated native engines.
  const packageRequire = createRequire(join(repositoryRoot, 'packages/db/package.json'))
  const prismaRequire = createRequire(packageRequire.resolve('@prisma/client'))
  const engineRoot = dirname(prismaRequire.resolve('.prisma/client/default'))
  const engines = readdirSync(engineRoot).filter(name => /^(lib)?query_engine-.*\.node$/.test(name))
  if (!engines.length) throw new Error('Generate the Prisma native query engine before starting standalone Web')
  for (const target of [join(standaloneRoot, '.prisma/client'), join(standaloneRoot, '../.prisma/client'), join(standaloneRoot, '.next')]) {
    mkdirSync(target, { recursive: true })
    for (const engine of engines) cpSync(join(engineRoot, engine), join(target, engine))
  }
  env.PORT = port
  env.HOSTNAME = 'localhost'
}
const command = mode === 'production' ? process.execPath : 'pnpm'
const args = mode === 'production'
  ? [join(standaloneRoot, 'server.js')]
  : ['--filter', workspace, 'exec', 'next', 'dev', '--port', port, '--webpack']
const child = spawn(command, args, {
  env,
  stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}
child.on('error', (error) => {
  console.error('Could not start isolated Web server:', error.message)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) console.error(`Isolated Web server stopped by ${signal}`)
  process.exitCode = code ?? (signal ? 130 : 1)
})
