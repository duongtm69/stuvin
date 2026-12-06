import { z } from 'zod'

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_BASE_URL: z.string().url('API_BASE_URL must be a valid URL'),
  AUTH_DOMAIN: z.string().min(1, 'AUTH_DOMAIN is required'),
  APP_SCHEME: z.string().default('stuvin'),
  ENABLE_OFFLINE_CACHE: z.boolean().default(true),
})

export type MobileEnv = z.infer<typeof EnvSchema>

function isNonPublicIpv4(octets: number[]): boolean {
  const [a = 0, b = 0] = octets
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
}

function isPrivateOrDevHost(hostOrUrl: string): boolean {
  try {
    // Use the same URL normalization as transport, including abbreviated/numeric IPv4.
    const url = new URL(hostOrUrl.includes('://') ? hostOrUrl : `https://${hostOrUrl}`)
    if (url.protocol !== 'https:' || url.username || url.password) return true
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return isNonPublicIpv4(host.split('.').map(Number))
    if (!host.startsWith('[')) return false

    const halves = host.slice(1, -1).split('::')
    const left = halves[0] ? halves[0].split(':') : []
    const right = halves[1] ? halves[1].split(':') : []
    const words = (halves.length === 1 ? left : [
      ...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right,
    ]).map(word => Number.parseInt(word, 16))
    if (words.length !== 8 || words.some(word => !Number.isInteger(word))) return true
    const first = words[0]!
    // Local unique, link/site-local and multicast endpoints cannot be a public API.
    if ((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 ||
      (first & 0xffc0) === 0xfec0 || (first & 0xff00) === 0xff00) return true
    if (words.slice(0, 6).every(word => word === 0)) return true
    if (words.slice(0, 5).every(word => word === 0) && words[5] === 0xffff) {
      return isNonPublicIpv4([words[6]! >>> 8, words[6]! & 255, words[7]! >>> 8, words[7]! & 255])
    }
    return false
  } catch {
    return true
  }
}

export function validateEnv(rawEnv: Record<string, unknown> = {}): MobileEnv {
  const nodeEnv = (rawEnv.NODE_ENV as string) || process.env.NODE_ENV || 'development'
  const isProd = nodeEnv === 'production'

  const apiBaseUrl =
    (rawEnv.EXPO_PUBLIC_API_URL as string) ||
    (rawEnv.API_BASE_URL as string) ||
    process.env.EXPO_PUBLIC_API_URL ||
    process.env.API_BASE_URL ||
    (isProd ? '' : 'http://localhost:4000')

  const authDomain =
    (rawEnv.EXPO_PUBLIC_AUTH_DOMAIN as string) ||
    (rawEnv.AUTH_DOMAIN as string) ||
    process.env.EXPO_PUBLIC_AUTH_DOMAIN ||
    process.env.AUTH_DOMAIN ||
    (isProd ? '' : 'localhost:4000')

  const parsed = EnvSchema.safeParse({
    NODE_ENV: nodeEnv,
    API_BASE_URL: apiBaseUrl,
    AUTH_DOMAIN: authDomain,
    APP_SCHEME: (rawEnv.APP_SCHEME as string) || 'stuvin',
    ENABLE_OFFLINE_CACHE: rawEnv.ENABLE_OFFLINE_CACHE !== false,
  })

  if (!parsed.success) {
    if (isProd) {
      throw new Error(
        `[STUVIN Mobile] Critical Environment Configuration Error (Fail-Closed): ${JSON.stringify(
          parsed.error.format(),
        )}`,
      )
    }
    // In dev/test, provide safe defaults
    return {
      NODE_ENV: 'development',
      API_BASE_URL: 'http://localhost:4000',
      AUTH_DOMAIN: 'localhost:4000',
      APP_SCHEME: 'stuvin',
      ENABLE_OFFLINE_CACHE: true,
    }
  }

  // Strict production invariants
  if (isProd) {
    if (!parsed.data.API_BASE_URL.startsWith('https://')) {
      throw new Error(
        '[STUVIN Mobile] Critical Security Invariant Error (Fail-Closed): Production API_BASE_URL must use HTTPS protocol.',
      )
    }

    if (isPrivateOrDevHost(parsed.data.API_BASE_URL)) {
      throw new Error(
        '[STUVIN Mobile] Critical Security Invariant Error (Fail-Closed): Production API_BASE_URL requires a valid public host; localhost or private address is forbidden.',
      )
    }

    if (isPrivateOrDevHost(parsed.data.AUTH_DOMAIN)) {
      throw new Error(
        '[STUVIN Mobile] Critical Security Invariant Error (Fail-Closed): Production AUTH_DOMAIN requires a valid public host; localhost or private address is forbidden.',
      )
    }
  }

  return parsed.data
}

export const env = validateEnv()
