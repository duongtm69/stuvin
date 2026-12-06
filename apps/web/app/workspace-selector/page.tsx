import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@stuvin/auth'
import WorkspaceSelectorClient from './workspace-selector-client'

export const dynamic = 'force-dynamic'

/** Server guard redirecting unauthenticated requests before rendering the workspace selector UI. */
export default async function WorkspaceSelectorPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) {
    redirect('/login')
  }

  return <WorkspaceSelectorClient />
}
