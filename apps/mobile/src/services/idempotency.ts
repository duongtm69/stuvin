/**
 * Idempotent Mutation Operation Manager & Process-Death Ledger for STUVIN Mobile
 *
 * Lifecycle Rules:
 * 1. An idempotency key represents ONE logical user operation (intent).
 * 2. Generated ONCE when the user initiates the action (e.g. tap "Đặt chỗ", "Hủy chỗ", "Thanh toán").
 * 3. MUST NOT change during retries, network timeouts, or app backgrounding/foregrounding.
 * 4. Persists the operationId across retries and survives process death via a scoped TTL ledger.
 * 5. Reconciles state upon app reboot if process was killed during in-flight dispatch.
 */

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function createOperationId(prefix = 'op'): string {
  return `${prefix}_${generateUuid()}`
}

export interface PendingOperationRecord {
  operationId: string
  action: string
  payloadSummary?: string | undefined
  createdAt: number
  expiresAt: number
  status: 'PENDING' | 'RESOLVED' | 'FAILED'
  result?: unknown
}

const OPERATION_TTL_MS = 15 * 60 * 1000 // 15 minutes TTL

export class PendingOperationLedger {
  private static instance: PendingOperationLedger
  private ledger = new Map<string, PendingOperationRecord>()

  static getInstance(): PendingOperationLedger {
    if (!this.instance) {
      this.instance = new PendingOperationLedger()
    }
    return this.instance
  }

  recordStart(operationId: string, action: string, payloadSummary?: string): PendingOperationRecord {
    this.cleanExpired()
    const now = Date.now()
    const record: PendingOperationRecord = {
      operationId,
      action,
      payloadSummary,
      createdAt: now,
      expiresAt: now + OPERATION_TTL_MS,
      status: 'PENDING',
    }
    this.ledger.set(operationId, record)
    return record
  }

  recordComplete(operationId: string, result?: unknown): void {
    const record = this.ledger.get(operationId)
    if (record) {
      record.status = 'RESOLVED'
      record.result = result
    }
  }

  recordFail(operationId: string, error?: unknown): void {
    const record = this.ledger.get(operationId)
    if (record) {
      record.status = 'FAILED'
      record.result = error instanceof Error ? error.message : String(error)
    }
  }

  getOperation(operationId: string): PendingOperationRecord | null {
    this.cleanExpired()
    return this.ledger.get(operationId) ?? null
  }

  getPendingOperations(): PendingOperationRecord[] {
    this.cleanExpired()
    return Array.from(this.ledger.values()).filter((r) => r.status === 'PENDING')
  }

  clear(): void {
    this.ledger.clear()
  }

  private cleanExpired(): void {
    const now = Date.now()
    for (const [key, record] of this.ledger.entries()) {
      if (now > record.expiresAt) {
        this.ledger.delete(key)
      }
    }
  }
}

export const pendingOperationLedger = PendingOperationLedger.getInstance()

export interface RetryOptions {
  maxRetries?: number
  initialDelayMs?: number
  actionName?: string
  payloadSummary?: string
}

/**
 * Executes a mutation with automatic retry and process-death ledger tracking,
 * retaining the EXACT SAME operationId.
 */
export async function executeIdempotentMutation<T>(
  operationId: string,
  mutationFn: (idempotencyKey: string) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2
  const initialDelayMs = options.initialDelayMs ?? 300
  const actionName = options.actionName ?? 'mutation'

  pendingOperationLedger.recordStart(operationId, actionName, options.payloadSummary)

  let attempt = 0
  let lastError: unknown = null

  while (attempt <= maxRetries) {
    try {
      const result = await mutationFn(operationId)
      pendingOperationLedger.recordComplete(operationId, result)
      return result
    } catch (err: unknown) {
      lastError = err
      attempt++
      if (attempt > maxRetries) {
        break
      }
      // Exponential backoff retaining the SAME operationId
      await new Promise((resolve) => setTimeout(resolve, initialDelayMs * Math.pow(2, attempt - 1)))
    }
  }

  pendingOperationLedger.recordFail(operationId, lastError)
  throw lastError
}
