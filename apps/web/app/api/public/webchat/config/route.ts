import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@stuvin/db'
import { getWebchatSettings } from '@/lib/webchat-settings'
import { hasWebchatLeadStage } from '@/lib/webchat-pipeline'

export const dynamic = 'force-dynamic'

const publicHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get('studio')
  if (!slug || !/^[a-z0-9-]{1,100}$/i.test(slug)) {
    return NextResponse.json({ error: 'Invalid studio' }, { status: 400, headers: publicHeaders })
  }

  try {
    const org = await prisma.organization.findUnique({
      where: { slug, deletedAt: null },
      select: { id: true, name: true, slug: true, settings: true },
    })
    if (!org) {
      return NextResponse.json({ error: 'Studio not found' }, { status: 404, headers: publicHeaders })
    }

    const settings = getWebchatSettings(org.settings)
    if (!settings.isEnabled) {
      return NextResponse.json({ error: 'Widget disabled' }, { status: 404, headers: publicHeaders })
    }
    if (!(await hasWebchatLeadStage(org.id))) {
      return NextResponse.json({ error: 'Widget unavailable' }, { status: 404, headers: publicHeaders })
    }

    return NextResponse.json({
      data: {
        studioSlug: org.slug,
        studioName: org.name,
        widgetColor: settings.widgetColor,
      },
    }, { headers: publicHeaders })
  } catch (error) {
    console.error('[GET /api/public/webchat/config] error:', error)
    return NextResponse.json({ error: 'Configuration unavailable' }, { status: 500, headers: publicHeaders })
  }
}
