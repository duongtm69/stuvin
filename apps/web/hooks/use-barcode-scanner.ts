'use client'

import { useEffect, useRef } from 'react'
import { BarcodeScanBuffer } from '@stuvin/pos/barcode-scanner'

export interface UseBarcodeScannerOptions {
  onScan: (barcode: string) => void
  onError?: (error: Error) => void
  enabled?: boolean
  maxIntervalMs?: number
  minBarcodeLength?: number
}

export function useBarcodeScanner({
  onScan,
  onError,
  enabled = true,
  maxIntervalMs = 50,
  minBarcodeLength = 3,
}: UseBarcodeScannerOptions) {
  const onScanRef = useRef(onScan)
  const onErrorRef = useRef(onError)

  useEffect(() => {
    onScanRef.current = onScan
  }, [onScan])

  useEffect(() => {
    onErrorRef.current = onError
  }, [onError])

  useEffect(() => {
    if (!enabled) return

    const scanner = new BarcodeScanBuffer({
      maxIntervalMs,
      minBarcodeLength,
      onScan: (barcode) => onScanRef.current(barcode),
      onError: (err) => onErrorRef.current?.(err),
    })

    const handleKeyDown = (event: KeyboardEvent) => {
      scanner.handleKeyEvent({
        key: event.key,
        timeStamp: event.timeStamp,
        target: event.target,
      })
    }

    window.addEventListener('keydown', handleKeyDown, { passive: true })
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [enabled, maxIntervalMs, minBarcodeLength])
}
