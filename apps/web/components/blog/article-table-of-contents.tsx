'use client'

import { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'

export interface HeadingItem {
  id: string
  text: string
  level: number
}

export function ArticleTableOfContents({ headings }: { headings: HeadingItem[] }) {
  const locale = useLocale()
  const isVi = locale === 'vi'

  const [activeId, setActiveId] = useState<string>('')

  useEffect(() => {
    if (headings.length === 0) return

    const handleScroll = () => {
      const headingElements = headings
        .map((h) => document.getElementById(h.id))
        .filter((el): el is HTMLElement => el !== null)

      const scrollPosition = window.scrollY + 160

      let currentActive = headings[0]?.id || ''
      for (const el of headingElements) {
        if (el.offsetTop <= scrollPosition) {
          currentActive = el.id
        } else {
          break
        }
      }
      setActiveId(currentActive)
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    handleScroll()

    return () => window.removeEventListener('scroll', handleScroll)
  }, [headings])

  if (headings.length === 0) return null

  return (
    <nav className="space-y-3" aria-label={isVi ? 'Mục lục bài viết' : 'Table of contents'}>
      <div
        style={{
          fontFamily: 'var(--font-inter)',
          fontSize: '11px',
          fontWeight: 800,
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
          color: '#64748B',
        }}
      >
        {isVi ? 'Mục lục bài viết' : 'Table of Contents'}
      </div>
      <ul className="space-y-2 border-l border-[#E2E8F0] text-sm" style={{ fontFamily: 'var(--font-inter)' }}>
        {headings.map((h) => {
          const isActive = activeId === h.id
          return (
            <li key={h.id} className={h.level === 3 ? 'pl-5' : 'pl-3'}>
              <a
                href={`#${h.id}`}
                style={{
                  color: isActive ? '#0D9488' : '#64748B',
                  fontWeight: isActive ? 700 : 450,
                  borderLeft: isActive ? '2px solid #2DD4BF' : '2px solid transparent',
                  marginLeft: '-13px',
                  paddingLeft: '11px',
                  textDecoration: 'none',
                }}
                className="block transition-all duration-150 leading-snug py-1 hover:text-[#0F172A]"
              >
                {h.text}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
