/**
 * apps/web/app/api/customer/waivers/route.ts
 *
 * Forensic Waiver Evidence API
 *
 * Enforces:
 * 1. ZERO privileged Prisma (uses withTenantContext under stuvin_app with PostgreSQL RLS)
 * 2. Strict tenant isolation under PostgreSQL RLS
 * 3. Adult self-signing & Dependent proxy signing with PARENT/GUARDIAN authorization
 * 4. Exact content hash + server-authoritative timestamping
 */

import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import {
  WaiverService,
  WaiverAuthorizationError,
  WaiverNotFoundError,
  WaiverImmutabilityError,
} from '@stuvin/customer'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    const { searchParams } = new URL(req.url)
    const organizationId = searchParams.get('organizationId')
    const participantCustomerProfileId = searchParams.get('participantCustomerProfileId')

    if (!organizationId) {
      return Response.json({ error: 'organizationId is required' }, { status: 400 })
    }

    const waiverService = new WaiverService()
    const templates = await waiverService.getStudioWaiverTemplates(organizationId)

    let signedWaivers: any[] = []

    if (session?.user) {
      await withTenantContext(organizationId, async (tenantDb) => {
        const signerProfile = await tenantDb.customerProfile.findFirst({
          where: {
            organizationId,
            userId: session.user.id,
            deletedAt: null,
          },
        })

        if (signerProfile) {
          const targetProfileId = participantCustomerProfileId || signerProfile.id
          // If participant differs from signer, verify guardian/parent relationship
          if (targetProfileId !== signerProfile.id) {
            const rel = await tenantDb.customerRelationship.findFirst({
              where: {
                organizationId,
                customerId: signerProfile.id,
                relatedCustomerId: targetProfileId,
                status: 'ACTIVE',
                deletedAt: null,
              },
            })
            if (!rel || !['PARENT', 'GUARDIAN'].includes(rel.relationshipType)) {
              throw new WaiverAuthorizationError('Forbidden: Unauthorized access to participant waivers')
            }
          }

          signedWaivers = await waiverService.listCustomerSignedWaivers(
            organizationId,
            targetProfileId,
            tenantDb,
          )
        }
      })
    }

    return Response.json({
      success: true,
      templates,
      signedWaivers,
    })
  } catch (err: any) {
    if (err instanceof WaiverAuthorizationError) {
      return Response.json({ error: err.message }, { status: 403 })
    }
    console.error('[API /api/customer/waivers] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Vui lòng đăng nhập để ký bản cam kết' }, { status: 401 })
    }

    const body = await req.json()
    const {
      organizationId,
      participantCustomerProfileId,
      waiverType = 'GENERAL',
      waiverVersion,
      signerFullName,
      signerEmail,
      relationshipType,
      idempotencyKey,
    } = body

    if (!organizationId) {
      return Response.json({ error: 'organizationId is required' }, { status: 400 })
    }

    const reqHeaders = await headers()
    const ipAddress = reqHeaders.get('x-forwarded-for') || reqHeaders.get('x-real-ip') || '127.0.0.1'
    const userAgent = reqHeaders.get('user-agent') || 'browser'

    const waiverService = new WaiverService()
    let signedRecord: any

    await withTenantContext(organizationId, async (tenantDb) => {
      // Resolve or create signer's customer profile in this studio
      let signerProfile = await tenantDb.customerProfile.findFirst({
        where: {
          organizationId,
          userId: session.user.id,
          deletedAt: null,
        },
      })

      if (!signerProfile) {
        signerProfile = await tenantDb.customerProfile.create({
          data: {
            organizationId,
            userId: session.user.id,
            fullName: signerFullName || session.user.name || 'Học viên',
            email: signerEmail || session.user.email || `customer_${session.user.id}@stuvin.local`,
            phone: '0900000000',
            status: 'ACTIVE',
          },
        })
      }

      const targetParticipantId = participantCustomerProfileId || signerProfile.id

      signedRecord = await waiverService.signWaiver({
        organizationId,
        participantCustomerProfileId: targetParticipantId,
        signerCustomerProfileId: signerProfile.id,
        signerUserId: session.user.id,
        waiverType,
        waiverVersion,
        signerFullName: signerFullName || signerProfile.fullName,
        signerEmail: signerEmail || signerProfile.email || session.user.email || '',
        relationshipType: targetParticipantId === signerProfile.id ? undefined : relationshipType,
        acceptanceMechanism: 'CLICKWRAP_CHECKBOX',
        sourceRoute: '/api/customer/waivers',
        ipAddress,
        userAgent,
        idempotencyKey,
        customDb: tenantDb,
      })
    })

    return Response.json({
      success: true,
      message: 'Bản cam kết đã được ký thành công!',
      signedWaiver: signedRecord,
    })
  } catch (err: any) {
    if (err instanceof WaiverAuthorizationError) {
      return Response.json({ error: err.message }, { status: 403 })
    }
    if (err instanceof WaiverNotFoundError) {
      return Response.json({ error: err.message }, { status: 404 })
    }
    if (err instanceof WaiverImmutabilityError) {
      return Response.json({ error: err.message }, { status: 400 })
    }
    console.error('[API POST /api/customer/waivers] Error:', err)
    return Response.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
