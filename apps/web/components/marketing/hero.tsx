'use client'

import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight, GitBranch, Play, X } from '@phosphor-icons/react'

export function PublicHero() {
  const [isVideoOpen, setIsVideoOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const t = useTranslations('marketing.hero')
  const locale = useLocale()
  const isVi = locale !== 'en'

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsVideoOpen(false)
      }
    }

    if (isVideoOpen) {
      window.addEventListener('keydown', handleKeyDown)
      document.body.style.overflow = 'hidden'
    }

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = ''
    }
  }, [isVideoOpen])

  const brandLogos = [
    'PAPER DRESS YOGA',
    'BONDI',
    'form & flow',
    'YTP',
    'HUMBLE HAVEN YOGA',
    'onyx',
    'FRIZZANT',
    'THE NEW ME',
    'MAD',
    'east of eden',
    '1|SCULPT',
    'pi',
  ]

  return (
    <section
      style={{
        backgroundColor: '#1E1B4B',
        background: 'radial-gradient(ellipse at 50% 0%, #312E81 0%, #1E1B4B 60%, #0F172A 100%)',
        paddingTop: '136px',
        paddingBottom: '80px',
        color: 'white',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      {/* Background Mesh Glow */}
      <div
        style={{
          position: 'absolute',
          top: '-150px',
          left: '50%',
          transform: 'translateX(-50%)',
          width: '800px',
          height: '450px',
          background: 'radial-gradient(circle, rgba(45, 212, 191, 0.15) 0%, rgba(79, 70, 229, 0.25) 40%, rgba(0,0,0,0) 70%)',
          filter: 'blur(60px)',
          pointerEvents: 'none',
        }}
      />

      <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '0 24px', textAlign: 'center', position: 'relative', zIndex: 10 }}>
        {/* Open Source Trust Eyebrow Pill */}
        <div style={{ marginBottom: '20px' }}>
          <Link
            href="/open-source"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 14px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(45, 212, 191, 0.12)',
              border: '1px solid rgba(45, 212, 191, 0.28)',
              color: '#5EEAD4',
              fontSize: '12.5px',
              fontWeight: 600,
              textDecoration: 'none',
              fontFamily: 'var(--font-inter)',
              transition: 'background-color 150ms ease, border-color 150ms ease',
            }}
          >
            <GitBranch size={14} weight="bold" />
            <span>
              {isVi
                ? 'Mã nguồn mở AGPL-3.0 · Chạy trên STUVIN Cloud hoặc Self-Host'
                : 'Open Source AGPL-3.0 · Run on STUVIN Cloud or Self-Host'}
            </span>
            <ArrowRight size={13} weight="bold" />
          </Link>
        </div>

        {/* Main Headline */}
        <h1
          style={{
            fontFamily: 'var(--font-manrope)',
            fontSize: 'clamp(40px, 5.5vw, 68px)',
            fontWeight: 800,
            color: '#FFFFFF',
            lineHeight: 1.12,
            letterSpacing: '-0.035em',
            maxWidth: '920px',
            margin: '0 auto 20px',
          }}
        >
          {t('headline1')} <br />
          <span style={{ color: '#2DD4BF', background: 'linear-gradient(135deg, #2DD4BF 0%, #5EEAD4 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            {t('headlineSpan')}
          </span>
        </h1>

        {/* Subtitle */}
        <p
          style={{
            fontFamily: 'var(--font-inter)',
            fontSize: '18px',
            color: 'rgba(255, 255, 255, 0.75)',
            lineHeight: 1.6,
            maxWidth: '680px',
            margin: '0 auto 32px',
            fontWeight: 400,
          }}
        >
          {t('subtitle')}
        </p>

        {/* Primary Pill CTA Button */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '16px', marginBottom: '48px' }}>
          <Link
            href="/register"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              backgroundColor: '#2DD4BF',
              color: '#111827',
              fontSize: '15px',
              fontWeight: 700,
              padding: '12px 28px',
              borderRadius: '9999px',
              textDecoration: 'none',
              fontFamily: 'var(--font-inter)',
              boxShadow: '0 8px 24px rgba(45, 212, 191, 0.35)',
              transition: 'transform 150ms, backgroundColor 150ms',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#14B8A6'
              e.currentTarget.style.transform = 'translateY(-2px)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = '#2DD4BF'
              e.currentTarget.style.transform = 'none'
            }}
          >
            <span>{t('ctaPrimary')}</span>
            <ArrowRight size={16} weight="bold" />
          </Link>
        </div>

        {/* Studio Brand Logos Infinite Marquee */}
        <div
          style={{
            overflow: 'hidden',
            width: '100%',
            maxWidth: '1100px',
            margin: '0 auto 64px',
            position: 'relative',
            maskImage: 'linear-gradient(to right, transparent, black 15%, black 85%, transparent)',
            WebkitMaskImage: 'linear-gradient(to right, transparent, black 15%, black 85%, transparent)',
          }}
        >
          <div className="animate-marquee-left" style={{ gap: '48px', alignItems: 'center' }}>
            {[...brandLogos, ...brandLogos, ...brandLogos].map((brand, idx) => (
              <div
                key={`${brand}-${idx}`}
                style={{
                  fontSize: '15px',
                  fontFamily: 'var(--font-manrope)',
                  fontWeight: 800,
                  color: 'rgba(255, 255, 255, 0.65)',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  whiteSpace: 'nowrap',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  userSelect: 'none',
                }}
              >
                <span>{brand}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Cinematic Glowing Hero Video / Studio OS Preview Container */}
        <div
          style={{
            maxWidth: '1040px',
            margin: '0 auto',
            backgroundColor: '#0F172A',
            borderRadius: '24px',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            boxShadow: '0 30px 60px -12px rgba(0, 0, 0, 0.6), 0 0 50px rgba(45, 212, 191, 0.15)',
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          {/* Header Bar */}
          <div
            style={{
              height: '42px',
              backgroundColor: '#1E1B4B',
              borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 18px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#FF5F56' }} />
              <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#FFBD2E' }} />
              <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#27C93F' }} />
            </div>

            <div
              style={{
                fontSize: '12px',
                color: 'rgba(255,255,255,0.6)',
                fontFamily: 'monospace',
                backgroundColor: 'rgba(0,0,0,0.2)',
                padding: '3px 14px',
                borderRadius: '6px',
              }}
            >
              pilot-studio.stuvin.com/dashboard
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '11px', color: '#2DD4BF', fontWeight: 600, fontFamily: 'var(--font-inter)' }}>
                STUVIN Studio OS
              </span>
            </div>
          </div>

          {/* Glowing Hero Showcase Card Interior */}
          <div
            style={{
              padding: '60px 32px',
              background: 'radial-gradient(circle at 50% 30%, rgba(45, 212, 191, 0.18) 0%, rgba(49, 46, 129, 0.4) 50%, #0F172A 100%)',
              textAlign: 'center',
              position: 'relative',
            }}
          >
            <div style={{ maxWidth: '860px', margin: '0 auto' }}>
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(28px, 4vw, 44px)',
                  fontWeight: 800,
                  color: 'white',
                  marginBottom: '18px',
                  letterSpacing: '-0.02em',
                  textShadow: '0 0 30px rgba(45, 212, 191, 0.4)',
                  lineHeight: 1.25,
                }}
              >
                {t('cardTitle1')}
                {t('cardTitle2') ? (
                  <>
                    <br />
                    <span
                      style={{
                        color: '#2DD4BF',
                        borderBottom: '3px solid #2DD4BF',
                        paddingBottom: '2px',
                        display: 'inline-block',
                        marginTop: '4px',
                      }}
                    >
                      {t('cardTitle2')}
                    </span>
                  </>
                ) : null}
              </h2>

              <p
                style={{
                  color: 'rgba(255, 255, 255, 0.82)',
                  fontSize: '16px',
                  lineHeight: 1.65,
                  marginBottom: '32px',
                  fontFamily: 'var(--font-inter)',
                  whiteSpace: 'pre-line',
                  maxWidth: '740px',
                  margin: '0 auto 32px',
                }}
              >
                {t('cardSubtitle')}
              </p>

              {/* Interactive Video Play Button */}
              <button
                type="button"
                onClick={() => setIsVideoOpen(true)}
                aria-label={t('cardBtnPlay')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '12px',
                  backgroundColor: '#2DD4BF',
                  color: '#111827',
                  fontSize: '15px',
                  fontWeight: 700,
                  padding: '14px 28px',
                  borderRadius: '9999px',
                  border: 'none',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-inter)',
                  boxShadow: '0 10px 25px rgba(45, 212, 191, 0.4)',
                  transition: 'transform 150ms, backgroundColor 150ms',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.03)')}
                onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
              >
                <div
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    backgroundColor: '#111827',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Play size={14} weight="fill" color="#2DD4BF" />
                </div>
                <span>{t('cardBtnPlay')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Video Modal Dialog */}
      {isVideoOpen &&
        mounted &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="STUVIN Studio OS Demo Video"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 99999,
              backgroundColor: 'rgba(5, 8, 22, 0.88)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px',
            }}
            onClick={() => setIsVideoOpen(false)}
          >
            <div
              style={{
                position: 'relative',
                width: '100%',
                maxWidth: '960px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-end',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Close Button */}
              <button
                type="button"
                onClick={() => setIsVideoOpen(false)}
                aria-label="Close video modal"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '38px',
                  height: '38px',
                  borderRadius: '50%',
                  background: 'rgba(255, 255, 255, 0.15)',
                  border: '1px solid rgba(255, 255, 255, 0.25)',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  marginBottom: '10px',
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                  transition: 'background-color 150ms, transform 150ms',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.28)'
                  e.currentTarget.style.transform = 'scale(1.08)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.15)'
                  e.currentTarget.style.transform = 'scale(1)'
                }}
              >
                <X size={20} weight="bold" />
              </button>

              {/* Video Frame */}
              <div
                style={{
                  width: '100%',
                  aspectRatio: '16 / 9',
                  borderRadius: '16px',
                  overflow: 'hidden',
                  backgroundColor: '#000000',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.9), 0 0 40px rgba(45, 212, 191, 0.15)',
                }}
              >
                <iframe
                  src="https://www.youtube.com/embed/sQOaR6t84rs?autoplay=1&rel=0"
                  title="STUVIN Studio OS Demo"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  style={{
                    width: '100%',
                    height: '100%',
                    border: 'none',
                    display: 'block',
                  }}
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  )
}
