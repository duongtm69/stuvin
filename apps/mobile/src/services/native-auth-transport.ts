import { z } from 'zod'

const cookieName = /^(?:__Secure-)?better-auth\.(?:session_token|two_factor)$/
const sessionName = /^(?:__Secure-)?better-auth\.session_token$/
const flags = z.record(z.boolean())
export const nativeSessionSchema = z.object({
  session: z.object({ id: z.string().min(1) }),
  user: z.object({ id: z.string().min(1), email: z.string().email(), name: z.string() }),
  memberships: z.array(z.object({ id: z.string().min(1), name: z.string(), slug: z.string().regex(/^[a-z0-9-]+$/), role: z.literal('MEMBER'), featureFlags: flags })),
})
export type NativeSession = z.infer<typeof nativeSessionSchema>

function cookieMap(value: string) {
  const result = new Map<string, string>()
  for (const pair of value.split(';')) {
    const separator = pair.indexOf('='), name = pair.slice(0, separator).trim(), content = pair.slice(separator + 1).trim()
    if (separator > 0 && cookieName.test(name) && content && !/[\r\n;,]/.test(content)) result.set(name, content)
  }
  return result
}

export function nativeSessionCookie(value: string): string {
  return [...cookieMap(value)].filter(([name]) => sessionName.test(name)).map(([name, content]) => `${name}=${content}`).join('; ')
}

export function mergeNativeAuthCookies(previous: string, headers: Headers): string {
  const cookies = cookieMap(previous)
  const nativeHeaders = headers as Headers & { getSetCookie?: () => string[] }
  const values = nativeHeaders.getSetCookie?.() ?? (headers.get('set-cookie')?.split(/,(?=\s*[^;,=\s]+=)/) ?? [])
  for (const value of values) {
    const parts = value.split(';'), pair = parts[0] ?? '', separator = pair.indexOf('=')
    const name = pair.slice(0, separator).trim(), content = pair.slice(separator + 1).trim()
    if (separator < 1 || !cookieName.test(name)) continue
    const attributes = parts.slice(1).map(part => part.trim().toLowerCase())
    const expiry = attributes.find(part => part.startsWith('expires='))?.slice(8)
    if (!content || attributes.some(part => /^max-age=-?\d+$/.test(part) && Number(part.slice(8)) <= 0) || (expiry && new Date(expiry).getTime() <= Date.now())) cookies.delete(name)
    else if (!/[\r\n;,]/.test(content)) cookies.set(name, content)
  }
  return [...cookies].map(([name, content]) => `${name}=${content}`).join('; ')
}

export class NativeAuthError extends Error {
  constructor(readonly status: number, readonly cookies: string) {
    super(status === 429 ? 'Quá nhiều yêu cầu. Vui lòng thử lại sau.' : status === 401 ? 'Thông tin đăng nhập hoặc mã xác thực không hợp lệ.' : 'Không thể xác thực phiên. Vui lòng thử lại.')
  }
}

/** Native cookie transport; no browser cookie jar or generated token is used. */
export async function nativeAuthRequest(baseUrl: string, path: string, cookies = '', body?: unknown) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => {
    controller.abort()
  }, 12_000)

  try {
    const response = await fetch(new URL(path, baseUrl).toString(), {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        origin: 'stuvin://',
        ...(cookies ? { cookie: cookies } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const updated = mergeNativeAuthCookies(cookies, response.headers)
    if (!response.ok) throw new NativeAuthError(response.status, updated)
    return { body: (await response.json()) as unknown, cookies: updated }
  } finally {
    clearTimeout(timeoutId)
  }
}
