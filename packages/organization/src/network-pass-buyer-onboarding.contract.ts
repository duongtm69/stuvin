import { createHash } from 'node:crypto'
import {
  assertNetworkPurchaseScope,
  type NetworkPurchaseScope,
} from './network-pass-purchase.contract'
import { networkPurchasePartyId } from './network-pass-purchase-parties.contract'

export class NetworkPassBuyerOnboardingError extends Error {
  constructor(
    readonly code = 'NETWORK_BUYER_ONBOARDING_INPUT_INVALID',
    readonly status = 400,
    message = 'Chưa thể kích hoạt hồ sơ mua thẻ tại studio phát hành STUVIN.',
  ) {
    super(message)
    this.name = 'NetworkPassBuyerOnboardingError'
  }
}

export interface NetworkPassBuyerOnboardingCommand {
  schemaVersion: 1
  operation: 'ACTIVATE_BUYER_PROFILE'
  commandKey: string
  confirmed: true
  expectedScope: NetworkPurchaseScope
}

export interface NetworkPassBuyerOnboardingReceipt {
  schemaVersion: 1
  commandId: string
  commandKey: string
  issuerOrganizationId: string
  actorId: string
  sessionId: string
  buyer: {
    id: string
    name: string
  }
  portalAccessId: string
  recordedAt: string
}

const invalid = (code = 'NETWORK_BUYER_ONBOARDING_INPUT_INVALID', status = 400): never => {
  throw new NetworkPassBuyerOnboardingError(code, status)
}

function exactObject(raw: unknown, allowedKeys: readonly string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
  const proto = Object.getPrototypeOf(raw)
  if (proto !== Object.prototype && proto !== null) return invalid()
  const row = raw as Record<string, unknown>
  const keys = Reflect.ownKeys(row)
  if (keys.some(k => typeof k !== 'string' || !allowedKeys.includes(k))) return invalid()
  return row
}

export function parseNetworkPassBuyerOnboardingCommandKey(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(raw)) {
    return invalid()
  }
  return raw
}

export function parseNetworkBuyerOnboardingScope(raw: unknown): NetworkPurchaseScope {
  const row = exactObject(raw, ['issuerOrganizationId', 'actorId', 'sessionId'])
  try {
    return {
      issuerOrganizationId: networkPurchasePartyId(row.issuerOrganizationId),
      actorId: networkPurchasePartyId(row.actorId),
      sessionId: networkPurchasePartyId(row.sessionId),
    }
  } catch {
    return invalid()
  }
}

export function parseNetworkPassBuyerOnboardingCommand(raw: unknown): NetworkPassBuyerOnboardingCommand {
  const row = exactObject(raw, ['schemaVersion', 'operation', 'commandKey', 'confirmed', 'expectedScope'])
  if (row.schemaVersion !== 1 || row.operation !== 'ACTIVATE_BUYER_PROFILE' || row.confirmed !== true) {
    return invalid()
  }
  const expectedScope = parseNetworkBuyerOnboardingScope(row.expectedScope)
  return {
    schemaVersion: 1,
    operation: 'ACTIVATE_BUYER_PROFILE',
    commandKey: parseNetworkPassBuyerOnboardingCommandKey(row.commandKey),
    confirmed: true,
    expectedScope,
  }
}

export function assertNetworkBuyerOnboardingScope(
  authority: NetworkPurchaseScope,
  expected: NetworkPurchaseScope,
): void {
  try {
    assertNetworkPurchaseScope(authority, expected)
  } catch {
    throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_CONTEXT_CHANGED', 409)
  }
}

export function networkPassBuyerOnboardingIntentHash(
  authority: NetworkPurchaseScope,
  command: NetworkPassBuyerOnboardingCommand,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: 1,
        operation: command.operation,
        issuerOrganizationId: authority.issuerOrganizationId,
        actorId: authority.actorId,
      }),
    )
    .digest('hex')
}

export async function readNetworkPassBuyerOnboardingBody(request: Request, maxBytes = 8 * 1024): Promise<unknown> {
  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().includes('application/json')) return invalid()
  const declared = request.headers.get('content-length')
  if (declared !== null && (!/^\d+$/u.test(declared) || Number(declared) > maxBytes)) {
    throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_PAYLOAD_TOO_LARGE', 413)
  }
  if (!request.body) return invalid()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      total += part.value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_PAYLOAD_TOO_LARGE', 413)
      }
      chunks.push(part.value)
    }
  } finally {
    reader.releaseLock()
  }
  if (total === 0) return invalid()
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return invalid()
  }
}
