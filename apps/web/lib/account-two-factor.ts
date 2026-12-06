import { auth } from '@stuvin/auth'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'

const password = z.object({ password: z.string().min(1).max(1024) }).strict()
const code = z.object({ code: z.string().regex(/^\d{6}$/) }).strict()

// Keep native origin checks, challenge validation and every rotated Set-Cookie header.
// Legacy account endpoints never return an authentication token or persist their own secrets.
export async function accountTwoFactor(request: NextRequest, action: 'setup' | 'verify' | 'disable') {
  try {
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const parsed = (action === 'verify' ? code : password).safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: action === 'verify' ? 'Enter a 6-digit authenticator code.' : 'Your current password is required.' }, { status: 400 })
    const endpoint = action === 'setup' ? 'enable' : action === 'verify' ? 'verify-totp' : 'disable'
    const response = await auth.handler(new Request(new URL(`/api/auth/two-factor/${endpoint}`, process.env.BETTER_AUTH_URL ?? 'http://localhost:4000'), {
      method: 'POST', headers: request.headers, body: JSON.stringify(parsed.data),
    }))
    const body = await response.json()
    const headers = new Headers({ 'cache-control': 'no-store' })
    for (const cookie of response.headers.getSetCookie()) headers.append('set-cookie', cookie)
    if (!response.ok) {
      return NextResponse.json({ error: response.status >= 500 ? 'Unable to update two-step verification.' : body.message ?? 'Verification failed.', code: body.code }, { status: response.status, headers })
    }
    if (action === 'setup') {
      return NextResponse.json({ success: true, data: {
        secret: new URL(body.totpURI).searchParams.get('secret'),
        otpauthUrl: body.totpURI, backupCodes: body.backupCodes,
      } }, { headers })
    }
    return NextResponse.json({ success: true, enabled: action === 'verify' }, { headers })
  } catch {
    return NextResponse.json({ error: 'Unable to update two-step verification.' }, { status: 500 })
  }
}
