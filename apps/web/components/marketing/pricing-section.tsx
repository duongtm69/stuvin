'use client'

import React from 'react'
import Link from 'next/link'
import { ArrowRight } from '@phosphor-icons/react'
import { useTranslations } from 'next-intl'

export interface PublicPreFooterCTAProps {
  id?: string
  variant?: 'split-image' | 'centered-dark'
  icon?: React.ReactNode
  bgImage?: string | null
  altText?: string
  eyebrow?: React.ReactNode
  title?: React.ReactNode
  subtitle?: React.ReactNode
  ctaText?: string
  ctaHref?: string
  secondaryCtaText?: string
  secondaryCtaHref?: string
  objectPosition?: string
  minHeight?: string
  paddingTop?: string
  paddingBottom?: string
  isHomepage?: boolean
}

export function PublicPreFooterCTA({
  id = 'pricing',
  variant = 'split-image',
  icon,
  bgImage,
  altText = 'STUVIN Studio Platform',
  eyebrow,
  title,
  subtitle,
  ctaText,
  ctaHref = '/register',
  secondaryCtaText,
  secondaryCtaHref = '/register?type=demo',
  objectPosition,
  minHeight,
  paddingTop,
  paddingBottom,
  isHomepage = false,
}: PublicPreFooterCTAProps = {}) {
  const t = useTranslations('marketing.runItRight')

  const isCentered = variant === 'centered-dark' || bgImage === null
  const resolvedBgImage = isCentered ? null : (bgImage || '/images/reformer-curtain-bg.jpg')
  const resolvedEyebrow = eyebrow !== undefined ? eyebrow : (isCentered ? null : t('eyebrow'))
  const resolvedTitle = title !== undefined ? title : t('title')
  const resolvedCtaText = ctaText !== undefined ? ctaText : t('ctaDemo')

  // Default heights:
  // - Homepage uses 880px / 280px / 160px for full-bleed curtain reveal.
  // - Centered dark mode uses 520px / 90px / 90px (symmetrical vertical centering with ample breathing room).
  // - Subpages default to 580px / 120px / 120px.
  const isHome = isHomepage || (!bgImage && !title)
  const resolvedMinHeight = minHeight || (isCentered ? '520px' : (isHome ? '880px' : '580px'))
  const resolvedPaddingTop = paddingTop || (isCentered ? '90px' : (isHome ? '280px' : '120px'))
  const resolvedPaddingBottom = paddingBottom || (isCentered ? '90px' : (isHome ? '160px' : '120px'))
  const resolvedObjectPosition = objectPosition || (isHome ? '50% 0%' : '50% 25%')

  return (
    <section
      id={id}
      style={{
        position: 'relative',
        width: '100%',
        minHeight: resolvedMinHeight,
        paddingTop: resolvedPaddingTop,
        paddingBottom: resolvedPaddingBottom,
        paddingLeft: '32px',
        paddingRight: '32px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        backgroundColor: '#0F172A',
        zIndex: 1,
      }}
    >
      {/* Background Reformer / Studio Photo (Only rendered in split-image mode) */}
      {!isCentered && resolvedBgImage && (
        <>
          <img
            src={resolvedBgImage}
            alt={altText}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: resolvedObjectPosition,
              zIndex: 0,
            }}
          />

          {/* Left Vignette: Deep Navy contrast for text on the left, clear view of subjects on the right */}
          <div
            className="prefooter-vignette"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 1,
              background:
                'linear-gradient(90deg, rgba(15, 23, 42, 0.96) 0%, rgba(15, 23, 42, 0.88) 40%, rgba(15, 23, 42, 0.25) 70%, transparent 100%)',
              pointerEvents: 'none',
            }}
          />

          {/* Bottom Fade: Seamless transition into the solid dark footer */}
          <div
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              height: '140px',
              zIndex: 1,
              background:
                'linear-gradient(to bottom, transparent 0%, rgba(15, 23, 42, 0.75) 60%, #0F172A 100%)',
              pointerEvents: 'none',
            }}
          />
        </>
      )}

      {/* Content Container */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          maxWidth: isCentered ? '860px' : '1280px',
          margin: '0 auto',
          width: '100%',
        }}
      >
        {isCentered ? (
          /* Centered Minimalist Layout (Matching reference image) */
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              width: '100%',
            }}
          >
            {/* Center Top Icon / Brand Mark */}
            <div
              style={{
                marginBottom: '22px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {icon || (
                <div
                  style={{
                    width: '52px',
                    height: '52px',
                    backgroundColor: '#FFFFFF',
                    borderRadius: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '4px',
                    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
                  }}
                >
                  <img
                    src="/logo-icon.png"
                    alt="STUVIN"
                    style={{ width: '44px', height: '44px', objectFit: 'contain' }}
                  />
                </div>
              )}
            </div>

            {/* Optional Eyebrow */}
            {resolvedEyebrow && (
              <div
                style={{
                  fontSize: '13px',
                  fontWeight: 700,
                  color: '#2DD4BF',
                  fontFamily: 'var(--font-inter)',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  marginBottom: '16px',
                }}
              >
                {resolvedEyebrow}
              </div>
            )}

            {/* Headline */}
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(30px, 4.4vw, 54px)',
                fontWeight: 800,
                color: '#FFFFFF',
                lineHeight: 1.38,
                letterSpacing: '-0.03em',
                maxWidth: '840px',
                margin: '0 auto 18px',
              }}
            >
              {resolvedTitle}
            </h2>

            {/* Subtitle */}
            {subtitle && (
              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: 'clamp(15px, 1.5vw, 17px)',
                  color: '#94A3B8',
                  lineHeight: 1.6,
                  maxWidth: '560px',
                  margin: '0 auto 34px',
                }}
              >
                {subtitle}
              </p>
            )}

            {/* Action buttons */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '14px',
                flexWrap: 'wrap',
              }}
            >
              <Link
                href={ctaHref}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  justifyContent: 'center',
                  backgroundColor: '#2DD4BF',
                  color: '#090D16',
                  fontSize: '15px',
                  fontWeight: 700,
                  fontFamily: 'var(--font-inter)',
                  padding: '14px 34px',
                  borderRadius: '9999px',
                  textDecoration: 'none',
                  boxShadow: '0 8px 24px rgba(45, 212, 191, 0.35)',
                  transition: 'all 200ms ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = '#5EEAD4'
                  e.currentTarget.style.transform = 'translateY(-2px)'
                  e.currentTarget.style.boxShadow = '0 12px 28px rgba(45, 212, 191, 0.5)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = '#2DD4BF'
                  e.currentTarget.style.transform = 'none'
                  e.currentTarget.style.boxShadow = '0 8px 24px rgba(45, 212, 191, 0.35)'
                }}
              >
                <span>{resolvedCtaText}</span>
              </Link>

              {secondaryCtaText && (
                <Link
                  href={secondaryCtaHref}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    justifyContent: 'center',
                    backgroundColor: 'rgba(255, 255, 255, 0.08)',
                    border: '1px solid rgba(255, 255, 255, 0.22)',
                    color: '#FFFFFF',
                    fontSize: '15px',
                    fontWeight: 600,
                    fontFamily: 'var(--font-inter)',
                    padding: '14px 28px',
                    borderRadius: '9999px',
                    textDecoration: 'none',
                    transition: 'all 200ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.16)'
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.4)'
                    e.currentTarget.style.transform = 'translateY(-2px)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)'
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.22)'
                    e.currentTarget.style.transform = 'none'
                  }}
                >
                  <span>{secondaryCtaText}</span>
                </Link>
              )}
            </div>
          </div>
        ) : (
          /* Split Image Layout */
          <div style={{ maxWidth: '640px', textAlign: 'left' }}>
            {/* Eyebrow / Kicker */}
            {resolvedEyebrow && (
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: 700,
                  color: '#2DD4BF',
                  fontFamily: 'var(--font-inter)',
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                  marginBottom: '12px',
                }}
              >
                {resolvedEyebrow}
              </div>
            )}

            {/* Headline */}
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(28px, 3.6vw, 42px)',
                fontWeight: 800,
                color: '#FFFFFF',
                lineHeight: 1.22,
                letterSpacing: '-0.03em',
                marginBottom: subtitle ? '16px' : '28px',
              }}
            >
              {resolvedTitle}
            </h2>

            {/* Subtitle / Description if present */}
            {subtitle && (
              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: '16px',
                  color: 'rgba(255, 255, 255, 0.82)',
                  lineHeight: 1.6,
                  marginBottom: '28px',
                }}
              >
                {subtitle}
              </p>
            )}

            {/* Action buttons */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
              <Link
                href={ctaHref}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  justifyContent: 'center',
                  backgroundColor: '#2DD4BF',
                  color: '#090D16',
                  fontSize: '15px',
                  fontWeight: 700,
                  fontFamily: 'var(--font-inter)',
                  padding: '13px 30px',
                  borderRadius: '9999px',
                  textDecoration: 'none',
                  boxShadow: '0 8px 24px rgba(45, 212, 191, 0.35)',
                  transition: 'all 200ms ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = '#5EEAD4'
                  e.currentTarget.style.transform = 'translateY(-2px)'
                  e.currentTarget.style.boxShadow = '0 12px 28px rgba(45, 212, 191, 0.5)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = '#2DD4BF'
                  e.currentTarget.style.transform = 'none'
                  e.currentTarget.style.boxShadow = '0 8px 24px rgba(45, 212, 191, 0.35)'
                }}
              >
                <span>{resolvedCtaText}</span>
                <ArrowRight size={16} weight="bold" />
              </Link>

              {secondaryCtaText && (
                <Link
                  href={secondaryCtaHref}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    justifyContent: 'center',
                    backgroundColor: 'rgba(255, 255, 255, 0.08)',
                    border: '1px solid rgba(255, 255, 255, 0.22)',
                    color: '#FFFFFF',
                    fontSize: '15px',
                    fontWeight: 600,
                    fontFamily: 'var(--font-inter)',
                    padding: '13px 26px',
                    borderRadius: '9999px',
                    textDecoration: 'none',
                    transition: 'all 200ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.16)'
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.4)'
                    e.currentTarget.style.transform = 'translateY(-2px)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)'
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.22)'
                    e.currentTarget.style.transform = 'none'
                  }}
                >
                  <span>{secondaryCtaText}</span>
                </Link>
              )}
            </div>
          </div>
        )}
      </div>

      <style jsx global>{`
        @media (max-width: 640px) {
          .prefooter-vignette {
            background: linear-gradient(180deg, rgba(15, 23, 42, 0.92) 0%, rgba(15, 23, 42, 0.78) 100%) !important;
          }
        }
      `}</style>
    </section>
  )
}

export const PublicPricingSection = PublicPreFooterCTA
