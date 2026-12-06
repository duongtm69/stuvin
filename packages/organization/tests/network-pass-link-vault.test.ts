import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createNetworkPassLinkVault, networkPassLinkVaultFromEnvironment } from '../src/network-pass-link-vault'

describe('STUVIN Network Pass encrypted link delivery', () => {
  const oldKey = randomBytes(32), newKey = randomBytes(32)
  const binding = { organizationId: 'service-org', actorId: 'actor', commandId: 'command', linkId: 'link' }
  const vault = createNetworkPassLinkVault({ activeKeyId: 'v1', keys: new Map([['v1', oldKey]]) })
  const token = randomBytes(32).toString('base64url')
  it('recovers the exact token while repeated encryption has fresh nonces', () => {
    const first = vault.seal(token, binding), second = vault.seal(token, binding)
    expect(first).not.toEqual(second)
    expect(first).not.toContain(token)
    expect(vault.open(first, binding)).toBe(token)
    expect(vault.open(second, binding)).toBe(token)
  })
  it.each(['organizationId', 'actorId', 'commandId', 'linkId'] as const)('rejects ciphertext transplanted to a different %s', field => {
    expect(() => vault.open(vault.seal(token, binding), { ...binding, [field]: 'other' })).toThrow('NETWORK_C2_LINK_DELIVERY_UNAVAILABLE')
  })
  it('rejects tampering without exposing crypto internals or the token', () => {
    const encrypted = JSON.parse(vault.seal(token, binding)) as { ciphertext: string }
    const body = Buffer.from(encrypted.ciphertext, 'base64url'); body[0] = body[0]! ^ 1
    encrypted.ciphertext = body.toString('base64url')
    expect(() => vault.open(JSON.stringify(encrypted), binding)).toThrow('NETWORK_C2_LINK_DELIVERY_UNAVAILABLE')
  })
  it('retains recovery across active key rotation when the old key remains configured', () => {
    const encrypted = vault.seal(token, binding)
    const rotated = createNetworkPassLinkVault({ activeKeyId: 'v2', keys: new Map([['v1', oldKey], ['v2', newKey]]) })
    expect(rotated.open(encrypted, binding)).toBe(token)
    expect(JSON.parse(rotated.seal(token, binding))).toMatchObject({ keyId: 'v2' })
    const removed = createNetworkPassLinkVault({ activeKeyId: 'v2', keys: new Map([['v2', newKey]]) })
    expect(() => removed.open(encrypted, binding)).toThrow('NETWORK_C2_LINK_DELIVERY_UNAVAILABLE')
  })
  it('copies supplied key bytes rather than relying on a mutable caller buffer', () => {
    const key = randomBytes(32), instance = createNetworkPassLinkVault({ activeKeyId: 'k', keys: new Map([['k', key]]) })
    const encrypted = instance.seal(token, binding); key.fill(0)
    expect(instance.open(encrypted, binding)).toBe(token)
  })
  it('requires a dedicated canonical keyring with an actual active key', () => {
    expect(() => networkPassLinkVaultFromEnvironment({})).toThrow('NETWORK_C2_LINK_KEY_UNAVAILABLE')
    expect(() => networkPassLinkVaultFromEnvironment({ NETWORK_PASS_LINK_ACTIVE_KEY_ID: 'missing', NETWORK_PASS_LINK_ENCRYPTION_KEYS: JSON.stringify({ v1: oldKey.toString('base64') }) })).toThrow('NETWORK_C2_LINK_KEY_UNAVAILABLE')
    const fromEnv = networkPassLinkVaultFromEnvironment({ NETWORK_PASS_LINK_ACTIVE_KEY_ID: 'v1', NETWORK_PASS_LINK_ENCRYPTION_KEYS: JSON.stringify({ v1: oldKey.toString('base64') }) })
    expect(fromEnv.open(vault.seal(token, binding), binding)).toBe(token)
  })
  it.each(['', 'not-a-token', 'A'.repeat(44)])('refuses invalid capability token %s', invalid => {
    expect(() => vault.seal(invalid, binding)).toThrow('NETWORK_C2_LINK_DELIVERY_UNAVAILABLE')
  })
})
