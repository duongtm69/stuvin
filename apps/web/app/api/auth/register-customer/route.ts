import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json(
        { error: 'Unauthorized', message: 'Vui lòng đăng ký tài khoản trước khi hoàn tất thông tin khách hàng' },
        { status: 401 }
      )
    }

    const userId = session.user.id
    const body = await req.json().catch(() => ({}))
    const { firstName, lastName } = body as { firstName?: string; lastName?: string }

    const fullName = [lastName, firstName].filter(Boolean).join(' ').trim() || session.user.name || 'Customer'

    // Update user's name if provided
    await prisma.user.update({
      where: { id: userId },
      data: {
        name: fullName,
        lastExperience: 'CUSTOMER',
      },
    })

    // Create / ensure user customer workspace
    const customerWsId = `ws_cust_${userId}`
    const customerWs = await prisma.workspace.upsert({
      where: { id: customerWsId },
      update: {
        name: fullName,
      },
      create: {
        id: customerWsId,
        name: fullName,
        slug: `user-${userId.slice(-8)}`,
        type: 'CUSTOMER',
      },
    })

    // Link userWorkspace with role CUSTOMER
    await prisma.userWorkspace.upsert({
      where: {
        userId_workspaceId_role: {
          userId,
          workspaceId: customerWs.id,
          role: 'CUSTOMER',
        },
      },
      update: { status: 'ACTIVE' },
      create: {
        userId,
        workspaceId: customerWs.id,
        role: 'CUSTOMER',
        status: 'ACTIVE',
      },
    })

    // Update last workspace
    await prisma.user.update({
      where: { id: userId },
      data: {
        lastWorkspaceId: customerWs.id,
      },
    })

    // Dispatch STUVIN-parity registration confirmation email
    if (session.user.email) {
      try {
        const { sendStuvinEmail, emailCommandKey } = await import('@/lib/email-delivery-service')
        const origin = req.nextUrl?.origin || 'http://localhost:4000'
        await sendStuvinEmail({
          authority: { kind: 'ACCOUNT', userId },
          commandKey: emailCommandKey('customer-registration', userId),
          templateKey: 'customer_registration_confirmation',
          to: session.user.email,
          locale: 'vi',
          variables: {
            customerName: fullName,
            loginUrl: `${origin}/login`,
          },
        }).catch((err) => console.warn('[RegisterCustomer] Failed to dispatch email:', err))
      } catch (emailErr) {
        console.warn('[RegisterCustomer] Email warning:', emailErr)
      }
    }

    return Response.json({
      success: true,
      redirect: '/customer/classes',
    })
  } catch (error: unknown) {
    console.error('[API /api/auth/register-customer] Error:', error)
    return Response.json(
      { error: 'Internal server error', message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}
