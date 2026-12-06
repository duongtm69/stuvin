export const dynamic = 'force-dynamic'

import { type NextRequest } from 'next/server'
import { prisma, platformPrisma } from '@stuvin/db'
import { isFeatureEnabled } from '@/lib/feature-flags'

const ACTIVE_SW_SCRIPT = `
/**
 * STUVIN Service Worker — Bounded PWA V1
 * Version: stuvin-pwa-v1.0.0
 *
 * Cache Security Rules:
 * 1. Default-Deny: Only explicitly approved immutable static assets and /offline are cached.
 * 2. Dynamic manifest (/manifest.webmanifest) is strictly network-only and NEVER cached.
 * 3. Cache Ownership: During activation, ONLY purge caches prefixed with "stuvin-pwa-". Unrelated caches are never touched.
 * 4. NEVER cache /api/*, authenticated dashboards, checkout, media streams, tokens, or customer data.
 * 5. Non-GET requests bypass the service worker completely without respondWith or replay.
 */

const CACHE_VERSION = 'stuvin-pwa-v1.0.0-assets';
const OFFLINE_FALLBACK_URL = '/offline';

const PRECACHE_ASSETS = [
  '/offline',
  '/logo-icon.png',
  '/icon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-192.png',
  '/icon-maskable-512.png',
  '/favicon.ico',
  '/favicon.svg',
];

// Install: precache offline fallback and public shell assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
      .catch((err) => {
        console.warn('[STUVIN PWA SW] Install precache error:', err);
      })
  );
});

// Activate: delete ONLY obsolete stuvin-pwa-* application caches and claim clients
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name.startsWith('stuvin-pwa-') && name !== CACHE_VERSION)
            .map((name) => caches.delete(name))
        );
      })
      .then(() => self.clients.claim())
  );
});

// Fetch: enforce default-deny caching and strict network-only rules
self.addEventListener('fetch', (event) => {
  const request = event.request;

  // 1. Strictly ignore non-GET requests (mutations must fail visibly when offline, no queuing/replay)
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // 2. Cross-origin requests: ignore/bypass
  if (url.origin !== self.location.origin) {
    return;
  }

  const pathname = url.pathname;

  // 3. Strict Denylist & Dynamic Routes: Always network-only (NEVER CACHE)
  // - Dynamic manifest MUST NOT be SW-cached
  // - /api/*
  // - Authenticated dashboard HTML
  // - /customers, /students, /teachers, /finance, /payroll, /pos, /inbox, /marketing, /media, /settings
  // - /portal/checkout, /api/portal/checkout
  // - /api/portal/media/stream/*, signed URLs
  // - Authentication / login / register
  if (
    pathname === '/manifest.webmanifest' ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/customers') ||
    pathname.startsWith('/students') ||
    pathname.startsWith('/teachers') ||
    pathname.startsWith('/classes') ||
    pathname.startsWith('/schedule') ||
    pathname.startsWith('/attendance') ||
    pathname.startsWith('/finance') ||
    pathname.startsWith('/financials') ||
    pathname.startsWith('/payroll') ||
    pathname.startsWith('/pos') ||
    pathname.startsWith('/marketing') ||
    pathname.startsWith('/inbox') ||
    pathname.startsWith('/media') ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/pricing') ||
    pathname.startsWith('/features') ||
    pathname.startsWith('/unauthorized') ||
    pathname.startsWith('/portal/checkout') ||
    pathname.includes('/media/stream/') ||
    pathname.includes('/mock-upload')
  ) {
    return; // Network-only bypass
  }

  // 4. HTML Navigation: Network-First with Safe /offline Fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => {
        return caches.match(OFFLINE_FALLBACK_URL).then((offlineResponse) => {
          if (offlineResponse) {
            return offlineResponse;
          }
          return new Response('Offline', {
            status: 503,
            statusText: 'Service Unavailable',
            headers: { 'Content-Type': 'text/plain' },
          });
        });
      })
    );
    return;
  }

  // 5. Strict Allowlist: Cache-First with Network Fallback
  // Matches only explicitly approved immutable static build assets and safe icons
  const isImmutableBuildAsset = pathname.startsWith('/_next/static/');
  const isApprovedPublicAsset =
    pathname.startsWith('/fonts/') ||
    pathname === '/offline' ||
    pathname === '/logo-icon.png' ||
    pathname === '/icon.png' ||
    pathname === '/icon-192.png' ||
    pathname === '/icon-512.png' ||
    pathname === '/icon-maskable-192.png' ||
    pathname === '/icon-maskable-512.png' ||
    pathname === '/favicon.ico' ||
    pathname === '/favicon.svg';

  if (isImmutableBuildAsset || isApprovedPublicAsset) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }
        return fetch(request).then((networkResponse) => {
          // Guard: Never cache responses with Set-Cookie, private/no-store, or non-200
          const cacheControl = networkResponse.headers.get('cache-control') || '';
          const hasSetCookie = networkResponse.headers.has('set-cookie');
          const isNoStore = cacheControl.includes('no-store') || cacheControl.includes('private');

          if (networkResponse && networkResponse.status === 200 && !hasSetCookie && !isNoStore) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, responseClone));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // 6. Default: All unspecified routes are NETWORK-ONLY (Default-Deny)
  return;
});
`

const DISABLED_SW_SCRIPT = `
/**
 * STUVIN Service Worker — KILL SWITCH ACTIVE
 * feature_pwa_enabled is disabled for this tenant.
 * Self-unregisters and purges only stuvin-pwa-* caches.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((k) => k.startsWith('stuvin-pwa-')).map((k) => caches.delete(k))
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((k) => k.startsWith('stuvin-pwa-')).map((k) => caches.delete(k))
      );
    })
    .then(() => self.registration.unregister())
    .then(() => self.clients.claim())
  );
});
`

export async function GET(req: NextRequest): Promise<Response> {
  const orgId = req.headers.get('x-org-id') || req.headers.get('x-tenant-id')
  const orgSlug = req.headers.get('x-org-slug')

  let targetOrgId = orgId
  if (!targetOrgId && orgSlug) {
    const org = await (platformPrisma ?? prisma).organization.findFirst({
      where: { slug: orgSlug, deletedAt: null },
      select: { id: true },
    })
    if (org) {
      targetOrgId = org.id
    }
  }

  let pwaEnabled = process.env.NODE_ENV !== 'development'
  if (pwaEnabled && targetOrgId) {
    pwaEnabled = await isFeatureEnabled(targetOrgId, 'feature_pwa_enabled')
  }

  const script = pwaEnabled ? ACTIVE_SW_SCRIPT : DISABLED_SW_SCRIPT

  return new Response(script, {
    status: 200,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'private, no-cache, no-store, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  })
}
