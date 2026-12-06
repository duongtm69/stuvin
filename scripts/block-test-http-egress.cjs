const originalFetch = globalThis.fetch

const isLocal = (hostname) => hostname === 'localhost'
  || hostname === '127.0.0.1'
  || hostname === '[::1]'
  || hostname === '::1'
  || hostname.endsWith('.localhost')

globalThis.fetch = function guardedTestFetch(input, init) {
  const rawUrl = typeof input === 'string' || input instanceof URL ? String(input) : input?.url
  const url = new URL(rawUrl)
  const sendFixture = process.env.STUVIN_TEST_EMAIL_SEND_ENDPOINT
  const method = String(init?.method ?? input?.method ?? 'GET').toUpperCase()
  if (process.env.STUVIN_TEST_EMAIL_SEND_MODE === 'loopback-only' && sendFixture
    && url.origin === 'https://api.resend.com' && url.pathname === '/emails' && !url.search && !url.hash && method === 'POST') {
    const endpoint = new URL(sendFixture)
    if (endpoint.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(endpoint.hostname) || !endpoint.port
      || Number(endpoint.port) < 1024 || Number(endpoint.port) > 65535
      || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
      throw new Error('Email send fixture must use an explicit plain HTTP loopback origin on an unprivileged port')
    }
    const fixtureKey = 'isolated-send-only-provider-fixture'
    const outgoingHeaders = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    if (process.env.RESEND_API_KEY !== fixtureKey || outgoingHeaders.get('authorization') !== 'Bearer ' + fixtureKey) {
      throw new Error('Email send fixture requires the declared fixture credential')
    }
    // Forward actual HTTP, preserving Request body/method and the original Response; no provider response is synthesized.
    const target = new URL('/emails', endpoint)
    return originalFetch.call(this, input instanceof Request ? new Request(target, input) : target, { ...init, redirect: 'error' })
  }
  const lookupFixture = process.env.STUVIN_TEST_EMAIL_LOOKUP_ENDPOINT
  if (lookupFixture && url.origin === 'https://api.resend.com' && /^\/emails\/[A-Za-z0-9_.:%-]+$/.test(url.pathname)
    && !url.search && !url.hash && (init?.method ?? input?.method ?? 'GET').toUpperCase() === 'GET') {
    const endpoint = new URL(lookupFixture)
    if (endpoint.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(endpoint.hostname) || !endpoint.port
      || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
      throw new Error('Email lookup fixture must use an explicit plain HTTP loopback origin')
    }
    return originalFetch.call(this, new URL(url.pathname, endpoint), init)
  }
  if (!isLocal(url.hostname) && url.protocol !== 'data:' && url.protocol !== 'blob:') {
    throw new Error(`External HTTP request blocked during isolated Web tests: ${url.origin}`)
  }
  return originalFetch.call(this, input, init)
}

// Stripe and other SDKs use Node's HTTP client directly rather than global fetch.
for (const protocol of ['http:', 'https:']) {
  const client = require(protocol === 'http:' ? 'node:http' : 'node:https')
  for (const method of ['request', 'get']) {
    const original = client[method]
    client[method] = function guardedTestRequest(...args) {
      const first = args[0]
      const url = typeof first === 'string' || first instanceof URL ? new URL(first) : null
      const options = (url ? args[1] : first) ?? {}
      const hostname = options.hostname || options.host || url?.hostname || 'localhost'
      const normalized = hostname === '::1' ? hostname : new URL(`${protocol}//${hostname}`).hostname
      if (!isLocal(normalized)) {
        throw new Error(`External HTTP request blocked during isolated tests: ${protocol}//${normalized}`)
      }
      return original.apply(this, args)
    }
  }
}
