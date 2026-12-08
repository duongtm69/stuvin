'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CaretRight,
  Check,
  Copy,
  Globe,
  Info,
  Lightbulb,
  List,
  MagnifyingGlass,
  PencilSimpleLine,
  WarningCircle,
  X,
} from '@phosphor-icons/react'
import { switchLocale } from '@/lib/locale-client'
import {
  getDocsInternalHref,
  getGitHubEditUrl,
  getMainSiteHref,
} from '@/lib/open-source'
import { getAdjacentDocs, getGroupedDocs, searchDocs } from '@/lib/docs/registry'
import type { DocBlock, DocLocale, DocPageDefinition } from '@/lib/docs/types'
import { GitHubStarPill } from '@/components/marketing/github-star-pill'

interface DocsShellProps {
  doc: DocPageDefinition
  locale: DocLocale
  isDocsHost: boolean
  initialStars: number | null
}

function CodeBlock({
  code,
  language,
  title,
  isVi,
}: {
  code: string
  language: string
  title?: string | undefined
  isVi: boolean
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  }

  return (
    <div
      style={{
        margin: '16px 0',
        borderRadius: '14px',
        overflow: 'hidden',
        border: '1px solid #1E293B',
        backgroundColor: '#020617',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 14px',
          backgroundColor: '#0F172A',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          fontSize: '12px',
          color: '#94A3B8',
          fontFamily: 'var(--font-geist-mono), monospace',
        }}
      >
        <span>{title || language}</span>
        <button
          type="button"
          onClick={handleCopy}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            backgroundColor: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            borderRadius: '7px',
            padding: '3px 9px',
            color: copied ? '#2DD4BF' : '#E2E8F0',
            fontSize: '11.5px',
            fontWeight: 600,
            cursor: 'pointer',
            fontFamily: 'var(--font-inter)',
          }}
        >
          {copied ? <Check size={12} weight="bold" /> : <Copy size={12} weight="bold" />}
          <span>{copied ? (isVi ? 'Đã chép' : 'Copied') : isVi ? 'Sao chép' : 'Copy'}</span>
        </button>
      </div>
      <pre
        style={{
          margin: 0,
          padding: '16px 18px',
          overflowX: 'auto',
          fontFamily: 'var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: '13px',
          lineHeight: 1.75,
          color: '#E2E8F0',
        }}
      >
        <code>{code}</code>
      </pre>
    </div>
  )
}

