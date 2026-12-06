'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { User, CaretDown, Check } from '@phosphor-icons/react'
import { useLocale } from 'next-intl'
import { switchLocale } from '@/lib/locale-client'

interface PublicStudioHeaderProps {
  studioName: string
  logoUrl?: string | null | undefined
  slug?: string | undefined
}

export function PublicStudioHeader({ studioName, logoUrl, slug }: PublicStudioHeaderProps) {
  const [langOpen, setLangOpen] = useState(false)
  const intlLocale = useLocale()
  const [locale, setLocale] = useState(intlLocale || 'vi')

  React.useEffect(() => {
    const match = document.cookie.match(/(?:^|;\s*)stuvin_locale=([^;]+)/)
    if (match?.[1]) {
      setLocale(match[1])
    } else if (intlLocale) {
      setLocale(intlLocale)
    }
  }, [intlLocale])

  const setLocaleCookie = (newLocale: 'vi' | 'en') => {
    setLocale(newLocale)
    setLangOpen(false)
    switchLocale(newLocale)
  }

  const studioHomeHref = slug ? `/u/${slug}` : '/'

  return (
    <header
      style={{
        width: '100%',
        backgroundColor: '#FFFFFF',
        borderBottom: '1px solid var(--color-border, #E2E8F0)',
        padding: '12px 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        position: 'sticky',
        top: 0,
        zIndex: 50,
      }}
    >
      {/* Studio Brand */}
      <Link
        href={studioHomeHref}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          textDecoration: 'none',
          color: 'var(--color-text-primary, #0F172A)',
        }}
      >
        <div
          style={{
            width: '36px',
            height: '36px',
            borderRadius: '8px',
            backgroundColor: '#4F46E5',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 800,
            fontSize: '18px',
            fontFamily: 'var(--font-manrope)',
          }}
        >
          {logoUrl ? (
            <img src={logoUrl} alt={studioName} style={{ width: '100%', height: '100%', borderRadius: '8px', objectFit: 'cover' }} />
          ) : (
            studioName.charAt(0).toUpperCase()
          )}
        </div>
        <span
          style={{
            fontFamily: 'var(--font-manrope)',
            fontWeight: 700,
            fontSize: '18px',
            letterSpacing: '-0.02em',
          }}
        >
          {studioName}
        </span>
      </Link>

      {/* Right Controls: Language & Studio Dashboard link */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        {/* Language Selector */}
        <div style={{ position: 'relative' }}>
          <button
            onClick={() => setLangOpen(!langOpen)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid var(--color-border, #E2E8F0)',
              backgroundColor: '#FFFFFF',
              color: 'var(--color-text-secondary, #475569)',
              fontSize: '13px',
              fontWeight: 500,
              cursor: 'pointer',
              fontFamily: 'var(--font-inter)',
            }}
          >
            <span>{locale === 'vi' ? '🇻🇳 Tiếng Việt' : '🇺🇸 English'}</span>
            <CaretDown size={12} weight="bold" />
          </button>

          {langOpen && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 4px)',
                right: 0,
                width: '150px',
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--color-border, #E2E8F0)',
                borderRadius: '8px',
                boxShadow: 'var(--shadow-dropdown, 0 10px 15px -3px rgba(0,0,0,0.1))',
                padding: '4px',
                zIndex: 100,
                fontFamily: 'var(--font-inter)',
              }}
            >
              <button
                onClick={() => setLocaleCookie('vi')}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: locale === 'vi' ? '#EEF2FF' : 'transparent',
                  color: locale === 'vi' ? '#4F46E5' : '#0F172A',
                  fontSize: '13px',
                  fontWeight: locale === 'vi' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span>🇻🇳 Tiếng Việt</span>
                {locale === 'vi' && <Check size={14} weight="bold" />}
              </button>
              <button
                onClick={() => setLocaleCookie('en')}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: locale === 'en' ? '#EEF2FF' : 'transparent',
                  color: locale === 'en' ? '#4F46E5' : '#0F172A',
                  fontSize: '13px',
                  fontWeight: locale === 'en' ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span>🇺🇸 English</span>
                {locale === 'en' && <Check size={14} weight="bold" />}
              </button>
            </div>
          )}
        </div>

        {/* Member / Staff Login Link */}
        <Link
          href="/login"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 14px',
            borderRadius: '8px',
            backgroundColor: '#4F46E5',
            color: '#FFFFFF',
            fontSize: '13px',
            fontWeight: 600,
            textDecoration: 'none',
            fontFamily: 'var(--font-inter)',
            transition: 'background-color 150ms ease',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#4338CA' }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#4F46E5' }}
        >
          <User size={14} weight="bold" />
          <span>{locale === 'vi' ? 'Đăng nhập' : 'Sign in'}</span>
        </Link>
      </div>
    </header>
  )
}
