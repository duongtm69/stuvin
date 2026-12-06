import { describe, it, expect } from 'vitest'

/**
 * Helper function to compute canonical KPI stats matching apps/web/app/(dashboard)/attendance/page.tsx
 */
function computeAttendanceStats(
  enrolledStudents: Array<{ studentId: string }>,
  records: Array<{ studentId: string; status: string; deletedAt?: string | null }>,
) {
  // 1. Exclude soft-deleted records
  const activeRecords = records.filter((r) => !r.deletedAt)

  // 2. Map studentId -> latest active AttendanceRecord
  const recordsByStudent = new Map(activeRecords.map((r) => [r.studentId, r]))

  // 3. Derive KPI counters directly from enrolledStudents + recordsByStudent
  const enrolledRecords = enrolledStudents
    .map((s) => recordsByStudent.get(s.studentId))
    .filter(Boolean) as Array<{ status: string }>

  const totalEnrolled = enrolledStudents.length
  const markedCount = enrolledRecords.filter((r) => r.status && r.status !== 'PENDING').length
  const unmarkedCount = Math.max(0, totalEnrolled - markedCount)
  const presentCount = enrolledRecords.filter((r) => r.status === 'PRESENT').length
  const absentCount = enrolledRecords.filter((r) => r.status === 'ABSENT').length
  const lateCount = enrolledRecords.filter((r) => r.status === 'LATE').length
  const excusedCount = enrolledRecords.filter((r) => r.status === 'EXCUSED').length

  // Invariants
  expect(markedCount).toBeLessThanOrEqual(totalEnrolled)
  expect(markedCount + unmarkedCount).toBe(totalEnrolled)
  expect(presentCount + absentCount + lateCount + excusedCount).toBe(markedCount)

  return {
    totalEnrolled,
    markedCount,
    unmarkedCount,
    presentCount,
    absentOrExcusedCount: absentCount + excusedCount,
    lateCount,
  }
}

describe('P0 — Attendance KPI Invariants & Regression Sequence', () => {
  const students = [
    { studentId: 'student_a' },
    { studentId: 'student_b' },
    { studentId: 'student_c' },
    { studentId: 'student_d' },
  ]

  it('maintains strict invariants across mark, status transition, delete, and re-mark sequence', () => {
    // Step 0: 0 records
    let records: Array<{ id: string; studentId: string; status: string; deletedAt?: string | null }> = []
    let stats = computeAttendanceStats(students, records)
    expect(stats).toEqual({
      totalEnrolled: 4,
      markedCount: 0,
      unmarkedCount: 4,
      presentCount: 0,
      absentOrExcusedCount: 0,
      lateCount: 0,
    })

    // Step 1: Mark A=PRESENT, B=ABSENT, C=EXCUSED, D=PRESENT
    records = [
      { id: 'r1', studentId: 'student_a', status: 'PRESENT' },
      { id: 'r2', studentId: 'student_b', status: 'ABSENT' },
      { id: 'r3', studentId: 'student_c', status: 'EXCUSED' },
      { id: 'r4', studentId: 'student_d', status: 'PRESENT' },
    ]
    stats = computeAttendanceStats(students, records)
    expect(stats).toEqual({
      totalEnrolled: 4,
      markedCount: 4,
      unmarkedCount: 0,
      presentCount: 2,
      absentOrExcusedCount: 2,
      lateCount: 0,
    })

    // Step 2: Transition Student D: PRESENT -> ABSENT
    records = records.map((r) => (r.studentId === 'student_d' ? { ...r, status: 'ABSENT' } : r))
    stats = computeAttendanceStats(students, records)
    expect(stats).toEqual({
      totalEnrolled: 4,
      markedCount: 4,
      unmarkedCount: 0,
      presentCount: 1,
      absentOrExcusedCount: 3,
      lateCount: 0,
    })

    // Step 3: Delete Student A attendance (soft delete)
    records = records.map((r) => (r.studentId === 'student_a' ? { ...r, deletedAt: '2026-08-10T07:00:00Z' } : r))
    stats = computeAttendanceStats(students, records)
    expect(stats).toEqual({
      totalEnrolled: 4,
      markedCount: 3,
      unmarkedCount: 1,
      presentCount: 0,
      absentOrExcusedCount: 3,
      lateCount: 0,
    })

    // Step 4: Mark Student A = PRESENT again
    records.push({ id: 'r5', studentId: 'student_a', status: 'PRESENT', deletedAt: null })
    stats = computeAttendanceStats(students, records)
    expect(stats).toEqual({
      totalEnrolled: 4,
      markedCount: 4,
      unmarkedCount: 0,
      presentCount: 1,
      absentOrExcusedCount: 3,
      lateCount: 0,
    })
  })
})