function renderBlock(
  block: DocBlock,
  key: string,
  isVi: boolean,
  isDocsHost: boolean,
) {
  switch (block.type) {
    case 'paragraph':
      return (
        <p
          key={key}
          style={{
            fontSize: '15px',
            lineHeight: 1.75,
            color: '#334155',
            margin: '0 0 16px 0',
          }}
        >
          {block.text}
        </p>
      )

    case 'list': {
      const ListTag = block.ordered ? 'ol' : 'ul'
      return (
        <ListTag
          key={key}
          style={{
            margin: '0 0 18px 0',
            paddingLeft: '22px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            fontSize: '14.5px',
            lineHeight: 1.65,
            color: '#334155',
          }}
        >
          {block.items.map((item, idx) => (
            <li key={`${key}-${idx}`}>{item}</li>
          ))}
        </ListTag>
      )
    }

    case 'code':
      return (
        <CodeBlock
          key={key}
          code={block.code}
          language={block.language}
          title={block.title}
          isVi={isVi}
        />
      )

    case 'callout': {
      const palette =
        block.tone === 'warning'
          ? { bg: '#FFFBEB', border: '#FDE68A', title: '#92400E', text: '#78350F', icon: WarningCircle, iconColor: '#D97706' }
          : block.tone === 'tip'
            ? { bg: '#F0FDFA', border: '#99F6E4', title: '#0F766E', text: '#115E59', icon: Lightbulb, iconColor: '#0D9488' }
            : { bg: '#EFF6FF', border: '#BFDBFE', title: '#1E40AF', text: '#1E3A8A', icon: Info, iconColor: '#2563EB' }
      const Icon = palette.icon
      return (
        <div
          key={key}
          style={{
            margin: '18px 0',
            padding: '16px 18px',
            borderRadius: '14px',
            backgroundColor: palette.bg,
            border: `1px solid ${palette.border}`,
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
          }}
        >
          <Icon size={20} weight="fill" color={palette.iconColor} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <div style={{ fontSize: '14px', fontWeight: 800, color: palette.title, marginBottom: '4px', fontFamily: 'var(--font-manrope)' }}>
              {block.title}
            </div>
            <div style={{ fontSize: '13.5px', lineHeight: 1.6, color: palette.text }}>{block.text}</div>
          </div>
        </div>
      )
    }

    case 'table':
      return (
        <div
          key={key}
          style={{
            margin: '18px 0',
            overflowX: 'auto',
            borderRadius: '14px',
            border: '1px solid #E2E8F0',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13.5px' }}>
            <thead>
              <tr style={{ backgroundColor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                {block.headers.map((header) => (
                  <th key={header} style={{ padding: '12px 14px', fontWeight: 700, color: '#0F172A' }}>
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr key={`${key}-r-${rIdx}`} style={{ borderBottom: rIdx < block.rows.length - 1 ? '1px solid #E2E8F0' : 'none' }}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={`${key}-r-${rIdx}-c-${cIdx}`}
                      style={{
                        padding: '12px 14px',
                        color: cIdx === 0 ? '#0F172A' : '#475569',
                        fontWeight: cIdx === 0 ? 600 : 400,
                        lineHeight: 1.55,
                      }}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )

    case 'cards':
      return (
        <div
          key={key}
          className="docs-cards-grid"
          style={{
            margin: '18px 0',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '14px',
          }}
        >
          {block.items.map((card) => {
            const targetHref = card.external ? card.href : getDocsInternalHref(card.href, isDocsHost)
            const cardBody = (
              <div
                style={{
                  padding: '18px 20px',
                  borderRadius: '14px',
                  border: '1px solid #E2E8F0',
                  backgroundColor: '#FFFFFF',
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '8px',
                  transition: 'border-color 150ms ease, box-shadow 150ms ease',
                }}
              >
                <div>
                  <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '15px', fontWeight: 800, color: '#0F172A', marginBottom: '5px' }}>
                    {card.title}
                  </div>
                  <div style={{ fontSize: '13px', color: '#64748B', lineHeight: 1.55 }}>{card.description}</div>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12.5px', fontWeight: 700, color: '#0D9488' }}>
                  <span>{isVi ? 'Đọc tiếp' : 'Read guide'}</span>
                  <ArrowRight size={13} weight="bold" />
                </div>
              </div>
            )

            return card.external ? (
              <a key={card.title} href={targetHref} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
                {cardBody}
              </a>
            ) : (
              <Link key={card.title} href={targetHref} style={{ textDecoration: 'none' }}>
                {cardBody}
              </Link>
            )
          })}
        </div>
      )
  }
}

export function DocsShell({ doc, locale, isDocsHost, initialStars }: DocsShellProps) {
  const isVi = locale === 'vi'
  const content = isVi ? doc.vi : doc.en
  const groupedDocs = useMemo(() => getGroupedDocs(), [])
  const adjacent = useMemo(() => getAdjacentDocs(doc.slug), [doc.slug])
  const currentGroup = groupedDocs.find((g) => g.group.id === doc.groupId)?.group
  const editOnGitHubUrl = getGitHubEditUrl(doc.githubEditPath)

  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeSectionId, setActiveSectionId] = useState<string>(content.sections[0]?.id ?? '')
  const searchInputRef = useRef<HTMLInputElement>(null)

  const searchResults = useMemo(() => searchDocs(searchQuery, locale), [searchQuery, locale])

  // Keyboard shortcuts: Cmd+K / Ctrl+K for search, Escape to close modals
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearchOpen((prev) => !prev)
        return
      }
      if (event.key === 'Escape') {
        setSearchOpen(false)
        setMobileNavOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 20)
    } else {
      setSearchQuery('')
    }
  }, [searchOpen])

  // Scroll-spy for right TOC
  useEffect(() => {
    const ids = content.sections.map((s) => s.id)
    if (ids.length === 0) return
    setActiveSectionId(ids[0] ?? '')

    const onScroll = () => {
      let current = ids[0] ?? ''
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= 120) {
          current = id
        }
      }
      setActiveSectionId(current)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [content.sections])

  const renderSidebarNav = (onSelect?: () => void) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {groupedDocs.map(({ group, docs }) => (
        <div key={group.id}>
          <div
            style={{
              fontSize: '11.5px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.07em',
              color: '#64748B',
              marginBottom: '8px',
              paddingLeft: '10px',
              fontFamily: 'var(--font-manrope)',
            }}
          >
            {isVi ? group.titleVi : group.titleEn}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {docs.map((item) => {
              const isActive = item.slug === doc.slug
              const itemContent = isVi ? item.vi : item.en
              return (
                <Link
                  key={item.slug || 'index'}
                  href={getDocsInternalHref(item.slug, isDocsHost)}
                  {...(onSelect ? { onClick: onSelect } : {})}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '7px 10px',
                    borderRadius: '9px',
                    fontSize: '13.5px',
                    fontWeight: isActive ? 700 : 500,
                    color: isActive ? '#0F766E' : '#334155',
                    backgroundColor: isActive ? '#F0FDFA' : 'transparent',
                    borderLeft: isActive ? '2px solid #0D9488' : '2px solid transparent',
                    textDecoration: 'none',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <span>{itemContent.sidebarTitle}</span>
                </Link>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#FFFFFF', color: '#0F172A', fontFamily: 'var(--font-inter)' }}>
      {/* TOP BAR */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 50,
          height: '64px',
          backgroundColor: 'rgba(15, 23, 42, 0.96)',
          backdropFilter: 'blur(16px)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
          padding: '0 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        {/* Left: Mobile drawer button + Brand */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          <button
            type="button"
            className="docs-mobile-menu-btn"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            aria-label={isVi ? 'Mở danh mục tài liệu' : 'Toggle docs menu'}
            aria-expanded={mobileNavOpen}
            style={{
              display: 'none',
              alignItems: 'center',
              justifyContent: 'center',
              width: '34px',
              height: '34px',
              borderRadius: '8px',
              backgroundColor: 'rgba(255, 255, 255, 0.09)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              color: '#FFFFFF',
              cursor: 'pointer',
            }}
          >
            {mobileNavOpen ? <X size={18} weight="bold" /> : <List size={18} weight="bold" />}
          </button>

          <Link
            href={getDocsInternalHref('', isDocsHost)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '9px',
              textDecoration: 'none',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                backgroundColor: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '3px',
              }}
            >
              <Image src="/logo-icon.png" alt="STUVIN" width={24} height={24} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            </div>
            <span style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.02em' }}>
              STUVIN
            </span>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(45, 212, 191, 0.16)',
                border: '1px solid rgba(45, 212, 191, 0.35)',
                color: '#2DD4BF',
                letterSpacing: '0.04em',
              }}
            >
              DOCS
            </span>
          </Link>
        </div>

        {/* Center: Search trigger */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          style={{
            flex: '1 1 auto',
            maxWidth: '380px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '7px 12px',
            borderRadius: '10px',
            backgroundColor: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            color: 'rgba(226, 232, 240, 0.78)',
            fontSize: '13px',
            cursor: 'pointer',
            fontFamily: 'var(--font-inter)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <MagnifyingGlass size={15} weight="bold" />
            <span>{isVi ? 'Tìm tài liệu STUVIN...' : 'Search STUVIN docs...'}</span>
          </span>
          <kbd
            className="docs-desktop-only"
            style={{
              fontSize: '11px',
              padding: '2px 6px',
              borderRadius: '6px',
              backgroundColor: 'rgba(255, 255, 255, 0.1)',
              color: '#CBD5E1',
              fontFamily: 'var(--font-geist-mono), monospace',
            }}
          >
            ⌘K
          </kbd>
        </button>

        {/* Right: GitHub + Locale + STUVIN Cloud CTA */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          <GitHubStarPill variant="navbar" initialStars={initialStars} className="docs-desktop-only" />

          <button
            type="button"
            onClick={() => switchLocale(isVi ? 'en' : 'vi')}
            title="Switch Language"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '5px 10px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(255, 255, 255, 0.09)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Globe size={13} weight="bold" />
            <span>{locale.toUpperCase()}</span>
          </button>

          <a
            href={getMainSiteHref('/', isDocsHost)}
            className="docs-desktop-only"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 14px',
              borderRadius: '9999px',
              backgroundColor: '#2DD4BF',
              color: '#071813',
              fontSize: '12.5px',
              fontWeight: 800,
              textDecoration: 'none',
            }}
          >
            <span>STUVIN Cloud</span>
            <ArrowRight size={13} weight="bold" />
          </a>
        </div>
      </header>

      {/* MOBILE SIDEBAR DRAWER */}
      {mobileNavOpen && (
        <div
          style={{
            position: 'fixed',
            inset: '64px 0 0 0',
            zIndex: 45,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
          }}
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            style={{
              width: '290px',
              maxWidth: '85vw',
              height: '100%',
              backgroundColor: '#FFFFFF',
              padding: '20px 16px 32px',
              overflowY: 'auto',
              borderRight: '1px solid #E2E8F0',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarNav(() => setMobileNavOpen(false))}
            <div style={{ marginTop: '24px', paddingTop: '16px', borderTop: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <GitHubStarPill variant="light" initialStars={initialStars} compact />
              <a
                href={getMainSiteHref('/', isDocsHost)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '9px 14px',
                  borderRadius: '9999px',
                  backgroundColor: '#0F172A',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                <span>STUVIN Cloud</span>
                <ArrowRight size={13} weight="bold" />
              </a>
            </div>
          </aside>
        </div>
      )}

      {/* 3-COLUMN DOCS BODY */}
      <div
        className="docs-layout-grid"
        style={{
          maxWidth: '1400px',
          margin: '0 auto',
          display: 'grid',
          gridTemplateColumns: '264px minmax(0, 1fr) 220px',
          gap: '32px',
          padding: '0 24px',
        }}
      >
        {/* LEFT SIDEBAR */}
        <aside
          className="docs-left-sidebar"
          style={{
            position: 'sticky',
            top: '64px',
            height: 'calc(100vh - 64px)',
            overflowY: 'auto',
            padding: '28px 12px 32px 0',
            borderRight: '1px solid #E2E8F0',
          }}
        >
          {renderSidebarNav()}
        </aside>

        {/* CENTER CONTENT */}
        <main style={{ padding: '32px 8px 80px', minWidth: 0 }}>
          {/* Breadcrumbs */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: '#64748B', marginBottom: '14px' }}>
            <Link href={getDocsInternalHref('', isDocsHost)} style={{ color: '#0D9488', textDecoration: 'none', fontWeight: 600 }}>
              STUVIN Docs
            </Link>
            {currentGroup && (
              <>
                <CaretRight size={12} weight="bold" />
                <span>{isVi ? currentGroup.titleVi : currentGroup.titleEn}</span>
              </>
            )}
          </div>

          {/* Page Header */}
          <div style={{ paddingBottom: '22px', borderBottom: '1px solid #E2E8F0', marginBottom: '28px' }}>
            {content.badge && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  color: '#0D9488',
                  backgroundColor: '#F0FDFA',
                  border: '1px solid #CCFBF1',
                  padding: '3px 10px',
                  borderRadius: '9999px',
                  marginBottom: '10px',
                }}
              >
                <BookOpen size={13} weight="bold" />
                <span>{content.badge}</span>
              </span>
            )}
            <h1
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(28px, 3.4vw, 38px)',
                fontWeight: 800,
                letterSpacing: '-0.03em',
                lineHeight: 1.2,
                color: '#0F172A',
                margin: '0 0 12px 0',
              }}
            >
              {content.title}
            </h1>
            <p style={{ fontSize: '16px', lineHeight: 1.65, color: '#475569', margin: 0 }}>
              {content.description}
            </p>
          </div>

          {/* Sections */}
          {content.sections.map((section) => (
            <section key={section.id} id={section.id} style={{ scrollMarginTop: '84px', marginBottom: '36px' }}>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '22px',
                  fontWeight: 800,
                  letterSpacing: '-0.02em',
                  color: '#0F172A',
                  margin: '0 0 14px 0',
                }}
              >
                {section.heading}
              </h2>
              {section.blocks.map((block, idx) =>
                renderBlock(block, `${section.id}-${idx}`, isVi, isDocsHost),
              )}
            </section>
          ))}

          {/* Edit on GitHub + Prev / Next Footer */}
          <div style={{ marginTop: '48px', paddingTop: '24px', borderTop: '1px solid #E2E8F0' }}>
            <div style={{ marginBottom: '22px' }}>
              <a
                href={editOnGitHubUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#475569',
                  textDecoration: 'none',
                }}
              >
                <PencilSimpleLine size={15} weight="bold" color="#0D9488" />
                <span>{isVi ? 'Chỉnh sửa trang này trên GitHub' : 'Edit this page on GitHub'}</span>
              </a>
            </div>

            <div className="docs-prev-next-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              {adjacent.prev ? (
                <Link
                  href={getDocsInternalHref(adjacent.prev.slug, isDocsHost)}
                  style={{
                    padding: '14px 16px',
                    borderRadius: '14px',
                    border: '1px solid #E2E8F0',
                    textDecoration: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748B', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <ArrowLeft size={12} weight="bold" />
                    {isVi ? 'Bài trước' : 'Previous'}
                  </span>
                  <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                    {(isVi ? adjacent.prev.vi : adjacent.prev.en).sidebarTitle}
                  </span>
                </Link>
              ) : (
                <div />
              )}

              {adjacent.next ? (
                <Link
                  href={getDocsInternalHref(adjacent.next.slug, isDocsHost)}
                  style={{
                    padding: '14px 16px',
                    borderRadius: '14px',
                    border: '1px solid #E2E8F0',
                    textDecoration: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-end',
                    textAlign: 'right',
                    gap: '4px',
                  }}
                >
                  <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748B', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    {isVi ? 'Bài tiếp theo' : 'Next'}
                    <ArrowRight size={12} weight="bold" />
                  </span>
                  <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                    {(isVi ? adjacent.next.vi : adjacent.next.en).sidebarTitle}
                  </span>
                </Link>
              ) : (
                <div />
              )}
            </div>
          </div>
        </main>

        {/* RIGHT STICKY TOC */}
        <aside
          className="docs-right-toc"
          style={{
            position: 'sticky',
            top: '64px',
            height: 'fit-content',
            maxHeight: 'calc(100vh - 80px)',
            overflowY: 'auto',
            padding: '32px 0 24px 12px',
          }}
        >
          <div style={{ fontSize: '11.5px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#64748B', marginBottom: '12px' }}>
            {isVi ? 'Trên trang này' : 'On this page'}
          </div>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderLeft: '1px solid #E2E8F0', paddingLeft: '12px' }}>
            {content.sections.map((section) => {
              const isActive = activeSectionId === section.id
              return (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  style={{
                    fontSize: '12.5px',
                    lineHeight: 1.45,
                    color: isActive ? '#0D9488' : '#64748B',
                    fontWeight: isActive ? 700 : 500,
                    textDecoration: 'none',
                  }}
                >
                  {section.heading}
                </a>
              )
            })}
          </nav>
        </aside>
      </div>

      {/* CMD+K SEARCH MODAL */}
      {searchOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            padding: '84px 16px 24px',
          }}
          onClick={() => setSearchOpen(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '580px',
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              boxShadow: '0 24px 64px -16px rgba(15, 23, 42, 0.45)',
              overflow: 'hidden',
              border: '1px solid #E2E8F0',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px 16px', borderBottom: '1px solid #E2E8F0' }}>
              <MagnifyingGlass size={18} weight="bold" color="#64748B" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isVi ? 'Tìm Docker, RLS, thanh toán, API...' : 'Search Docker, RLS, payments, API...'}
                style={{
                  flex: 1,
                  border: 'none',
                  outline: 'none',
                  fontSize: '15px',
                  color: '#0F172A',
                  fontFamily: 'var(--font-inter)',
                }}
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                style={{
                  border: 'none',
                  background: '#F1F5F9',
                  color: '#475569',
                  borderRadius: '7px',
                  padding: '4px 8px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                ESC
              </button>
            </div>

            <div style={{ maxHeight: '380px', overflowY: 'auto', padding: '10px' }}>
              {searchResults.length === 0 ? (
                <div style={{ padding: '28px 16px', textAlign: 'center', fontSize: '14px', color: '#64748B' }}>
                  {isVi ? 'Không tìm thấy tài liệu phù hợp.' : 'No matching documentation found.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {searchResults.map((result) => (
                    <Link
                      key={result.slug || 'index'}
                      href={getDocsInternalHref(result.slug, isDocsHost)}
                      onClick={() => setSearchOpen(false)}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        textDecoration: 'none',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '3px',
                        backgroundColor: '#F8FAFC',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <span style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>{result.title}</span>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#0D9488' }}>{result.groupTitle}</span>
                      </div>
                      <span style={{ fontSize: '12.5px', color: '#64748B', lineHeight: 1.45 }}>
                        {result.matchedHeading ? `${result.matchedHeading} — ` : ''}
                        {result.description}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media (max-width: 1120px) {
              .docs-layout-grid {
                grid-template-columns: 248px minmax(0, 1fr) !important;
              }
              .docs-right-toc {
                display: none !important;
              }
            }
            @media (max-width: 860px) {
              .docs-layout-grid {
                grid-template-columns: 1fr !important;
              }
              .docs-left-sidebar, .docs-desktop-only {
                display: none !important;
              }
              .docs-mobile-menu-btn {
                display: inline-flex !important;
              }
              .docs-cards-grid, .docs-prev-next-grid {
                grid-template-columns: 1fr !important;
              }
            }
          `,
        }}
      />
    </div>
  )
}
