/** Pure fixture-boundary checks. These values are declared formats, never provider credentials. */
import { describe, expect, it, vi } from 'vitest'
import type Stripe from 'stripe'
import { assertStripeCertificationAccount, assertStripeCertificationRequestOptions, createStripeCertificationFixture, readStripeCertificationAllocation, StripeCertificationRemoteRegistry } from './helpers/stripe-certification-fixture.ts'

function declared(): NodeJS.ProcessEnv {
  const database = 'stuvin_web_gate_stripe_certification_declared'
  return { RUN_LIVE_STRIPE_CERTIFICATION: 'true', TEST_USE_APP_ROLE: 'true',
    STUVIN_STRIPE_CERT_DATABASE: database, STUVIN_STRIPE_CERT_OWNERSHIP: 'STUVIN isolated Stripe certification declared format only',
    STUVIN_STRIPE_CERT_ACCOUNT: 'acct_DECLARED', STRIPE_SECRET_KEY: 'sk_test_DECLARED_FORMAT_ONLY',
    DATABASE_URL: `postgresql://stuvin:declared@localhost:5434/${database}?schema=public&connection_limit=4`,
    APP_DATABASE_URL: `postgresql://stuvin_app:declared@localhost:5434/${database}?schema=public&connection_limit=7`,
    PLATFORM_DATABASE_URL: `postgresql://stuvin_platform_admin:declared@localhost:5434/${database}?schema=public&connection_limit=9` }
}
describe('Stripe certification allocation guards — no database or network execution', () => {
  it('requires both explicit remote opt-in and actual-app-role fixture mode', () => {
    for (const changed of [{ RUN_LIVE_STRIPE_CERTIFICATION: 'false' }, { TEST_USE_APP_ROLE: 'false' }]) {
      expect(() => readStripeCertificationAllocation({ ...declared(), ...changed })).toThrow('EXPLICIT_ALLOCATION_REQUIRED')
    }
  })
  it('never accepts a source database, generic clone or missing exact ownership comment', () => {
    for (const changed of [{ STUVIN_STRIPE_CERT_DATABASE: 'stuvin_dev' }, { STUVIN_STRIPE_CERT_DATABASE: 'stuvin_web_gate_bank_application_10' }, { STUVIN_STRIPE_CERT_OWNERSHIP: '' }]) {
      expect(() => readStripeCertificationAllocation({ ...declared(), ...changed })).toThrow('ALLOCATION_INVALID')
    }
  })
  it('requires an explicit approved account without inferring it from a test-key prefix', () => {
    expect(() => readStripeCertificationAllocation({ ...declared(), STUVIN_STRIPE_CERT_ACCOUNT: '' })).toThrow('ALLOCATION_INVALID')
    expect(readStripeCertificationAllocation(declared()).account).toBe('acct_DECLARED')
  })
  it('checks actual account identity/profile before the provider suite creates objects', () => {
    const profile = { country: 'AU', currency: 'aud' }
    expect(() => assertStripeCertificationAccount({ id: 'acct_FOREIGN', country: 'AU', default_currency: 'aud' }, 'acct_DECLARED', profile)).toThrow('APPROVED_TEST_ACCOUNT_MISMATCH')
    expect(() => assertStripeCertificationAccount({ id: 'acct_DECLARED', country: 'US', default_currency: 'usd' }, 'acct_DECLARED', profile)).toThrow('APPROVED_ACCOUNT_PROFILE_MISMATCH')
    expect(() => assertStripeCertificationAccount({ id: 'acct_DECLARED', country: 'AU', default_currency: 'aud' }, 'acct_DECLARED', profile)).not.toThrow()
  })
  it('rejects live, missing and placeholder keys before any client can be opened', () => {
    for (const key of ['', 'sk_live_DECLARED', 'rk_live_DECLARED', 'sk_test_placeholder', 'sk_test_test_secret']) {
      expect(() => readStripeCertificationAllocation({ ...declared(), STRIPE_SECRET_KEY: key })).toThrow('TEST_KEY_REQUIRED')
    }
  })
  it('fails closed for remote hosts, mismatched roles or a different physical database URL', () => {
    const env = declared()
    for (const url of [env.APP_DATABASE_URL!.replace('localhost', 'example.invalid'), env.APP_DATABASE_URL!.replace('stuvin_app:', 'stuvin:'), env.APP_DATABASE_URL!.replace('/stuvin_web_gate_stripe_certification_declared', '/stuvin_dev')]) {
      expect(() => readStripeCertificationAllocation({ ...env, APP_DATABASE_URL: url })).toThrow('URL_BOUNDARY_INVALID')
    }
  })
  it('rejects options/host overrides, duplicate schema and invalid non-URL input', () => {
    const env = declared()
    for (const tail of ['&options=-c%20role%3Dstuvin', '&host=example.invalid', '&schema=public']) {
      expect(() => readStripeCertificationAllocation({ ...env, APP_DATABASE_URL: env.APP_DATABASE_URL + tail })).toThrow('URL_BOUNDARY_INVALID')
    }
    expect(() => readStripeCertificationAllocation({ ...env, DATABASE_URL: 'invalid' })).toThrow('URL_INVALID')
  })
  it('keeps app/platform concurrency unchanged and limits only the owner lock session', () => {
    const allocation = readStripeCertificationAllocation(declared())
    expect(allocation.urls.map(url => new URL(url).searchParams.get('connection_limit'))).toEqual(['1', '7', '9'])
  })
  it('prevents fixture clients and tenant reads before the guard has opened the allocation', async () => {
    const fixture = createStripeCertificationFixture()
    expect(() => fixture.owner).toThrow('FIXTURE_NOT_OPEN')
    expect(() => fixture.platform).toThrow('FIXTURE_NOT_OPEN')
    expect(() => fixture.stripe).toThrow('FIXTURE_NOT_OPEN')
    await expect(fixture.app('foreign', async () => null)).rejects.toThrow('FOREIGN_APP_CONTEXT')
    await expect(fixture.cleanup()).resolves.toBeUndefined()
  })
  it('forbids request-level credential/account/endpoint overrides after account approval', () => {
    for (const key of ['apiKey', 'stripeAccount', 'stripeContext', 'host', 'port', 'protocol', 'headers', 'additionalHeaders']) {
      expect(() => assertStripeCertificationRequestOptions({ [key]: 'DECLARED_OVERRIDE' })).toThrow('REQUEST_ACCOUNT_OVERRIDE_FORBIDDEN')
    }
    expect(() => assertStripeCertificationRequestOptions({ idempotencyKey: 'STUVIN-declared-operation' })).not.toThrow()
  })
})

