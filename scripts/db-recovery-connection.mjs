import { readFileSync } from 'node:fs'

// Output NUL-delimited connection fields for the recovery shell scripts.
const name = process.argv[2]
if (name === '--container') {
  try {
    const [container, host, port, innerPort] = process.argv.slice(3)
    if (!/^[1-9][0-9]{0,4}$/.test(innerPort) || Number(innerPort) > 65535) throw new Error('Invalid port')
    const network = JSON.parse(readFileSync(0, 'utf8'))
    const loopback = ['localhost', '127.0.0.1', '::1'].includes(host)
    const published = network.Ports?.[`${innerPort}/tcp`] ?? []
    const mapsLoopback = loopback && published.some((binding) => binding.HostPort === port
      && ['0.0.0.0', '127.0.0.1', '::', '::1', ''].includes(binding.HostIp))
    const aliases = Object.values(network.Networks ?? {}).flatMap((entry) => entry.Aliases ?? [])
    const direct = !loopback && (host === container || aliases.includes(host)) && port === innerPort
    if (!mapsLoopback && !direct) throw new Error('Endpoint mismatch')
    process.exit(0)
  } catch {
    console.error('[ERROR] PG_CONTAINER does not match the explicit PostgreSQL URL endpoint')
    process.exit(1)
  }
}
try {
  const url = new URL(process.env[name] || '')
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Expected PostgreSQL protocol')
  const user = decodeURIComponent(url.username), database = decodeURIComponent(url.pathname.slice(1))
  if (!url.hostname || !/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(user)
    || !/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(database) || url.hash) throw new Error('Invalid host, role or database name')
  const mode = url.searchParams.get('sslmode') || 'prefer'
  if (!['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(mode)) throw new Error('Invalid SSL mode')
  const fields = [url.hostname.replace(/^\[|\]$/g, ''), url.port || '5432', user, decodeURIComponent(url.password), database,
    mode, url.searchParams.get('sslrootcert') || '', url.searchParams.get('sslcert') || '', url.searchParams.get('sslkey') || '']
  if (fields.some(value => value.includes('\0'))) throw new Error('NUL in connection parameter')
  for (const value of fields) process.stdout.write(value + '\0')
} catch {
  console.error(`[ERROR] ${name} must contain a valid explicit PostgreSQL connection URL`)
  process.exitCode = 1
}
