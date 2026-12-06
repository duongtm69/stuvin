/**
 * attendance.window.ts — CANONICAL_CHECKIN_WINDOW_AUTHORITY
 *
 * Single authority for validating real-time attendance check-in windows.
 * All real-time self/kiosk check-in entrypoints MUST consume this authority.
 * Uses UTC epoch timestamps (getTime()) ensuring strict DST & timezone independence.
 */

export interface CheckInWindowValidationResult {
  allowed: boolean
  status?: 'PRESENT' | 'LATE'
  reason?: 'CHECK_IN_TOO_EARLY' | 'CHECK_IN_TOO_LATE'
}

export interface CheckInWindowOptions {
  allowStaffOverride?: boolean
  earliestBufferMs?: number // Default: 30 minutes
  latestBufferMs?: number   // Default: 15 minutes after session end
  lateThresholdMs?: number  // Default: 15 minutes after session start
}

export const CANONICAL_EARLIEST_BUFFER_MS = 30 * 60 * 1000 // 30 mins before session start
export const CANONICAL_LATEST_BUFFER_MS = 15 * 60 * 1000   // 15 mins after session end
export const CANONICAL_LATE_THRESHOLD_MS = 15 * 60 * 1000  // 15 mins after session start

/**
 * Validates whether the current timestamp falls within the permitted check-in window.
 * 
 * Invariants:
 * 1. Early cutoff: now < startsAt - 30 minutes -> CHECK_IN_TOO_EARLY
 * 2. Late cutoff: now > endsAt + 15 minutes -> CHECK_IN_TOO_LATE
 * 3. Lateness: startsAt + 15 minutes < now <= endsAt + 15 minutes -> status: LATE
 * 4. On-time: startsAt - 30 minutes <= now <= startsAt + 15 minutes -> status: PRESENT
 */
export function validateCheckInWindow(
  sessionStartsAt: Date | string,
  sessionEndsAt: Date | string,
  currentTime: Date | string = new Date(),
  options?: CheckInWindowOptions,
): CheckInWindowValidationResult {
  if (options?.allowStaffOverride) {
    return { allowed: true, status: 'PRESENT' }
  }

  const nowMs = typeof currentTime === 'string' ? new Date(currentTime).getTime() : currentTime.getTime()
  const startsAtMs = typeof sessionStartsAt === 'string' ? new Date(sessionStartsAt).getTime() : sessionStartsAt.getTime()
  const endsAtMs = typeof sessionEndsAt === 'string' ? new Date(sessionEndsAt).getTime() : sessionEndsAt.getTime()

  const earliestBuffer = options?.earliestBufferMs ?? CANONICAL_EARLIEST_BUFFER_MS
  const latestBuffer = options?.latestBufferMs ?? CANONICAL_LATEST_BUFFER_MS
  const lateThreshold = options?.lateThresholdMs ?? CANONICAL_LATE_THRESHOLD_MS

  if (nowMs < startsAtMs - earliestBuffer) {
    return { allowed: false, reason: 'CHECK_IN_TOO_EARLY' }
  }

  if (nowMs > endsAtMs + latestBuffer) {
    return { allowed: false, reason: 'CHECK_IN_TOO_LATE' }
  }

  const status = nowMs > startsAtMs + lateThreshold ? 'LATE' : 'PRESENT'
  return { allowed: true, status }
}
