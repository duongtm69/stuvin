import crypto from 'node:crypto'
import { prisma } from '@stuvin/db'
import { type BlogApiKeyScope } from './types'

export interface ApiKeyVerificationResult {
  valid: boolean
  keyId?: string
  name?: string
  scopes?: string[]
  error?: string
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex')
}

/**
 * Creates a new secure Platform API key for AI agents / integrations.
 * Returns the plain token ONCE (it cannot be retrieved later).
 */
export async function createPlatformApiKey(params: {
  name: string
  scopes: BlogApiKeyScope[]
  createdBy?: string | null
}): Promise<{
  id: string
  name: string
  keyPrefix: string
  token: string
  scopes: string[]
  createdAt: Date
}> {
  const randomSecret = crypto.randomBytes(24).toString('hex')
  const token = `stv_live_${randomSecret}`
  const keyPrefix = `stv_live_${randomSecret.slice(0, 6)}...`
  const keyHash = hashApiKey(token)

  const record = await prisma.platformApiKey.create({
    data: {
      name: params.name.trim(),
      keyPrefix,
      keyHash,
      scopes: params.scopes,
      createdBy: params.createdBy ?? null,
      isActive: true,
    },
  })

  return {
    id: record.id,
    name: record.name,
    keyPrefix: record.keyPrefix,
    token, // Return full raw token once to caller
    scopes: record.scopes,
    createdAt: record.createdAt,
  }
}

/**
 * Verifies an incoming API Key from an HTTP Authorization header.
 * Header format: "Bearer stv_live_..."
 */
export async function verifyPlatformApiKey(
  authHeader: string | null | undefined,
  requiredScope?: BlogApiKeyScope,
): Promise<ApiKeyVerificationResult> {
  if (!authHeader) {
    return { valid: false, error: 'Authorization header is missing' }
  }

  const parts = authHeader.trim().split(' ')
  const rawKey = parts.length === 2 && parts[0]?.toLowerCase() === 'bearer' ? parts[1] : authHeader.trim()

  if (!rawKey || !rawKey.startsWith('stv_live_')) {
    return { valid: false, error: 'Invalid API Key format (must start with stv_live_)' }
  }

  const keyHash = hashApiKey(rawKey)
  const apiKey = await prisma.platformApiKey.findUnique({
    where: { keyHash },
  })

  if (!apiKey || !apiKey.isActive) {
    return { valid: false, error: 'API Key is invalid or has been deactivated' }
  }

  // Check required scope if specified
  if (requiredScope) {
    const hasScope = apiKey.scopes.includes(requiredScope) || apiKey.scopes.includes('*')
    if (!hasScope) {
      return {
        valid: false,
        keyId: apiKey.id,
        name: apiKey.name,
        scopes: apiKey.scopes,
        error: `API Key missing required scope: "${requiredScope}" (Không có quyền thực hiện)`,
      }
    }
  }

  // Asynchronously update lastUsedAt without blocking request
  prisma.platformApiKey.update({
    where: { id: apiKey.id },
    data: { lastUsedAt: new Date() },
  }).catch(() => {})

  return {
    valid: true,
    keyId: apiKey.id,
    name: apiKey.name,
    scopes: apiKey.scopes,
  }
}

/**
 * Revokes / deactivates an API key.
 */
export async function revokePlatformApiKey(keyId: string): Promise<boolean> {
  try {
    await prisma.platformApiKey.update({
      where: { id: keyId },
      data: { isActive: false },
    })
    return true
  } catch {
    return false
  }
}

/**
 * Lists all API keys (without secrets).
 */
export async function listPlatformApiKeys() {
  return prisma.platformApiKey.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      scopes: true,
      isActive: true,
      lastUsedAt: true,
      createdBy: true,
      createdAt: true,
    },
  })
}
