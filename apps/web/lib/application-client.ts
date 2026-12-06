import { APPLICATION_PLAN_RANK } from './config/application-catalog'
import { sameStudioScope, studioScopeHeaders, type StudioScope } from './studio-scope-contract'

export type ApplicationScope = StudioScope
export interface ApplicationState extends ApplicationScope {
  success: true
  activeApps: Record<string, boolean>
  planTier: keyof typeof APPLICATION_PLAN_RANK
  totalActive: number
}
export interface ApplicationAcknowledgement extends ApplicationScope {
  success: true
  appId: string
  status: 'ACTIVE' | 'INACTIVE'
  changed: boolean
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const invalid = () => new Error('Chưa nhận được xác nhận hợp lệ. Vui lòng tải lại trạng thái ứng dụng để đối chiếu.')
export const applicationQueryKey = (scope: ApplicationScope) => ['apps-activations', scope.organizationId, scope.viewerUserId] as const
export const sameApplicationScope = sameStudioScope

export function readApplicationState(value: unknown, scope: ApplicationScope): ApplicationState {
  const data = record(value), active = record(data.activeApps)
  if (
    data.success !== true || !sameApplicationScope(scope, {
      organizationId: typeof data.organizationId === 'string' ? data.organizationId : '',
      viewerUserId: typeof data.viewerUserId === 'string' ? data.viewerUserId : '',
    }) ||
    data.activeApps === null || typeof data.activeApps !== 'object' || Array.isArray(data.activeApps) ||
    Object.values(active).some(item => typeof item !== 'boolean') ||
    typeof data.planTier !== 'string' || !Object.hasOwn(APPLICATION_PLAN_RANK, data.planTier) ||
    !Number.isInteger(data.totalActive) || data.totalActive !== Object.values(active).filter(item => item === true).length
  ) throw invalid()
  return data as unknown as ApplicationState
}

export function readApplicationAcknowledgement(
  value: unknown, scope: ApplicationScope, appId: string, active: boolean,
): ApplicationAcknowledgement {
  const data = record(value)
  if (
    data.success !== true || data.organizationId !== scope.organizationId || data.viewerUserId !== scope.viewerUserId ||
    data.appId !== appId || data.status !== (active ? 'ACTIVE' : 'INACTIVE') || typeof data.changed !== 'boolean'
  ) throw invalid()
  return data as unknown as ApplicationAcknowledgement
}

export async function changeApplication(
  scope: ApplicationScope, appId: string, active: boolean,
): Promise<ApplicationAcknowledgement> {
  const response = await fetch(`/api/apps/${encodeURIComponent(appId)}?action=${active ? 'activate' : 'deactivate'}`, { method: 'PATCH', headers: studioScopeHeaders(scope) })
    .catch(() => { throw invalid() })
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const details = record(payload)
    throw new Error(typeof details.error === 'string' ? details.error : 'Chưa thay đổi được ứng dụng. Vui lòng tải lại trạng thái để đối chiếu.')
  }
  return readApplicationAcknowledgement(payload, scope, appId, active)
}
