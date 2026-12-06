/**
 * Global polyfills for STUVIN Mobile React Native (Hermes / JavaScriptCore runtime).
 *
 * Hermes on React Native implements AbortController and AbortSignal, but lacks
 * modern static methods such as AbortSignal.timeout().
 */

const g = (
  typeof globalThis !== 'undefined'
    ? globalThis
    : typeof global !== 'undefined'
    ? global
    : typeof window !== 'undefined'
    ? window
    : {}
) as Record<string, any>

const ResolvedAbortSignal =
  g.AbortSignal ??
  (typeof AbortController !== 'undefined'
    ? new AbortController().signal?.constructor
    : undefined)

if (ResolvedAbortSignal && typeof ResolvedAbortSignal.timeout !== 'function') {
  ResolvedAbortSignal.timeout = function timeout(ms: number): AbortSignal {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const error = new Error('The operation was aborted due to timeout')
      error.name = 'TimeoutError'
      controller.abort(error)
    }, ms)
    if (typeof (timer as any)?.unref === 'function') {
      ;(timer as any).unref()
    }
    return controller.signal
  }
}

if (!g.AbortSignal && ResolvedAbortSignal) {
  g.AbortSignal = ResolvedAbortSignal
}

try {
  // Suppress dev LogBox floating banners from covering bottom tabs
  const { LogBox } = require('react-native')
  if (LogBox && typeof LogBox.ignoreAllLogs === 'function') {
    LogBox.ignoreAllLogs(true)
  }
} catch {
  // Ignore in environments without react-native
}

export {}
