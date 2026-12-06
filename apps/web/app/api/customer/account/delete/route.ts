import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'

export async function POST(_request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const userId = session.user.id

    // Check active customer profiles / memberships
    const activeProfiles = await prisma.customerProfile.findMany({
      where: {
        userId,
        deletedAt: null,
      },
      include: {
        organization: {
          select: { id: true, name: true, slug: true },
        },
      },
    })

    const activeMemberships = await prisma.membership.findMany({
      where: { userId },
      include: {
        organization: {
          select: { id: true, name: true, slug: true },
        },
      },
    })

    const openCount = activeProfiles.length + activeMemberships.length

    if (openCount > 0) {
      return NextResponse.json(
        {
          error:
            'You still have active member accounts open with hosts. Please ask them to delete your account first to confirm there are no pending obligations, e.g. unsettled payments. Once completed, you will be able to remove your account completely.',
          hasOpenAccounts: true,
          openCount,
        },
        { status: 400 },
      )
    }

    // No open accounts: disable/delete user
    await prisma.user.update({
      where: { id: userId },
      data: {
        disabledAt: new Date(),
        disabledReason: 'Customer self-service account deletion',
      },
    })

    return NextResponse.json({
      success: true,
      message: 'Account deleted successfully',
    })
  } catch (error: unknown) {
    console.error('[API Account Delete] Error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    )
  }
}
