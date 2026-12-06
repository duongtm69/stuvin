'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import Script from 'next/script'

declare global {
  interface Window {
    Tawk_API?: {
      maximize?: () => void
      minimize?: () => void
      toggle?: () => void
      popup?: () => void
      showWidget?: () => void
      hideWidget?: () => void
      onLoad?: () => void
      [key: string]: unknown
    }
    Tawk_LoadStart?: Date
  }
}

export function openTawkChat() {
  if (typeof window !== 'undefined') {
    if (window.Tawk_API && typeof window.Tawk_API.maximize === 'function') {
      window.Tawk_API.maximize()
    } else if (window.Tawk_API && typeof window.Tawk_API.toggle === 'function') {
      window.Tawk_API.toggle()
    } else {
      // If Tawk.to is still downloading / initializing, queue maximize on onLoad
      window.Tawk_API = window.Tawk_API || {}
      const prevOnLoad = window.Tawk_API.onLoad
      window.Tawk_API.onLoad = function () {
        if (typeof prevOnLoad === 'function') {
          try {
            prevOnLoad()
          } catch (e) {
            console.warn(e)
          }
        }
        window.Tawk_API?.maximize?.()
      }
    }
  }
}

export function TawkChat() {
  const pathname = usePathname()
  const [shouldLoad, setShouldLoad] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return

    const hostname = window.location.hostname
    const isLocalhost =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname.endsWith('.localhost')
    if (isLocalhost && process.env.NEXT_PUBLIC_ENABLE_TAWK_LOCAL !== 'true') {
      setShouldLoad(false)
      return
    }
    const appDomain = process.env.NEXT_PUBLIC_APP_DOMAIN || 'stuvin.com'
    // Detect if this is a studio subdomain (e.g. pilot-studio.localhost, studio1.localhost, abc.stuvin.com)
    const isSubdomain =
      (hostname.endsWith('.localhost') && hostname !== 'localhost') ||
      (hostname.endsWith(`.${appDomain}`) && hostname !== appDomain && hostname !== `www.${appDomain}`) ||
      (hostname.endsWith('.stuvin.com') && hostname !== 'stuvin.com' && hostname !== 'www.stuvin.com') ||
      (hostname.endsWith('.stuvin.vn') && hostname !== 'stuvin.vn' && hostname !== 'www.stuvin.vn')

    // Do not show on public studio pages (landing page /, booking /book/*, public studio /u/*)
    const isPublicPage =
      !pathname ||
      pathname === '/' ||
      pathname.startsWith('/book') ||
      pathname.startsWith('/u/') ||
      pathname.startsWith('/webchat/embed/') ||
      pathname.startsWith('/network-passes/share/')

    if (isSubdomain && !isPublicPage) {
      setShouldLoad(true)
      window.Tawk_API?.showWidget?.()
    } else {
      setShouldLoad(false)
      window.Tawk_API?.hideWidget?.()
    }
  }, [pathname])

  if (!shouldLoad) return null

  return (
    <Script
      id="tawk-to-script"
      strategy="afterInteractive"
      onLoad={() => {
        const path = window.location.pathname || ''
        if (path === '/' || path.startsWith('/book') || path.startsWith('/u/') || path.startsWith('/webchat/embed/') || path.startsWith('/network-passes/share/')) {
          window.Tawk_API?.hideWidget?.()
        }
      }}
      dangerouslySetInnerHTML={{
        __html: `
          var Tawk_API=Tawk_API||{}, Tawk_LoadStart=new Date();
          Tawk_API.onLoad = function() {
            var path = window.location.pathname || '';
            if (path === '/' || path.indexOf('/book') === 0 || path.indexOf('/u/') === 0 || path.indexOf('/webchat/embed/') === 0 || path.indexOf('/network-passes/share/') === 0) {
              Tawk_API.hideWidget && Tawk_API.hideWidget();
            }
          };
          (function(){
            var s1=document.createElement("script"),s0=document.getElementsByTagName("script")[0];
            s1.async=true;
            s1.src='https://embed.tawk.to/6a96569dadddbc3447585c0b/1k1dk4lo1';
            s1.charset='UTF-8';
            s1.setAttribute('crossorigin','*');
            s0.parentNode.insertBefore(s1,s0);
          })();
        `,
      }}
    />
  )
}
