import { NextRequest, NextResponse } from 'next/server'
import { verifyPlatformApiKey, type BlogApiKeyScope, type BlogActorContext } from '@stuvin/blog'

export type AuthResult =
  | { success: true; actor: BlogActorContext }
  | { success: false; response: NextResponse }

export async function requireBlogApiScope(
  request: NextRequest,
  requiredScope: BlogApiKeyScope
): Promise<AuthResult> {
  const authHeader =
    request.headers.get('authorization') || request.headers.get('x-api-key')

  if (!authHeader) {
    return {
      success: false,
      response: NextResponse.json(
        {
          error: 'Missing API Key in Authorization header or x-api-key header',
          code: 'UNAUTHORIZED',
        },
        { status: 401 }
      ),
    }
  }

  const auth = await verifyPlatformApiKey(authHeader, requiredScope)

  if (!auth.valid) {
    const isScopeError = !!auth.keyId
    const status = isScopeError ? 403 : 401
    return {
      success: false,
      response: NextResponse.json(
        {
          error: auth.error || 'Authentication failed',
          code: isScopeError ? 'FORBIDDEN_SCOPE' : 'UNAUTHORIZED',
          requiredScope,
          providedScopes: auth.scopes,
        },
        { status }
      ),
    }
  }

  return {
    success: true,
    actor: {
      id: auth.keyId ?? null,
      name: auth.name ?? null,
      source: 'AI',
    },
  }
}
