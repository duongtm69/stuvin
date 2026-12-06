import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { SOAP_TEMPLATES } from '@stuvin/customer'

export async function GET() {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    return NextResponse.json({ data: SOAP_TEMPLATES })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to fetch templates' },
      { status: err.status || 500 }
    )
  }
}
