import { describe, it, expect, vi } from 'vitest'
import { BarcodeScanBuffer } from '../src/barcode-scanner.ts'

describe('P1.2-B Task B2 — Hardware Barcode Scanner Buffer & Wedge Simulator', () => {
  it('1. Rapid scanner keystrokes (< 50ms) terminated by Enter triggers onScan callback', () => {
    const onScan = vi.fn()
    const scanner = new BarcodeScanBuffer({
      maxIntervalMs: 50,
      minBarcodeLength: 3,
      onScan,
    })

    const barcode = 'PROD-001'
    let time = 1000

    for (const char of barcode) {
      scanner.handleKeyEvent({ key: char, timeStamp: time })
      time += 20 // 20ms between keys (typical hardware scanner burst)
    }

    // Terminal Enter
    scanner.handleKeyEvent({ key: 'Enter', timeStamp: time + 20 })

    expect(onScan).toHaveBeenCalledTimes(1)
    expect(onScan).toHaveBeenCalledWith('PROD-001')
  })

  it('2. Slow human typing (> 50ms per key) resets buffer and does not trigger onScan', () => {
    const onScan = vi.fn()
    const scanner = new BarcodeScanBuffer({
      maxIntervalMs: 50,
      minBarcodeLength: 3,
      onScan,
    })

    // Human types 'H' ... 'E' ... 'L' ... 'P' slowly (150ms apart)
    scanner.handleKeyEvent({ key: 'H', timeStamp: 1000 })
    scanner.handleKeyEvent({ key: 'E', timeStamp: 1200 }) // 200ms > 50ms -> buffer reset to ['E']
    scanner.handleKeyEvent({ key: 'L', timeStamp: 1400 }) // 200ms -> buffer reset to ['L']
    scanner.handleKeyEvent({ key: 'Enter', timeStamp: 1420 }) // Only 'L' in buffer (len 1 < 3)

    expect(onScan).not.toHaveBeenCalled()
  })

  it('3. Keystrokes originating from editable input elements are completely ignored', () => {
    const onScan = vi.fn()
    const scanner = new BarcodeScanBuffer({
      maxIntervalMs: 50,
      onScan,
    })

    const inputTarget = { tagName: 'INPUT' }
    let time = 1000

    for (const char of 'PROD-002') {
      scanner.handleKeyEvent({ key: char, timeStamp: time, target: inputTarget })
      time += 15
    }
    scanner.handleKeyEvent({ key: 'Enter', timeStamp: time + 15, target: inputTarget })

    expect(onScan).not.toHaveBeenCalled()
    expect(scanner.getBufferLength()).toBe(0)
  })

  it('4. Barcodes shorter than minBarcodeLength (< 3 chars) are rejected', () => {
    const onScan = vi.fn()
    const scanner = new BarcodeScanBuffer({
      minBarcodeLength: 3,
      maxIntervalMs: 50,
      onScan,
    })

    scanner.handleKeyEvent({ key: 'A', timeStamp: 1000 })
    scanner.handleKeyEvent({ key: 'B', timeStamp: 1020 })
    scanner.handleKeyEvent({ key: 'Enter', timeStamp: 1040 }) // Len 2 < 3

    expect(onScan).not.toHaveBeenCalled()
  })

  it('5. Handles consecutive multiple barcode scans accurately', () => {
    const onScan = vi.fn()
    const scanner = new BarcodeScanBuffer({
      maxIntervalMs: 50,
      onScan,
    })

    // First scan: 'OFF-001'
    let t = 1000
    for (const c of 'OFF-001') {
      scanner.handleKeyEvent({ key: c, timeStamp: t })
      t += 10
    }
    scanner.handleKeyEvent({ key: 'Enter', timeStamp: t + 10 })

    // Pause 500ms
    t += 500

    // Second scan: 'GC-500'
    for (const c of 'GC-500') {
      scanner.handleKeyEvent({ key: c, timeStamp: t })
      t += 10
    }
    scanner.handleKeyEvent({ key: 'Enter', timeStamp: t + 10 })

    expect(onScan).toHaveBeenCalledTimes(2)
    expect(onScan).toHaveBeenNthCalledWith(1, 'OFF-001')
    expect(onScan).toHaveBeenNthCalledWith(2, 'GC-500')
  })
})
