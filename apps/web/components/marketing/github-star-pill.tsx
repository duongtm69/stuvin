'use client'

import { useEffect, useState } from 'react'
import { Star } from '@phosphor-icons/react'
import { formatDisplayStarCount, getOpenSourceConfig } from '@/lib/open-source'

interface PublicGitHubStatsResponse {
  stars?: number | null
  minDisplay?: number
  repoUrl?: string
}

let cachedStatsPromise: Promise<PublicGitHubStatsResponse | null> | null = null

function fetchCachedGitHubStats(): Promise<PublicGitHubStatsResponse | null> {
  if (!cachedStatsPromise) {
    cachedStatsPromise = fetch('/api/public/github-stats', {
      headers: { Accept: 'application/json' },
    })
      .then((res) => (res.ok ? (res.json() as Promise<PublicGitHubStatsResponse>) : null))
      .catch(() => null)
  }
  return cachedStatsPromise
}

export interface GitHubStarPillProps {
  variant?: 'navbar' | 'dark' | 'light'
  initialStars?: number | null
  compact?: boolean
  className?: string
  label?: string
}

export function GitHubStarPill({
  variant = 'navbar',
  initialStars = null,
  compact = false,
  className,
  label = 'GitHub',
}: GitHubStarPillProps) {
  const config = getOpenSourceConfig()
  const [stars, setStars] = useState<number | null>(initialStars)
  const [minDisplay, setMinDisplay] = useState<number>(config.starMinDisplay)

  useEffect(() => {
    if (initialStars !== null) return
    let active = true
    void fetchCachedGitHubStats().then((data) => {
      if (!active || !data) return
      if (typeof data.stars === 'number') {
        setStars(data.stars)
      }
      if (typeof data.minDisplay === 'number') {
        setMinDisplay(data.minDisplay)
      }
    })
    return () => {
      active = false
    }
  }, [initialStars])

  const formattedCount = formatDisplayStarCount(stars, minDisplay)

  const baseStyle: React.CSSProperties =
    variant === 'light'
      ? {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '7px',
          padding: compact ? '6px 11px' : '9px 16px',
          borderRadius: '9999px',
          backgroundColor: '#FFFFFF',
          border: '1px solid #CBD5E1',
          color: '#0F172A',
          fontSize: compact ? '12.5px' : '13.5px',
          fontWeight: 700,
          textDecoration: 'none',
          fontFamily: 'var(--font-inter)',
          transition: 'all 150ms ease',
          whiteSpace: 'nowrap',
        }
      : variant === 'dark'
        ? {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            padding: compact ? '6px 12px' : '10px 18px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.18)',
            color: '#FFFFFF',
            fontSize: compact ? '12.5px' : '13.5px',
            fontWeight: 600,
            textDecoration: 'none',
            fontFamily: 'var(--font-inter)',
            transition: 'all 150ms ease',
            whiteSpace: 'nowrap',
          }
        : {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '5px 11px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(255, 255, 255, 0.09)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            color: '#FFFFFF',
            fontSize: '12.5px',
            fontWeight: 600,
            textDecoration: 'none',
            fontFamily: 'var(--font-inter)',
            transition: 'background-color 150ms ease, border-color 150ms ease',
            whiteSpace: 'nowrap',
          }

  return (
    <a
      href={config.repoUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={formattedCount ? `STUVIN on GitHub (${formattedCount} stars)` : 'STUVIN on GitHub'}
      title={`github.com/${config.repo}`}
      className={className}
      style={baseStyle}
      onMouseEnter={(e) => {
        if (variant === 'light') {
          e.currentTarget.style.backgroundColor = '#F8FAFC'
          e.currentTarget.style.borderColor = '#94A3B8'
        } else {
          e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.18)'
          e.currentTarget.style.borderColor = 'rgba(45, 212, 191, 0.45)'
        }
      }}
      onMouseLeave={(e) => {
        if (variant === 'light') {
          e.currentTarget.style.backgroundColor = '#FFFFFF'
          e.currentTarget.style.borderColor = '#CBD5E1'
        } else {
          e.currentTarget.style.backgroundColor =
            variant === 'navbar' ? 'rgba(255, 255, 255, 0.09)' : 'rgba(255, 255, 255, 0.08)'
          e.currentTarget.style.borderColor =
            variant === 'navbar' ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.18)'
        }
      }}
    >
      <svg width={compact ? 14 : 15} height={compact ? 14 : 15} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 0.297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
      </svg>
      <span>{label}</span>
      {formattedCount && (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            paddingLeft: '6px',
            marginLeft: '1px',
            borderLeft:
              variant === 'light'
                ? '1px solid #CBD5E1'
                : '1px solid rgba(255, 255, 255, 0.22)',
            color: variant === 'light' ? '#0D9488' : '#2DD4BF',
            fontWeight: 700,
          }}
        >
          <Star size={12} weight="fill" />
          <span>{formattedCount}</span>
        </span>
      )}
    </a>
  )
}
