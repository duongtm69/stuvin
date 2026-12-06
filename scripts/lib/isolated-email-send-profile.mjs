/** Only an owned local certification clone can enable the declared loopback sender. */
export function isolatedEmailSendProfile(env, databaseName) {
  if (!/^stuvin_web_gate_[a-z0-9_]+$/.test(databaseName ?? '')) throw new Error('Email send fixture requires an isolated clone name')
  for (const [key, role] of Object.entries({ DATABASE_URL: 'stuvin', APP_DATABASE_URL: 'stuvin_app', PLATFORM_DATABASE_URL: 'stuvin_platform_admin' })) {
    const url = new URL(env[key] ?? '')
    if (!['postgresql:', 'postgres:'].includes(url.protocol) || !['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/' + databaseName || decodeURIComponent(url.username) !== role) {
      throw new Error('Email send fixture requires all three local owned-clone role URLs')
    }
  }
  if (env.EMAIL_PROVIDER !== 'resend' || !/^[a-f0-9]{64}$/i.test(env.EMAIL_PAYLOAD_ENCRYPTION_KEY ?? '')
    || env.EMAIL_FROM !== 'STUVIN <email-gate@example.invalid>') throw new Error('Email send fixture requires the isolated encrypted email profile')
  const endpoint = new URL(env.STUVIN_TEST_EMAIL_SEND_ENDPOINT ?? '')
  if (endpoint.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(endpoint.hostname)
    || Number(endpoint.port) < 1024 || Number(endpoint.port) > 65535 || !endpoint.port
    || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
    throw new Error('Email send fixture requires an explicit plain HTTP loopback origin on an unprivileged port')
  }
  return { RESEND_API_KEY: 'isolated-send-only-provider-fixture', STUVIN_TEST_EMAIL_SEND_MODE: 'loopback-only', STUVIN_TEST_EMAIL_SEND_ENDPOINT: endpoint.origin + '/' }
}
