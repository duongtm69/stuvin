import { readFileSync, statSync } from 'node:fs'
import { z } from 'zod'

const schema = z.object({
  kind: z.literal('STUVIN_ISOLATED_PAYMENT_PLAN_UAT_V1'),
  database: z.string().regex(/^stuvin_web_gate_[a-z0-9_]+$/),
  organizationId: z.string().regex(/^plan_uat_[a-f0-9]{32}$/),
  slug: z.string().regex(/^plan-uat-[a-f0-9]{32}$/),
  customerProfileId: z.string().regex(/^plan_uat_[a-f0-9]{32}_payer$/),
  origin: z.string().url(), cookie: z.string().min(30).max(1000), expiresAt: z.string().datetime(),
}).strict()
export type PaymentPlanUatFixture = z.infer<typeof schema>

/** Only the isolated runner supplies this short-lived fixture; no default credentials or source-studio fallback. */
export function loadPaymentPlanFixture(): PaymentPlanUatFixture {
  const file = process.env.STUVIN_PAYMENT_PLAN_UAT_FIXTURE
  if (!file) throw new Error('STUVIN payment plan UAT requires scripts/run-payment-plan-uat-isolated.mjs')
  const stat = statSync(file)
  if (!stat.isFile() || stat.size > 8192 || (stat.mode & 0o077) !== 0) throw new Error('STUVIN UAT fixture must be a private, bounded file')
  const fixture = schema.parse(JSON.parse(readFileSync(file, 'utf8'))), origin = new URL(fixture.origin)
  if (origin.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(origin.hostname) || !origin.port
    || origin.port !== process.env.STUVIN_TEST_SERVER_PORT || origin.origin !== fixture.origin || origin.username || origin.password
    || Date.parse(fixture.expiresAt) <= Date.now()) throw new Error('STUVIN UAT requires its current isolated loopback server')
  for (const [key, role] of Object.entries({ DATABASE_URL: 'stuvin', APP_DATABASE_URL: 'stuvin_app', PLATFORM_DATABASE_URL: 'stuvin_platform_admin' })) {
    const url = new URL(process.env[key] ?? '')
    if (url.username !== role || url.pathname !== '/' + fixture.database || url.port !== '5434'
      || !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('STUVIN UAT database isolation mismatch')
  }
  return fixture
}
