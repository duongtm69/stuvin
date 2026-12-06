'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocale } from 'next-intl'
import { Key, SpinnerGap } from '@phosphor-icons/react'
import { authClient } from '@/lib/auth-client'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { matchesScopedPermission } from '@stuvin/auth/permission-match'
import { TeacherPasswordResetRequests } from '@/lib/teacher-password-reset-request'

/** Call once in the page, above any conditional menu or loading return. */
export function useTeacherPasswordReset(onMessage: (message: string, success: boolean) => void, activeTeacherId: string | null) {
  const identity = useStudioIdentity(), permissions = useStudioPermissions(), { data: session } = authClient.useSession()
  const controller = useRef<TeacherPasswordResetRequests | null>(null)
  if (!controller.current) controller.current = new TeacherPasswordResetRequests()
  const requests = controller.current
  const [, rerender] = useState(0)
  requests.changed = () => rerender(value => value + 1)
  requests.received = onMessage
  requests.updateScope(identity && session?.user.id === identity.viewerUserId
    ? { ...identity, viewerSessionId: session.session.id } : null,
  permissions.some(grant => matchesScopedPermission(grant, 'org.members.manage')))
  requests.updateActiveTeacher(activeTeacherId)
  useEffect(() => { requests.activate(); return () => requests.deactivate() }, [requests])
  return requests
}

export function TeacherPasswordResetButton({ teacherId, organizationId, requests }: {
  teacherId: string; organizationId: string; requests: TeacherPasswordResetRequests
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const pending = requests.pending(teacherId, organizationId), failure = requests.failure(teacherId, organizationId)
  return <div className="w-full"><button type="button" onClick={() => requests.request(teacherId, organizationId)} disabled={!requests.canRequest(organizationId) || pending}
    className="min-h-11 w-full flex items-center gap-2.5 px-3.5 py-2 text-xs sm:text-sm text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
    {pending ? <SpinnerGap size={16} className="animate-spin" /> : <Key size={16} weight="bold" />}
    <span>
      {pending
        ? isVi ? 'Đang gửi yêu cầu…' : 'Sending request…'
        : isVi ? 'Yêu cầu đặt lại mật khẩu' : 'Request password reset'}
    </span>
  </button>
    {failure && <p role="alert" className="px-3.5 py-2 text-xs text-red-600">{failure}</p>}
  </div>
}
