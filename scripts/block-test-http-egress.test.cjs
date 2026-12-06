const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const https = require('node:https')
require('./block-test-http-egress.cjs')

test('blocks external fetch and both Node HTTP transports before connecting', () => {
  assert.throws(() => globalThis.fetch('https://example.invalid/private'), /External HTTP request blocked/)
  for (const client of [http, https]) {
    for (const method of ['get', 'request']) {
      assert.throws(() => client[method]({ hostname: 'example.invalid', path: '/private' }), /External HTTP request blocked/)
      assert.throws(() => client[method]('http://localhost/private', { hostname: 'example.invalid' }), /External HTTP request blocked/)
    }
  }
})

test('allows real localhost HTTP used by the isolated provider and Web fixtures', async () => {
  const server = http.createServer((_req, res) => res.end('local fixture'))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const url = `http://127.0.0.1:${server.address().port}`
    assert.equal(await (await globalThis.fetch(url)).text(), 'local fixture')
    for (const method of ['get', 'request']) {
      const body = await new Promise((resolve, reject) => {
        const request = http[method](url, (response) => {
          let text = ''
          response.on('data', (chunk) => { text += chunk })
          response.on('end', () => resolve(text))
        })
        request.on('error', reject)
        if (method === 'request') request.end()
      })
      assert.equal(body, 'local fixture')
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
})

test('routes only explicit provider GET lookups to a loopback fixture and continues blocking sends', async () => {
  const server = http.createServer((req, res) => res.end(`${req.method} ${req.url}`))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const previous = process.env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT
  try {
    process.env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT = `http://127.0.0.1:${server.address().port}`
    assert.equal(await (await fetch('https://api.resend.com/emails/declared-fixture')).text(), 'GET /emails/declared-fixture')
    assert.throws(() => fetch('https://api.resend.com/emails/declared-fixture', {method:'POST'}), /External HTTP request blocked/)
    assert.throws(() => fetch('https://api.resend.com/emails', {method:'POST'}), /External HTTP request blocked/)
    assert.throws(() => fetch('https://api.resend.com/emails/declared-fixture?other=1'), /External HTTP request blocked/)
    process.env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT = 'https://example.invalid'
    assert.throws(() => fetch('https://api.resend.com/emails/declared-fixture'), /plain HTTP loopback/)
    process.env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT = 'http://user:password@127.0.0.1:1234'
    assert.throws(() => fetch('https://api.resend.com/emails/declared-fixture'), /plain HTTP loopback/)
  } finally {
    if(previous===undefined)delete process.env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT
    else process.env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT=previous
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
  }
})
