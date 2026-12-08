'use client'

import React, { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  Play,
  ArrowRight,
  X,
  MapPin,
  CheckCircle,
  BookOpen,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import type {
  CmsCustomerStoriesViewModel,
  CmsStudioStory,
  CmsVideoStory,
} from '@/lib/customer-stories-cms'

// Organic mosaic slot geometry — images are populated dynamically from live CMS records
const HERO_MOSAIC_SLOTS: Array<{
  top?: string
  bottom?: string
  left?: string
  right?: string
  width: string
  height: string
}> = [
  // Top row arch
  { top: '130px', left: '3%', width: '110px', height: '82px' },
  { top: '96px', left: '15%', width: '100px', height: '76px' },
  { top: '148px', left: '27%', width: '104px', height: '78px' },
  { top: '102px', left: 'calc(50% - 55px)', width: '110px', height: '80px' },
  { top: '142px', right: '27%', width: '104px', height: '78px' },
  { top: '98px', right: '15%', width: '100px', height: '76px' },
  { top: '134px', right: '3%', width: '110px', height: '82px' },
  // Left wing
  { top: '255px', left: '6%', width: '135px', height: '98px' },
  { top: '415px', left: '3%', width: '112px', height: '84px' },
  { top: '560px', left: '7%', width: '122px', height: '90px' },
  { top: '650px', left: '16%', width: '102px', height: '78px' },
  // Right wing
  { top: '250px', right: '7%', width: '135px', height: '98px' },
  { top: '410px', right: '3%', width: '112px', height: '84px' },
  { top: '555px', right: '7%', width: '122px', height: '90px' },
  { top: '645px', right: '16%', width: '102px', height: '78px' },
  // Bottom row balance
  { bottom: '72px', left: '31%', width: '108px', height: '78px' },
  { bottom: '66px', left: 'calc(50% - 52px)', width: '104px', height: '74px' },
  { bottom: '72px', right: '31%', width: '108px', height: '78px' },
]

interface CustomerStoriesClientProps {
  locale: 'vi' | 'en'
  stories: CmsCustomerStoriesViewModel
}

export function CustomerStoriesClient({ locale, stories }: CustomerStoriesClientProps) {
  const isVi = locale === 'vi'
  const [activeVideoModal, setActiveVideoModal] = useState<CmsVideoStory | null>(null)
  const [activeStoryModal, setActiveStoryModal] = useState<CmsStudioStory | null>(null)

  useEffect(() => {
    if (!activeVideoModal && !activeStoryModal) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActiveVideoModal(null)
        setActiveStoryModal(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeVideoModal, activeStoryModal])

  const mosaicItems =
    stories.mosaicPhotos.length > 0
      ? HERO_MOSAIC_SLOTS.map((slot, idx) => ({
          ...slot,
          src: stories.mosaicPhotos[idx % stories.mosaicPhotos.length]!,
        }))
      : []

  const hasStories = stories.videoStories.length > 0 || stories.studioStories.length > 0

  return (
    <div style={{ backgroundColor: '#0F172A', minHeight: '100vh', position: 'relative' }}>
      <PublicNavbar />

      {/* ======================================================================= */}
      {/* 1. HERO: MOSAIC PHOTO CLOUD HERO (STUVIN BRAND SIGNATURE SLATE-900)     */}
      {/* ======================================================================= */}
      <section
        style={{
          position: 'relative',
          zIndex: 5,
          minHeight: '760px',
          backgroundColor: '#0F172A',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '160px 24px 110px',
          overflow: 'hidden',
          color: '#FFFFFF',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage:
              'radial-gradient(circle at 50% 45%, rgba(45, 212, 191, 0.18) 0%, rgba(13, 148, 136, 0.06) 45%, transparent 70%)',
            pointerEvents: 'none',
          }}
        />

        {/* Floating Mosaic Photo Cloud populated from live CMS featured images */}
        {mosaicItems.length > 0 && (
          <div className="hero-mosaic-container" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            {mosaicItems.map((p, idx) => (
              <div
                key={`${p.src}-${idx}`}
                className="mosaic-photo-card"
                style={{
                  position: 'absolute',
                  top: p.top,
                  left: p.left,
                  right: p.right,
                  bottom: p.bottom,
                  width: p.width,
                  height: p.height,
                  transform: 'none',
                  opacity: 0.68,
                  borderRadius: '14px',
                  overflow: 'hidden',
                  border: '1.5px solid rgba(255, 255, 255, 0.16)',
                  boxShadow: '0 14px 32px rgba(0, 0, 0, 0.55)',
                  pointerEvents: 'auto',
                  transition: 'opacity 250ms ease, transform 300ms ease, box-shadow 300ms ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.opacity = '1'
                  e.currentTarget.style.transform = 'scale(1.08)'
                  e.currentTarget.style.boxShadow = '0 20px 40px rgba(0, 0, 0, 0.7)'
                  e.currentTarget.style.zIndex = '5'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.opacity = '0.68'
                  e.currentTarget.style.transform = 'none'
                  e.currentTarget.style.boxShadow = '0 14px 32px rgba(0, 0, 0, 0.55)'
                  e.currentTarget.style.zIndex = '1'
                }}
              >
                <Image
                  src={p.src}
                  alt="STUVIN Studio Community"
                  fill
                  sizes="140px"
                  style={{ objectFit: 'cover' }}
                />
              </div>
            ))}
          </div>
        )}

        {/* Center Content */}
        <div
          style={{
            position: 'relative',
            zIndex: 3,
            maxWidth: '720px',
            margin: '0 auto',
            textAlign: 'center',
          }}
        >
          <h1
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: 'clamp(36px, 5vw, 56px)',
              fontWeight: 900,
              lineHeight: 1.15,
              letterSpacing: '-0.03em',
              marginBottom: '20px',
            }}
          >
            {isVi ? 'Cộng đồng các Studio' : 'Community of Studios'}
            <br />
            <span
              style={{
                background: 'linear-gradient(135deg, #5EEAD4 0%, #2DD4BF 50%, #99F6E4 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
              }}
            >
              {isVi ? 'tăng trưởng bền vững' : 'scaling sustainably'}
            </span>
          </h1>

          <p
            style={{
              fontFamily: 'var(--font-inter)',
              fontSize: '17px',
              color: '#94A3B8',
              lineHeight: 1.6,
              maxWidth: '560px',
              margin: '0 auto 32px',
            }}
          >
            {isVi
              ? 'Khám phá cách các nhà sáng lập Pilates, Yoga, Barre và Dance chuyển đổi vận hành, lấp đầy từng giờ học và tối ưu hoa hồng cùng STUVIN.'
              : 'Discover how founders across Pilates, Yoga, Barre, and Dance streamline operations, fill every class, and optimize instructor commissions with STUVIN.'}
          </p>

          <Link
            href="/register"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              backgroundColor: '#2DD4BF',
              color: '#0F172A',
              fontSize: '15px',
              fontWeight: 700,
              fontFamily: 'var(--font-inter)',
              padding: '14px 28px',
              borderRadius: '9999px',
              textDecoration: 'none',
              boxShadow: '0 8px 26px rgba(45, 212, 191, 0.35)',
              transition: 'all 200ms ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#5EEAD4'
              e.currentTarget.style.transform = 'translateY(-2px)'
              e.currentTarget.style.boxShadow = '0 12px 30px rgba(45, 212, 191, 0.5)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = '#2DD4BF'
              e.currentTarget.style.transform = 'none'
              e.currentTarget.style.boxShadow = '0 8px 26px rgba(45, 212, 191, 0.35)'
            }}
          >
            <span>{isVi ? 'Bắt đầu dùng thử miễn phí' : 'Get Started Free'}</span>
            <ArrowRight size={16} weight="bold" />
          </Link>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* CURTAIN UPPER CONTAINER (WHITE SHEET WITH 44PX TOP & BOTTOM ROUNDED)      */}
      {/* ========================================================================= */}
      <div
        id="curtain-upper"
        style={{
          position: 'relative',
          zIndex: 10,
          backgroundColor: '#FFFFFF',
          borderTopLeftRadius: '44px',
          borderTopRightRadius: '44px',
          borderBottomLeftRadius: '44px',
          borderBottomRightRadius: '44px',
          marginTop: '-44px',
          boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.25), 0 32px 64px -16px rgba(0, 0, 0, 0.45)',
          overflow: 'hidden',
        }}
      >
        {!hasStories ? (
          <section style={{ maxWidth: '880px', margin: '0 auto', padding: '100px 24px 120px', textAlign: 'center' }}>
            <div style={{ borderRadius: '24px', border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', padding: '56px 32px' }}>
              <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '26px', fontWeight: 800, color: '#0F172A', margin: '0 0 12px 0' }}>
                {isVi ? 'Chưa có câu chuyện khách hàng nào được xuất bản' : 'No customer stories published yet'}
              </h2>
              <p style={{ fontFamily: 'var(--font-inter)', fontSize: '15.5px', color: '#475569', lineHeight: 1.65, maxWidth: '520px', margin: '0 auto 28px' }}>
                {isVi
                  ? 'Các câu chuyện khách hàng sẽ tự động hiển thị tại đây ngay sau khi được biên tập và xuất bản trong STUVIN CMS (chuyên mục customer-stories).'
                  : 'Customer stories appear here automatically as soon as they are published in STUVIN CMS under the customer-stories category.'}
              </p>
              <Link
                href="/contact"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  backgroundColor: '#0D9488',
                  color: '#FFFFFF',
                  padding: '12px 24px',
                  borderRadius: '9999px',
                  fontSize: '14px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                <span>{isVi ? 'Liên hệ STUVIN' : 'Contact STUVIN'}</span>
                <ArrowRight size={15} weight="bold" />
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* =================================================================== */}
            {/* 2. SECTION: LATEST TESTIMONIAL VIDEOS (LIVE FROM CMS)               */}
            {/* =================================================================== */}
            {stories.videoStories.length > 0 && (
              <section
                style={{
                  maxWidth: '1280px',
                  margin: '0 auto',
                  padding: '88px 24px 60px',
                }}
              >
                <div style={{ textAlign: 'center', marginBottom: '44px' }}>
                  <h2
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: 'clamp(28px, 3.8vw, 42px)',
                      fontWeight: 800,
                      color: '#0F172A',
                      letterSpacing: '-0.025em',
                      marginBottom: '12px',
                    }}
                  >
                    {isVi ? 'Video chia sẻ thực tế từ các studio' : 'Latest testimonial videos'}
                  </h2>
                  <p
                    style={{
                      fontFamily: 'var(--font-inter)',
                      fontSize: '16px',
                      color: '#64748B',
                      maxWidth: '620px',
                      margin: '0 auto',
                      lineHeight: 1.6,
                    }}
                  >
                    {isVi
                      ? 'Chia sẻ thực tế từ các nhà sáng lập và huấn luyện viên về hành trình số hóa studio cùng STUVIN.'
                      : 'Real stories from founders and head coaches on transforming studio operations with STUVIN.'}
                  </p>
                </div>

                <div
                  className="video-cards-grid"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: '20px',
                  }}
                >
                  {stories.videoStories.map((v) => (
                    <div
                      key={v.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setActiveVideoModal(v)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setActiveVideoModal(v)
                        }
                      }}
                      style={{
                        position: 'relative',
                        height: '420px',
                        borderRadius: '22px',
                        overflow: 'hidden',
                        cursor: 'pointer',
                        boxShadow: '0 10px 30px -8px rgba(15, 23, 42, 0.16)',
                        transition: 'transform 250ms ease, box-shadow 250ms ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'translateY(-6px)'
                        e.currentTarget.style.boxShadow = '0 20px 40px -10px rgba(15, 23, 42, 0.28)'
                        const img = e.currentTarget.querySelector('img')
                        if (img) img.style.transform = 'scale(1.06)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'none'
                        e.currentTarget.style.boxShadow = '0 10px 30px -8px rgba(15, 23, 42, 0.16)'
                        const img = e.currentTarget.querySelector('img')
                        if (img) img.style.transform = 'scale(1)'
                      }}
                    >
                      <Image
                        src={v.image}
                        alt={`${v.studioName} — ${v.founderName}`}
                        fill
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                        style={{
                          objectFit: 'cover',
                          transition: 'transform 400ms cubic-bezier(0.16, 1, 0.3, 1)',
                        }}
                      />

                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          background:
                            'linear-gradient(180deg, rgba(15, 23, 42, 0.05) 0%, rgba(15, 23, 42, 0.4) 45%, rgba(15, 23, 42, 0.95) 100%)',
                          zIndex: 1,
                        }}
                      />

                      <div
                        style={{
                          position: 'absolute',
                          bottom: 0,
                          left: 0,
                          right: 0,
                          padding: '24px',
                          zIndex: 2,
                          color: '#FFFFFF',
                        }}
                      >
                        <p
                          style={{
                            fontFamily: 'var(--font-inter)',
                            fontSize: '14px',
                            lineHeight: 1.5,
                            color: 'rgba(255, 255, 255, 0.94)',
                            marginBottom: '16px',
                            fontWeight: 500,
                            display: '-webkit-box',
                            WebkitLineClamp: 4,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          “{v.quote}”
                        </p>

                        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '12px' }}>
                          <div>
                            <div
                              style={{
                                fontFamily: 'var(--font-manrope)',
                                fontWeight: 700,
                                fontSize: '14.5px',
                                color: '#FFFFFF',
                              }}
                            >
                              {v.founderName}
                            </div>
                            <div
                              style={{
                                fontFamily: 'var(--font-inter)',
                                fontSize: '12px',
                                color: 'rgba(255, 255, 255, 0.72)',
                                marginTop: '2px',
                              }}
                            >
                              {v.role} • {v.studioName}
                            </div>
                          </div>

                          <div
                            style={{
                              width: '38px',
                              height: '38px',
                              borderRadius: '9999px',
                              backgroundColor: '#FFFFFF',
                              color: '#0F172A',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
                            }}
                          >
                            <Play size={16} weight="fill" style={{ marginLeft: '2px' }} />
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* =================================================================== */}
            {/* 3. SECTION: BEHIND THE SCENES OF SUCCESSFUL STUDIOS (LIVE FROM CMS) */}
            {/* =================================================================== */}
            {stories.studioStories.length > 0 && (
              <section
                style={{
                  maxWidth: '1280px',
                  margin: '0 auto',
                  padding: stories.videoStories.length > 0 ? '60px 24px 110px' : '88px 24px 110px',
                }}
              >
                <div style={{ textAlign: 'center', marginBottom: '36px' }}>
                  <h2
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: 'clamp(28px, 3.8vw, 42px)',
                      fontWeight: 800,
                      color: '#0F172A',
                      letterSpacing: '-0.025em',
                      marginBottom: '12px',
                    }}
                  >
                    {isVi ? (
                      <>Hành trình phía sau các studio thành công</>
                    ) : (
                      <>
                        Behind the scenes of
                        <br />
                        successful studios
                      </>
                    )}
                  </h2>
                  <p
                    style={{
                      fontFamily: 'var(--font-inter)',
                      fontSize: '16px',
                      color: '#64748B',
                      maxWidth: '620px',
                      margin: '0 auto',
                      lineHeight: 1.6,
                    }}
                  >
                    {isVi
                      ? 'Xem góc nhìn chi tiết từ các studio hàng đầu về cách STUVIN tự động hóa xếp lịch, lấp đầy chỗ trống và giữ chân học viên.'
                      : 'See how leading studio founders use STUVIN to automate scheduling, eliminate empty spots, and maximize member retention.'}
                  </p>
                </div>

                <div
                  className="studio-cards-grid"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '24px',
                  }}
                >
                  {stories.studioStories.map((s) => (
                    <div
                      key={s.id}
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: '20px',
                        border: '1px solid #E2E8F0',
                        padding: '30px 28px',
                        boxSizing: 'border-box',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        boxShadow: '0 4px 18px rgba(0, 0, 0, 0.03)',
                        transition: 'transform 200ms ease, box-shadow 200ms ease, border-color 200ms ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'translateY(-4px)'
                        e.currentTarget.style.boxShadow = '0 16px 32px -8px rgba(15, 23, 42, 0.1)'
                        e.currentTarget.style.borderColor = '#CBD5E1'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'none'
                        e.currentTarget.style.boxShadow = '0 4px 18px rgba(0, 0, 0, 0.03)'
                        e.currentTarget.style.borderColor = '#E2E8F0'
                      }}
                    >
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                            marginBottom: '20px',
                            minHeight: '36px',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: 'var(--font-manrope)',
                              fontWeight: 900,
                              fontSize: '17px',
                              letterSpacing: '0.04em',
                              color: '#0F172A',
                              textTransform: 'uppercase',
                            }}
                          >
                            {s.logoText}
                          </span>

                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              letterSpacing: '0.05em',
                              color: '#0D9488',
                              backgroundColor: '#F0FDFA',
                              padding: '4px 9px',
                              borderRadius: '6px',
                              fontFamily: 'var(--font-inter)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {s.categoryLabel}
                          </span>
                        </div>

                        <p
                          style={{
                            fontFamily: 'var(--font-inter)',
                            fontSize: '14.5px',
                            lineHeight: 1.6,
                            color: '#334155',
                            marginBottom: '20px',
                            minHeight: '70px',
                          }}
                        >
                          “{s.quote}”
                        </p>
                      </div>

                      <div
                        style={{
                          borderTop: '1px solid #F1F5F9',
                          paddingTop: '16px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                        }}
                      >
                        <div>
                          <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                            {s.founderName}
                          </div>
                          {s.location && (
                            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11.5px', color: '#64748B' }}>
                              {s.location}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setActiveStoryModal(s)}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '13px',
                            fontWeight: 700,
                            color: '#0D9488',
                            fontFamily: 'var(--font-inter)',
                            transition: 'gap 150ms ease, color 150ms ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.gap = '8px'
                            e.currentTarget.style.color = '#0F766E'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.gap = '4px'
                            e.currentTarget.style.color = '#0D9488'
                          }}
                        >
                          <span>{isVi ? 'Xem câu chuyện' : 'Read story'}</span>
                          <ArrowRight size={13} weight="bold" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 4. PRE-FOOTER CTA (Normal document flow — zero overlap)                   */}
      {/* ========================================================================= */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicPreFooterCTA
          variant="centered-dark"
          bgImage={null}
          title={
            isVi
              ? 'Nền tảng tối ưu cho các studio thể thao & nghệ thuật vận hành thông minh'
              : 'The unified operating platform for boutique fitness & movement studios'
          }
          subtitle={
            isVi
              ? 'Tự mình trải nghiệm sự khác biệt và tối ưu hóa vận hành studio ngay hôm nay.'
              : 'Experience the difference firsthand and streamline your studio operations today.'
          }
          ctaText={isVi ? 'Bắt đầu dùng thử miễn phí' : 'Get Started Free'}
          ctaHref="/register"
          isHomepage={false}
          minHeight="420px"
          paddingTop="80px"
          paddingBottom="80px"
        />
      </div>

      {/* ========================================================================= */}
      {/* 5. ATTACHED PUBLIC FOOTER                                                 */}
      {/* ========================================================================= */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>

      {/* ========================================================================= */}
      {/* VIDEO PREVIEW MODAL                                                       */}
      {/* ========================================================================= */}
      {activeVideoModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 999,
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
          }}
          onClick={() => setActiveVideoModal(null)}
        >
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '24px',
              maxWidth: '720px',
              width: '100%',
              maxHeight: '92vh',
              overflowY: 'auto',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.5)',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActiveVideoModal(null)}
              aria-label={isVi ? 'Đóng' : 'Close'}
              style={{
                position: 'absolute',
                top: '14px',
                right: '14px',
                zIndex: 25,
                width: '36px',
                height: '36px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(15, 23, 42, 0.75)',
                color: '#FFFFFF',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={18} weight="bold" />
            </button>

            {activeVideoModal.youtubeId ? (
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  paddingTop: '56.25%',
                  backgroundColor: '#000000',
                }}
              >
                <iframe
                  src={`https://www.youtube.com/embed/${activeVideoModal.youtubeId}?autoplay=1&rel=0&modestbranding=1`}
                  title={`${activeVideoModal.studioName} Video Testimonial`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: '100%',
                    border: 'none',
                  }}
                />
              </div>
            ) : (
              <div style={{ position: 'relative', width: '100%', height: '300px' }}>
                <Image
                  src={activeVideoModal.image}
                  alt={activeVideoModal.studioName}
                  fill
                  sizes="720px"
                  style={{ objectFit: 'cover' }}
                />
              </div>
            )}

            <div style={{ padding: '24px 30px 28px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', marginBottom: '14px' }}>
                <div>
                  <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0D9488', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
                    {activeVideoModal.category}
                  </div>
                  <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                    {activeVideoModal.studioName}
                  </h3>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>
                    {activeVideoModal.founderName}
                  </div>
                  <div style={{ fontSize: '12.5px', color: '#64748B' }}>
                    {activeVideoModal.role}
                  </div>
                </div>
              </div>

              <blockquote
                style={{
                  borderLeft: '3px solid #2DD4BF',
                  paddingLeft: '14px',
                  margin: '0 0 16px 0',
                  fontFamily: 'var(--font-inter)',
                  fontSize: '15px',
                  fontStyle: 'italic',
                  color: '#1E293B',
                  lineHeight: 1.6,
                }}
              >
                “{activeVideoModal.quote}”
              </blockquote>

              <p style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: '#475569', lineHeight: 1.6, marginBottom: '20px' }}>
                {activeVideoModal.fullStory}
              </p>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                  backgroundColor: '#F0FDFA',
                  border: '1px solid #CCFBF1',
                  borderRadius: '14px',
                  padding: '14px 20px',
                }}
              >
                {activeVideoModal.metric ? (
                  <div>
                    <div style={{ fontSize: '22px', fontWeight: 900, color: '#0D9488', fontFamily: 'var(--font-manrope)' }}>
                      {activeVideoModal.metric}
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748B', fontFamily: 'var(--font-inter)' }}>
                      {activeVideoModal.metricLabel}
                    </div>
                  </div>
                ) : (
                  <div />
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <Link
                    href={`/blog/${activeVideoModal.slug}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      color: '#0D9488',
                      fontSize: '13px',
                      fontWeight: 700,
                      textDecoration: 'none',
                    }}
                  >
                    <BookOpen size={15} weight="bold" />
                    <span>{isVi ? 'Đọc bài viết' : 'Full article'}</span>
                  </Link>
                  <Link
                    href="/register"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      backgroundColor: '#0F172A',
                      color: '#FFFFFF',
                      fontSize: '13.5px',
                      fontWeight: 700,
                      padding: '10px 20px',
                      borderRadius: '9999px',
                      textDecoration: 'none',
                      fontFamily: 'var(--font-inter)',
                    }}
                  >
                    <span>{isVi ? 'Dùng thử STUVIN' : 'Try STUVIN Free'}</span>
                    <ArrowRight size={14} weight="bold" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* STORY DETAIL MODAL                                                        */}
      {/* ========================================================================= */}
      {activeStoryModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 999,
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
          }}
          onClick={() => setActiveStoryModal(null)}
        >
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '24px',
              maxWidth: '600px',
              width: '100%',
              padding: '36px',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.5)',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActiveStoryModal(null)}
              aria-label={isVi ? 'Đóng' : 'Close'}
              style={{
                position: 'absolute',
                top: '20px',
                right: '20px',
                width: '32px',
                height: '32px',
                borderRadius: '9999px',
                backgroundColor: '#F1F5F9',
                color: '#475569',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={16} weight="bold" />
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#0D9488', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {activeStoryModal.categoryLabel}
              </span>
              {activeStoryModal.location && (
                <>
                  <span style={{ color: '#CBD5E1' }}>•</span>
                  <span style={{ fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <MapPin size={12} /> {activeStoryModal.location}
                  </span>
                </>
              )}
            </div>

            <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '24px', fontWeight: 800, color: '#0F172A', marginBottom: '16px' }}>
              {activeStoryModal.name}
            </h3>

            <blockquote
              style={{
                borderLeft: '3px solid #0D9488',
                paddingLeft: '16px',
                margin: '0 0 20px 0',
                fontFamily: 'var(--font-inter)',
                fontSize: '15px',
                fontStyle: 'italic',
                color: '#1E293B',
                lineHeight: 1.6,
              }}
            >
              “{activeStoryModal.quote}”
            </blockquote>

            {activeStoryModal.highlights.length > 0 && (
              <div style={{ marginBottom: '24px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', marginBottom: '10px' }}>
                  {isVi ? 'Giải pháp cốt lõi đã triển khai:' : 'Key solutions implemented:'}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {activeStoryModal.highlights.map((h, idx) => (
                    <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', color: '#475569' }}>
                      <CheckCircle size={16} color="#0D9488" weight="fill" />
                      <span>{h}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
                backgroundColor: '#F8FAFC',
                border: '1px solid #E2E8F0',
                borderRadius: '14px',
                padding: '16px 20px',
              }}
            >
              {activeStoryModal.metricValue ? (
                <div>
                  <div style={{ fontSize: '24px', fontWeight: 800, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                    {activeStoryModal.metricValue}
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B', fontFamily: 'var(--font-inter)' }}>
                    {activeStoryModal.metricLabel}
                  </div>
                </div>
              ) : (
                <div />
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <Link
                  href={`/blog/${activeStoryModal.slug}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    color: '#0D9488',
                    fontSize: '13px',
                    fontWeight: 700,
                    textDecoration: 'none',
                  }}
                >
                  <BookOpen size={15} weight="bold" />
                  <span>{isVi ? 'Xem bài viết' : 'Full article'}</span>
                </Link>
                <Link
                  href="/register"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    backgroundColor: '#2DD4BF',
                    color: '#090D16',
                    fontSize: '13.5px',
                    fontWeight: 700,
                    padding: '10px 20px',
                    borderRadius: '9999px',
                    textDecoration: 'none',
                    fontFamily: 'var(--font-inter)',
                  }}
                >
                  <span>{isVi ? 'Bắt đầu miễn phí' : 'Get Started Free'}</span>
                  <ArrowRight size={14} weight="bold" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media (max-width: 1024px) {
              .video-cards-grid {
                grid-template-columns: repeat(2, 1fr) !important;
              }
              .studio-cards-grid {
                grid-template-columns: repeat(2, 1fr) !important;
              }
            }
            @media (max-width: 640px) {
              .video-cards-grid {
                grid-template-columns: 1fr !important;
              }
              .studio-cards-grid {
                grid-template-columns: 1fr !important;
              }
              .hero-mosaic-container .mosaic-photo-card {
                opacity: 0.35 !important;
                filter: blur(1px) !important;
              }
            }
          `,
        }}
      />
    </div>
  )
}
