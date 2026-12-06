import { studioScopeHeaders, type StudioScope } from '@/lib/studio-scope-contract'

export interface TeacherResetScope extends StudioScope { viewerSessionId: string }
export const teacherResetAcknowledged = 'Yêu cầu đặt lại mật khẩu đã được tiếp nhận. Vui lòng kiểm tra hộp thư của tài khoản liên kết.'
export const teacherResetUncertain = 'Chưa xác nhận được kết quả yêu cầu. Vui lòng kiểm tra hộp thư trước khi thử lại.'

/** Owned by the page, so closing a menu cannot discard its in-flight guard or receipt. */
export class TeacherPasswordResetRequests {
  private scope: TeacherResetScope | null = null
  private scopeKey: string | null = null
  private generation = 0
  private activeTeacherId: string | null = null
  private targetGeneration = 0
  private allowed = false
  private active = true
  private readonly requests = new Set<string>()
  private readonly failures = new Map<string, string>()
  constructor(private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {}
  changed: () => void = () => {}
  received: (message: string, success: boolean) => void = () => {}

  updateScope(scope: TeacherResetScope | null, allowed: boolean) {
    const key = scope ? JSON.stringify([scope.organizationId, scope.viewerUserId, scope.viewerSessionId]) : null
    if (key !== this.scopeKey) { this.generation++; this.failures.clear(); this.activeTeacherId = null; this.targetGeneration++ }
    this.scope = scope
    this.scopeKey = key
    this.allowed = allowed
  }
  /** Closing a menu preserves feedback; choosing another teacher invalidates the old target. */
  updateActiveTeacher(teacherId: string | null) {
    if (teacherId !== null && teacherId !== this.activeTeacherId) { this.activeTeacherId = teacherId; this.targetGeneration++ }
  }
  activate() { this.active = true }
  deactivate() { this.active = false; this.generation++ }
  canRequest(organizationId: string) { return this.active && this.allowed && !!this.scope && this.scope.organizationId === organizationId }
  private key(teacherId: string, organizationId: string) { return JSON.stringify([this.scopeKey, organizationId, teacherId]) }
  pending(teacherId: string, organizationId: string) { return this.requests.has(this.key(teacherId, organizationId)) }
  failure(teacherId: string, organizationId: string) { return this.failures.get(this.key(teacherId, organizationId)) ?? null }

  async request(teacherId: string, organizationId: string): Promise<void> {
    if (!this.canRequest(organizationId) || !this.scope) return
    const key = this.key(teacherId, organizationId)
    if (this.requests.has(key)) return
    this.updateActiveTeacher(teacherId)
    const scope = { ...this.scope }, generation = this.generation, targetGeneration = this.targetGeneration
    this.requests.add(key)
    this.failures.delete(key)
    this.changed()
    let serverFailure: string | null = null
    try {
      const response = await this.fetcher(`/api/teachers/${encodeURIComponent(teacherId)}/reset-password`, {
        method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(60_000),
        headers: { 'Content-Type': 'application/json', ...studioScopeHeaders(scope), 'x-stuvin-expected-session-id': scope.viewerSessionId }, body: '{}',
      })
      const body: unknown = await response.json()
      const receipt = body && typeof body === 'object' ? body as Record<string, unknown> : null
      if (!response.ok) {
        serverFailure = typeof receipt?.error === 'string' ? receipt.error : 'Không thể xử lý yêu cầu đặt lại mật khẩu.'
        throw new Error('Reset request rejected')
      }
      if (receipt?.success !== true) throw new Error('Reset request acknowledgement missing')
      if (this.active && this.generation === generation && this.targetGeneration === targetGeneration) this.received(teacherResetAcknowledged, true)
    } catch {
      if (this.active && this.generation === generation && this.targetGeneration === targetGeneration) {
        const message = serverFailure ?? teacherResetUncertain
        this.failures.set(key, message)
        this.received(message, false)
      }
    } finally {
      this.requests.delete(key)
      if (this.active) this.changed()
    }
  }
}
