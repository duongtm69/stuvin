import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import test from 'node:test'
import { isolatedEmailSendProfile } from '../lib/isolated-email-send-profile.mjs'

// Actual loopback HTTP, no database/app/browser/vendor execution. Provider requests use declared fixture payloads.
const name = 'stuvin_web_gate_email_send_profile_fixture'
const env = endpoint => ({ DATABASE_URL: `postgresql://stuvin@localhost:5434/${name}`, APP_DATABASE_URL: `postgresql://stuvin_app@localhost:5434/${name}`,
  PLATFORM_DATABASE_URL: `postgresql://stuvin_platform_admin@localhost:5434/${name}`, EMAIL_PROVIDER: 'resend', EMAIL_PAYLOAD_ENCRYPTION_KEY: 'a'.repeat(64),
  EMAIL_FROM: 'STUVIN <email-gate@example.invalid>', STUVIN_TEST_EMAIL_SEND_ENDPOINT: endpoint })

test('isolated email send profile and exact egress bridge', async t => {
  const received = []
  let redirectedRequests = 0
  const server = createServer(async (req, res) => {
    if (req.url === '/redirected') { redirectedRequests++; res.end('unexpected redirect'); return }
    if (req.url === '/health') { res.end('ok'); return }
    let body = ''; for await (const chunk of req) body += chunk
    received.push({ method: req.method, path: req.url, authorization: req.headers.authorization, key: req.headers['idempotency-key'], body })
    res.setHeader('content-type', 'application/json'); res.setHeader('x-declared-provider', 'loopback')
    if (req.headers['idempotency-key'] === 'email/redirect') { res.statusCode = 307; res.setHeader('location', '/redirected'); res.end(); return }
    if (req.headers['idempotency-key'] === 'email/reject') { res.statusCode = 503; res.end('{"error":"declared unavailable"}'); return }
    res.end(JSON.stringify({ id: 'accepted_' + req.headers['idempotency-key'] }))
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/'
  const previous = Object.fromEntries(['STUVIN_TEST_EMAIL_SEND_ENDPOINT', 'STUVIN_TEST_EMAIL_SEND_MODE', 'RESEND_API_KEY'].map(key => [key, process.env[key]]))
  const previousFetch = globalThis.fetch
  const http = createRequire(import.meta.url)('node:http'), https = createRequire(import.meta.url)('node:https')
  const previousHttp = { request: http.request, get: http.get }, previousHttps = { request: https.request, get: https.get }
  try {
    Object.assign(process.env, isolatedEmailSendProfile(env(endpoint), name))
    createRequire(import.meta.url)('../block-test-http-egress.cjs')
    const headers = key => ({ authorization: 'Bearer isolated-send-only-provider-fixture', 'content-type': 'application/json', 'idempotency-key': key })
    await t.test('validates local clone roles, ephemeral encryption and a plain loopback origin', () => {
      assert.equal(isolatedEmailSendProfile(env(endpoint), name).STUVIN_TEST_EMAIL_SEND_MODE, 'loopback-only')
      for (const bad of ['https://example.invalid:4000/', 'http://user:pass@localhost:4000/', 'http://localhost:4000/emails', 'http://localhost:4000/?q=1', 'http://localhost:4000/#x', 'http://localhost/', 'http://localhost:80/']) {
        assert.throws(() => isolatedEmailSendProfile(env(bad), name))
      }
      assert.throws(() => isolatedEmailSendProfile(env(endpoint), 'stuvin_dev'))
      assert.throws(() => isolatedEmailSendProfile({ ...env(endpoint), APP_DATABASE_URL: 'postgresql://stuvin_app@localhost:5434/stuvin_dev' }, name))
      assert.throws(() => isolatedEmailSendProfile({ ...env(endpoint), EMAIL_PAYLOAD_ENCRYPTION_KEY: '' }, name))
      assert.throws(() => isolatedEmailSendProfile({ ...env(endpoint), APP_DATABASE_URL: `http://stuvin_app@localhost:5434/${name}` }, name))
    })
    await t.test('forwards the real POST body and returns the original loopback response', async () => {
      const payload = JSON.stringify({ to: ['fixture@example.invalid'], subject: 'STUVIN declared sender', html: '<p>Declared protocol payload</p>' })
      const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: headers('email/one'), body: payload })
      assert.equal(response.status, 200); assert.equal(response.headers.get('x-declared-provider'), 'loopback')
      assert.deepEqual(await response.json(), { id: 'accepted_email/one' })
      assert.deepEqual(received.at(-1), { method: 'POST', path: '/emails', authorization: 'Bearer isolated-send-only-provider-fixture', key: 'email/one', body: payload })
    })
    await t.test('preserves a Request object method, headers and body', async () => {
      const request = new Request('https://api.resend.com/emails', { method: 'POST', headers: headers('email/two'), body: '{"fixture":2}' })
      assert.equal((await fetch(request)).status, 200)
      assert.equal(received.at(-1).body, '{"fixture":2}'); assert.equal(received.at(-1).key, 'email/two')
    })
    await t.test('preserves an actual non-success HTTP status and response body', async () => {
      const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: headers('email/reject'), body: '{}' })
      assert.equal(response.status, 503); assert.deepEqual(await response.json(), { error: 'declared unavailable' })
    })
    await t.test('rejects redirects even when a caller requests follow mode', async () => {
      await assert.rejects(async () => fetch('https://api.resend.com/emails', { method: 'POST', headers: headers('email/redirect'), body: '{}', redirect: 'follow' }), TypeError)
      assert.equal(redirectedRequests, 0)
    })
    await t.test('keeps unrelated origins, methods, queries and provider paths blocked', async () => {
      const count = received.length
      for (const [url, method] of [['https://api.resend.com/emails', 'GET'], ['https://api.resend.com/emails?x=1', 'POST'], ['https://api.resend.com/emails/other', 'POST'], ['https://external.example.invalid/emails', 'POST']]) {
        await assert.rejects(async () => fetch(url, { method, headers: headers('email/blocked') }), /External HTTP request blocked/)
      }
      assert.equal(received.length, count)
    })
    await t.test('rejects non-fixture credentials before any HTTP request', async () => {
      const count = received.length
      await assert.rejects(async () => fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer unrelated-key' }, body: '{}' }), /fixture credential/)
      assert.equal(received.length, count)
    })
    await t.test('revalidates a mutated endpoint before any request is forwarded', async () => {
      const count = received.length, saved = process.env.STUVIN_TEST_EMAIL_SEND_ENDPOINT
      try {
        process.env.STUVIN_TEST_EMAIL_SEND_ENDPOINT = 'https://external.example.invalid:4000/'
        await assert.rejects(async () => fetch('https://api.resend.com/emails', { method: 'POST', headers: headers('email/blocked') }), /plain HTTP loopback/)
      } finally { process.env.STUVIN_TEST_EMAIL_SEND_ENDPOINT = saved }
      assert.equal(received.length, count)
    })
    await t.test('preserves an already aborted Request signal without contacting the provider fixture', async () => {
      const count = received.length, controller = new AbortController()
      controller.abort()
      const request = new Request('https://api.resend.com/emails', { method: 'POST', headers: headers('email/aborted'), body: '{}', signal: controller.signal })
      await assert.rejects(async () => fetch(request), { name: 'AbortError' })
      assert.equal(received.length, count)
    })
    await t.test('requires the explicit isolated mode while ordinary loopback HTTP still works', async () => {
      process.env.STUVIN_TEST_EMAIL_SEND_MODE = ''
      await assert.rejects(async () => fetch('https://api.resend.com/emails', { method: 'POST', headers: headers('email/blocked') }), /External HTTP request blocked/)
      assert.equal(await (await fetch(new URL('health', endpoint))).text(), 'ok')
    })
  } finally {
    globalThis.fetch = previousFetch; http.request = previousHttp.request; http.get = previousHttp.get; https.request = previousHttps.request; https.get = previousHttps.get
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  }
})
