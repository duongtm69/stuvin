/**
 * packages/pos/src/barcode-scanner.ts
 *
 * Hardware-agnostic Barcode Scanner Input Buffer.
 * Supports USB and Bluetooth keyboard-wedge barcode scanners.
 * 
 * Rules:
 * 1. Rapid key events (< maxIntervalMs, default 50ms) buffer characters.
 * 2. Terminal 'Enter' commits the scanned barcode.
 * 3. Human typing (> 50ms per key) or non-burst keystrokes are ignored/cleared.
 * 4. Keystrokes originating from editable inputs/textareas are ignored.
 * 5. Minimum barcode length (default 3 chars) prevents false positives from single fast keys.
 */

export interface BarcodeScannerOptions {
  maxIntervalMs?: number
  minBarcodeLength?: number
  onScan: (barcode: string) => void
  onError?: ((error: Error) => void) | undefined
}

export class BarcodeScanBuffer {
  private buffer: string[] = []
  private lastKeyTime: number = 0
  private readonly maxIntervalMs: number
  private readonly minBarcodeLength: number
  private readonly onScan: (barcode: string) => void
  private readonly onError?: ((error: Error) => void) | undefined

  constructor(options: BarcodeScannerOptions) {
    this.maxIntervalMs = options.maxIntervalMs ?? 50
    this.minBarcodeLength = options.minBarcodeLength ?? 3
    this.onScan = options.onScan
    this.onError = options.onError
  }

  /**
   * Process a single key event.
   * Returns true if the key was consumed as part of a barcode scan.
   */
  public handleKeyEvent(event: {
    key: string
    timeStamp?: number
    target?: unknown
    isEditableTarget?: boolean
  }): boolean {
    // 1. Ignore if typing in an input/textarea/contenteditable
    if (event.isEditableTarget || this.isElementEditable(event.target)) {
      this.reset()
      return false
    }

    const currentTime = event.timeStamp || Date.now()
    const timeDiff = currentTime - this.lastKeyTime

    // 2. If time between keys exceeds maxIntervalMs and buffer is not empty, reset
    if (this.buffer.length > 0 && timeDiff > this.maxIntervalMs) {
      this.reset()
    }

    // 3. Check for terminal Enter key
    if (event.key === 'Enter') {
      if (this.buffer.length >= this.minBarcodeLength) {
        const barcode = this.buffer.join('').trim()
        this.reset()
        if (barcode.length >= this.minBarcodeLength) {
          try {
            this.onScan(barcode)
            return true
          } catch (err) {
            this.onError?.(err instanceof Error ? err : new Error(String(err)))
          }
        }
      }
      this.reset()
      return false
    }

    // 4. Only accept printable single-character keys (length === 1)
    if (event.key && event.key.length === 1) {
      this.buffer.push(event.key)
      this.lastKeyTime = currentTime
      return true
    }

    return false
  }

  public reset(): void {
    this.buffer = []
    this.lastKeyTime = 0
  }

  public getBufferLength(): number {
    return this.buffer.length
  }

  public getCurrentBuffer(): string {
    return this.buffer.join('')
  }

  private isElementEditable(target: unknown): boolean {
    if (!target || typeof target !== 'object') return false

    const el = target as {
      tagName?: string
      isContentEditable?: boolean
      getAttribute?: (name: string) => string | null
    }

    const tag = el.tagName?.toUpperCase()
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return true
    }

    if (el.isContentEditable === true) {
      return true
    }

    if (el.getAttribute && el.getAttribute('contenteditable') === 'true') {
      return true
    }

    return false
  }
}
