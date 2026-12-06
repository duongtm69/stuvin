import { platformPrisma as prisma } from '../packages/db/src/index.ts'
import { GET as getManifest } from '../apps/web/app/manifest.webmanifest/route'
import { NextRequest } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'

async function runTest() {
  console.log('🚀 [TEST 19] Testing Mobile Experience & Branded App PWA (Real Database & Components)...')

  // 1. Get or create a test studio organization in real PostgreSQL
  const org = await prisma.organization.findFirst({
    where: { deletedAt: null },
    select: { id: true, name: true, slug: true, settings: true },
  })

  if (!org) {
    throw new Error('No active organization found in database.')
  }
  console.log(`✅ Using active studio organization: "${org.name}" (${org.slug}, id: ${org.id})`)

  // 2. Test Tenant-Aware Dynamic Web App Manifest
  const manifestReq = new NextRequest(`http://${org.slug}.localhost:4000/manifest.webmanifest`, {
    headers: {
      'x-tenant-id': org.id,
      'x-org-id': org.id,
      'x-org-slug': org.slug,
      'x-org-name': encodeURIComponent(org.name),
    },
  })

  const manifestRes = await getManifest(manifestReq)
  if (manifestRes.status !== 200) {
    throw new Error(`Manifest returned status ${manifestRes.status}`)
  }

  const manifestJson = await manifestRes.json()
  console.log('📦 PWA Manifest generated:', {
    id: manifestJson.id,
    name: manifestJson.name,
    short_name: manifestJson.short_name,
    start_url: manifestJson.start_url,
    display: manifestJson.display,
    orientation: manifestJson.orientation,
    theme_color: manifestJson.theme_color,
  })

  if (manifestJson.start_url !== '/portal') {
    throw new Error(`Expected start_url to be '/portal', got '${manifestJson.start_url}'`)
  }
  if (manifestJson.display !== 'standalone') {
    throw new Error(`Expected display to be 'standalone', got '${manifestJson.display}'`)
  }
  if (!manifestJson.id.includes(org.id)) {
    throw new Error(`Expected manifest id to include org.id, got '${manifestJson.id}'`)
  }
  if (!Array.isArray(manifestJson.icons) || manifestJson.icons.length < 4) {
    throw new Error(`Expected at least 4 PWA icons for mobile devices, got ${manifestJson.icons?.length}`)
  }
  console.log('✅ Dynamic Branded Web App Manifest verified!')

  // 3. Verify /portal entry page exists and routes to /customer/feed
  const portalPagePath = path.resolve(process.cwd(), 'apps/web/app/portal/page.tsx')
  if (!fs.existsSync(portalPagePath)) {
    throw new Error(`apps/web/app/portal/page.tsx does not exist!`)
  }
  const portalContent = fs.readFileSync(portalPagePath, 'utf8')
  if (!portalContent.includes("redirect('/customer/feed')")) {
    throw new Error("portal/page.tsx does not redirect to '/customer/feed'")
  }
  console.log('✅ Portal start_url entry point (/portal -> /customer/feed) verified!')

  // 4. Verify Customer Layout Mobile Experience & Bottom Navigation Bar
  const layoutPath = path.resolve(process.cwd(), 'apps/web/app/customer/layout.tsx')
  const layoutContent = fs.readFileSync(layoutPath, 'utf8')

  // 4.1 Check aside is hidden on mobile
  if (!layoutContent.includes('className="hidden md:flex flex-col"')) {
    throw new Error('Sidebar aside is not configured to hide on mobile screens (hidden md:flex flex-col)!')
  }

  // 4.2 Check mobile header with studio branding
  if (!layoutContent.includes('className="flex md:hidden items-center gap-2.5"')) {
    throw new Error('Mobile header branding is missing!')
  }

  // 4.3 Check Mobile Bottom Navigation Bar
  if (!layoutContent.includes('aria-label="Mobile Navigation"')) {
    throw new Error('Mobile Bottom Navigation Bar is missing aria-label="Mobile Navigation"!')
  }
  if (!layoutContent.includes('mobileNavItems.map')) {
    throw new Error('mobileNavItems mapping is missing from Mobile Bottom Navigation!')
  }

  // 4.4 Check 5 key mobile tabs
  const expectedTabs = ['/customer/feed', '/customer/classes', '/customer/courses', '/customer/inbox', '/customer/profile']
  for (const tab of expectedTabs) {
    if (!layoutContent.includes(tab)) {
      throw new Error(`Missing expected mobile tab: ${tab}`)
    }
  }

  // 4.5 Check unread badge on mobile inbox
  if (!layoutContent.includes('item.badge !== undefined && item.badge > 0')) {
    throw new Error('Mobile Bottom Navigation does not support unread badges on mobile!')
  }

  console.log('✅ Mobile Bottom Navigation Bar & Responsive Mobile Layout verified!')

  // 5. Verify Brand Name Capitalization Rule: No lowercase/titlecase "Stuvin" in user-facing copy
  const forbiddenMatches = layoutContent.match(/["'>\s]Stuvin["'<\s]/g)
  if (forbiddenMatches && forbiddenMatches.length > 0) {
    throw new Error(`Found non-capitalized brand name 'Stuvin': ${forbiddenMatches.join(', ')}`)
  }
  console.log('✅ Brand Name Capitalization (STUVIN) strictly respected!')

  console.log('🎉 ALL TESTS FOR MỤC 19 (MOBILE EXPERIENCE & BRANDED APP PWA) PASSED 100%!')
}

runTest()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Test failed:', err)
    process.exit(1)
  })
