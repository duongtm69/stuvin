import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export interface NetworkPassLinkDeliveryBinding {
  organizationId: string
  actorId: string
  commandId: string
  linkId: string
}
export interface NetworkPassLinkVault {
  seal(token: string, binding: NetworkPassLinkDeliveryBinding): string
  open(envelope: string, binding: NetworkPassLinkDeliveryBinding): string
}
export class NetworkPassLinkVaultError extends Error {
  constructor(readonly code: 'NETWORK_C2_LINK_KEY_UNAVAILABLE' | 'NETWORK_C2_LINK_DELIVERY_UNAVAILABLE') {
    super(code)
    this.name = 'NetworkPassLinkVaultError'
  }
}
const unavailable = () => new NetworkPassLinkVaultError('NETWORK_C2_LINK_DELIVERY_UNAVAILABLE')
const validKeyId = (value: string) => /^[A-Za-z0-9_-]{1,32}$/u.test(value)
const tokenBytes = (token: string) => {
  if (!/^[A-Za-z0-9_-]{43}$/u.test(token)) throw unavailable()
  const bytes = Buffer.from(token, 'base64url')
  if (bytes.length !== 32 || bytes.toString('base64url') !== token) throw unavailable()
  return bytes
}
function aad(binding: NetworkPassLinkDeliveryBinding): Buffer {
  const fields = [binding.organizationId, binding.actorId, binding.commandId, binding.linkId]
  if (!fields.every(value => typeof value === 'string' && value.length > 0 && value.length <= 256)) throw unavailable()
  return Buffer.from(JSON.stringify(['STUVIN_NETWORK_PASS_LINK_DELIVERY', 1, ...fields]), 'utf8')
}

/** Actual AES-GCM delivery vault. Database/audit/outbox store no plaintext token. */
export function createNetworkPassLinkVault(options: {
  activeKeyId: string
  keys: ReadonlyMap<string, Uint8Array>
}): NetworkPassLinkVault {
  const keys = new Map<string, Buffer>()
  for (const [id, key] of options.keys) {
    if (!validKeyId(id) || key.byteLength !== 32) throw new NetworkPassLinkVaultError('NETWORK_C2_LINK_KEY_UNAVAILABLE')
    keys.set(id, Buffer.from(key))
  }
  if (!validKeyId(options.activeKeyId) || !keys.has(options.activeKeyId)) throw new NetworkPassLinkVaultError('NETWORK_C2_LINK_KEY_UNAVAILABLE')
  const activeKeyId = options.activeKeyId
  return {
    seal(token, binding) {
      tokenBytes(token)
      const iv = randomBytes(12), key = keys.get(activeKeyId)!
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      cipher.setAAD(aad(binding))
      const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
      return JSON.stringify({ version: 1, keyId: activeKeyId, iv: iv.toString('base64url'),
        ciphertext: encrypted.toString('base64url'), tag: cipher.getAuthTag().toString('base64url') })
    },
    open(serialized, binding) {
      try {
        if (serialized.length > 1024) throw unavailable()
        const value: unknown = JSON.parse(serialized)
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable()
        const envelope = value as Record<string, unknown>
        if (Object.keys(envelope).sort().join(',') !== 'ciphertext,iv,keyId,tag,version'
          || envelope.version !== 1 || typeof envelope.keyId !== 'string' || !validKeyId(envelope.keyId)
          || typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string' || typeof envelope.tag !== 'string') throw unavailable()
        const decode = (input: string, length: number) => {
          if (!/^[A-Za-z0-9_-]+$/u.test(input)) throw unavailable()
          const bytes = Buffer.from(input, 'base64url')
          if (bytes.byteLength !== length || bytes.toString('base64url') !== input) throw unavailable()
          return bytes
        }
        const key = keys.get(envelope.keyId)
        if (!key) throw unavailable()
        const decipher = createDecipheriv('aes-256-gcm', key, decode(envelope.iv, 12))
        decipher.setAAD(aad(binding))
        decipher.setAuthTag(decode(envelope.tag, 16))
        const plaintext = Buffer.concat([decipher.update(decode(envelope.ciphertext, 43)), decipher.final()]).toString('utf8')
        tokenBytes(plaintext)
        return plaintext
      } catch {
        throw unavailable()
      }
    },
  }
}

/** Dedicated keyring; no development fallback or reuse of an authentication/payment key. */
export function networkPassLinkVaultFromEnvironment(environment: Readonly<Record<string, string | undefined>>): NetworkPassLinkVault {
  try {
    const activeKeyId = environment.NETWORK_PASS_LINK_ACTIVE_KEY_ID
    const serialized = environment.NETWORK_PASS_LINK_ENCRYPTION_KEYS
    if (!activeKeyId || !serialized || serialized.length > 8192) throw new Error('Missing keyring')
    const raw: unknown = JSON.parse(serialized)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid keyring')
    const entries = Object.entries(raw)
    if (!entries.length || entries.length > 16) throw new Error('Invalid key count')
    const keys = new Map<string, Uint8Array>()
    for (const [id, encoded] of entries) {
      if (!validKeyId(id) || typeof encoded !== 'string') throw new Error('Invalid key')
      const key = Buffer.from(encoded, 'base64')
      if (key.length !== 32 || key.toString('base64') !== encoded) throw new Error('Invalid key')
      keys.set(id, key)
    }
    return createNetworkPassLinkVault({ activeKeyId, keys })
  } catch {
    throw new NetworkPassLinkVaultError('NETWORK_C2_LINK_KEY_UNAVAILABLE')
  }
}