/** Test-only SDK transport spies; no payment business logic, DB or remote endpoint. */
function declaredTransport() {
  let customerMetadata: unknown
  const customerCreate = vi.fn(async (params: Record<string, unknown>, _options?: unknown) => {
    customerMetadata = params.metadata
    return { id: 'cus_DECLARED', metadata: customerMetadata }
  })
  const advance = vi.fn(async (_id: string, _params?: unknown, _options?: unknown) => ({ id: 'clock_DECLARED' }))
  const unused = async () => { throw new Error('STUVIN unexpected test-only transport call') }
  const transport = {
    accounts: { retrieve: vi.fn(async () => ({ id: 'acct_DECLARED' })) },
    customers: { create: customerCreate, retrieve: vi.fn(async () => ({ id: 'cus_DECLARED', metadata: customerMetadata })), del: vi.fn(async () => ({ id: 'cus_DECLARED', deleted: true })) },
    products: { create: unused }, prices: { create: unused },
    subscriptions: { create: unused, update: unused, cancel: unused },
    invoices: { create: unused, pay: unused, finalizeInvoice: unused, voidInvoice: unused },
    invoiceItems: { create: unused }, billingPortal: { sessions: { create: unused } },
    testHelpers: { testClocks: { create: vi.fn(async (params: Record<string, unknown>) => ({ id: 'clock_DECLARED', name: params.name })), advance } },
  }
  return { transport, client: transport as unknown as Stripe, customerCreate, advance }
}
describe('Stripe fixture transport boundaries — declared SDK doubles only', () => {
  it('blocks advancing an unrelated test clock before invoking its SDK mutation', async () => {
    const { client, advance } = declaredTransport(), guard = vi.fn(async () => {})
    new StripeCertificationRemoteRegistry(client, 'declared-run', 'acct_DECLARED', guard).install()
    await expect(client.testHelpers.testClocks.advance('clock_FOREIGN', { frozen_time: 2 })).rejects.toThrow('FOREIGN_REMOTE_MUTATION')
    expect(advance).not.toHaveBeenCalled()
  })
  it('allows its registered clock and rejects request-level account changes', async () => {
    const { client, advance } = declaredTransport(), guard = vi.fn(async () => {})
    new StripeCertificationRemoteRegistry(client, 'declared-run', 'acct_DECLARED', guard).install()
    const clock = await client.testHelpers.testClocks.create({ frozen_time: 1 })
    await client.testHelpers.testClocks.advance(clock.id, { frozen_time: 2 })
    expect(advance).toHaveBeenCalledTimes(1)
    await expect(client.testHelpers.testClocks.advance(clock.id, { frozen_time: 3 }, { apiKey: 'sk_live_DECLARED' })).rejects.toThrow('REQUEST_ACCOUNT_OVERRIDE_FORBIDDEN')
    expect(advance).toHaveBeenCalledTimes(1)
  })
  it('stops provider writes and cleanup requests when its owner allocation lock is lost', async () => {
    const { client, advance, transport } = declaredTransport(), guard = vi.fn(async () => {})
    const registry = new StripeCertificationRemoteRegistry(client, 'declared-run', 'acct_DECLARED', guard)
    registry.install()
    const clock = await client.testHelpers.testClocks.create({ frozen_time: 1 })
    guard.mockRejectedValue(new Error('STUVIN owner lock lost'))
    await expect(client.testHelpers.testClocks.advance(clock.id, { frozen_time: 2 })).rejects.toThrow('owner lock lost')
    await expect(registry.cleanup()).rejects.toThrow('owner lock lost')
    expect(advance).not.toHaveBeenCalled()
    expect(transport.accounts.retrieve).not.toHaveBeenCalled()
  })
  it('reconciles a lost create response with its original exact key before deleting only its customer', async () => {
    const { client, customerCreate, transport } = declaredTransport(), guard = vi.fn(async () => {})
    customerCreate.mockRejectedValueOnce(new Error('STUVIN declared response lost'))
    const registry = new StripeCertificationRemoteRegistry(client, 'declared-run', 'acct_DECLARED', guard)
    registry.install()
    await expect(client.customers.create({ name: 'STUVIN declared fixture' })).rejects.toThrow('response lost')
    expect(registry.unresolvedCreates()).toHaveLength(1)
    await registry.cleanup()
    expect(customerCreate).toHaveBeenCalledTimes(2)
    expect(customerCreate.mock.calls[0]).toEqual(customerCreate.mock.calls[1])
    expect(transport.customers.del).toHaveBeenCalledWith('cus_DECLARED')
    expect(registry.dispositions).toEqual([{ resource: 'customers', id: 'cus_DECLARED', disposition: 'deleted' }])
    expect(registry.unresolvedCreates()).toEqual([])
  })
})
