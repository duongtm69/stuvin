/** Reset authority follows explicit account links, never the teacher's contact email. */
export interface TeacherResetTarget {
  organizationId: string
  userId: string | null
  deletedAt: Date | null
  staffProfileId: string | null
  staffProfile: { id: string; organizationId: string; userId: string | null; deletedAt: Date | null } | null
}

export function teacherResetUserId(organizationId: string, teacher: TeacherResetTarget | null): string | null {
  if (!teacher || teacher.organizationId !== organizationId || teacher.deletedAt) return null
  const staff = teacher.staffProfile
  if (!teacher.staffProfileId && staff) return null
  if (teacher.staffProfileId && (!staff || staff.id !== teacher.staffProfileId || staff.organizationId !== organizationId || staff.deletedAt)) return null
  const direct = teacher.userId, linked = staff?.userId ?? null
  if (direct && linked && direct !== linked) return null
  return direct || linked || null
}
