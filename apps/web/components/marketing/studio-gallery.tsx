'use client'

import React, { useState, useRef, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import {
  PersonArmsSpread,
  PersonSimpleTaiChi,
  MusicNotes,
  Bicycle,
  Barbell,
  BoxingGlove,
  Fire,
  Snowflake,
  Lightning,
  Heartbeat,
  Spiral,
} from '@phosphor-icons/react'

const studioCards = [
  {
    title: 'Yoga',
    image: '/images/1-yoga.jpg',
    Icon: PersonArmsSpread,
  },
  {
    title: 'Pilates',
    image: '/images/2-pilates.jpg',
    Icon: PersonSimpleTaiChi,
  },
  {
    title: 'Dance',
    image: '/images/3-dance.jpg',
    Icon: MusicNotes,
  },
  {
    title: 'Spinning',
    image: '/images/4-spinning.jpg',
    Icon: Bicycle,
  },
  {
    title: 'Barre',
    image: '/images/5-barre.jpg',
    Icon: Barbell,
  },
  {
    title: 'Boxing',
    image: '/images/6-boxing.jpg',
    Icon: BoxingGlove,
  },
  {
    title: 'HIIT',
    image: '/images/7-HIIt.jpg',
    Icon: Fire,
  },
  {
    title: 'Cryotherapy',
    image: '/images/8-Cryotherapy.jpg',
    Icon: Snowflake,
  },
  {
    title: 'EMS',
    image: '/images/9-EMS.jpg',
    Icon: Lightning,
  },
  {
    title: 'Fitness',
    image: '/images/10-fitness.jpg',
    Icon: Heartbeat,
  },
  {
    title: 'Gyrotonic',
    image: '/images/11-Gyrotonic.jpg',
    Icon: Spiral,
  },
]

// Staggered order for Row 2 to ensure visual variety across rows
const row2Cards = [
  studioCards[5],  // Boxing
  studioCards[6],  // HIIT
  studioCards[7],  // Cryotherapy
  studioCards[8],  // EMS
  studioCards[9],  // Fitness
  studioCards[10], // Gyrotonic
  studioCards[0],  // Yoga
  studioCards[1],  // Pilates
  studioCards[2],  // Dance
  studioCards[3],  // Spinning
] as typeof studioCards

interface MarqueeRowProps {
  items: typeof studioCards
  direction: 'left' | 'right'
  initialOffset?: number
}

function MarqueeRow({ items, direction, initialOffset = 0 }: MarqueeRowProps) {
  const [isDragging, setIsDragging] = useState(false)
  const isDraggingRef = useRef(false)
  const isHoveredRef = useRef(false)
  const offsetRef = useRef(initialOffset)
  const lastXRef = useRef(0)
  const trackRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const directionSign = direction === 'left' ? -1 : 1

  // Mouse & Touch Dragging
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isDraggingRef.current || !trackRef.current) return
      const delta = e.clientX - lastXRef.current
      lastXRef.current = e.clientX
      offsetRef.current += delta

      const singleSetWidth = trackRef.current.scrollWidth / 3
      if (singleSetWidth > 0) {
        while (offsetRef.current <= -singleSetWidth) {
          offsetRef.current += singleSetWidth
        }
        while (offsetRef.current > 0) {
          offsetRef.current -= singleSetWidth
        }
      }
      trackRef.current.style.transform = `translate3d(${offsetRef.current}px, 0, 0)`
    }

    const handlePointerUp = () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false
        setIsDragging(false)
      }
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerUp)

    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerUp)
    }
  }, [])

  // Continuous Auto-sliding (Slows down smoothly on hover without stopping)
  // Uses delta-time (dt) so both rows move at the exact same physical speed (px/sec) on all screen refresh rates
  useEffect(() => {
    let animId: number
    let lastTime = performance.now()

    const animate = (currentTime: number) => {
      const dt = Math.min((currentTime - lastTime) / 1000, 0.1) // clamp to 100ms max to prevent jump on tab switch
      lastTime = currentTime

      if (!isDraggingRef.current && trackRef.current) {
        // Calibrated gentle speed in pixels per second: 22px/s normal, 10px/s when hovered
        const speedPixelsPerSecond = isHoveredRef.current ? 10 : 22
        offsetRef.current += directionSign * speedPixelsPerSecond * dt

        const singleSetWidth = trackRef.current.scrollWidth / 3
        if (singleSetWidth > 0) {
          while (offsetRef.current <= -singleSetWidth) {
            offsetRef.current += singleSetWidth
          }
          while (offsetRef.current > 0) {
            offsetRef.current -= singleSetWidth
          }
        }
        trackRef.current.style.transform = `translate3d(${offsetRef.current}px, 0, 0)`
      }
      animId = requestAnimationFrame(animate)
    }

    animId = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(animId)
  }, [directionSign])

  const handlePointerDown = (e: React.PointerEvent) => {
    isDraggingRef.current = true
    setIsDragging(true)
    lastXRef.current = e.clientX
  }

  return (
    <div
      ref={containerRef}
      style={{
        overflow: 'hidden',
        width: '100%',
        position: 'relative',
        cursor: isDragging ? 'grabbing' : 'grab',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        touchAction: 'pan-y',
        maskImage: 'linear-gradient(to right, transparent, black 5%, black 95%, transparent)',
        WebkitMaskImage: 'linear-gradient(to right, transparent, black 5%, black 95%, transparent)',
      }}
      onPointerDown={handlePointerDown}
      onMouseEnter={() => {
        isHoveredRef.current = true
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false
      }}
    >
      <div
        ref={trackRef}
        style={{
          display: 'flex',
          gap: '20px',
          width: 'max-content',
          willChange: 'transform',
          padding: '6px 0',
        }}
      >
        {[...items, ...items, ...items].map((card, idx) => (
          <div
            key={`${card.title}-${direction}-${idx}`}
            style={{
              width: '270px',
              height: '270px',
              aspectRatio: '1 / 1',
              borderRadius: '20px',
              overflow: 'hidden',
              position: 'relative',
              boxShadow: '0 6px 20px -3px rgba(0, 0, 0, 0.07)',
              border: '1px solid #E2E8F0',
              flexShrink: 0,
              userSelect: 'none',
            }}
          >
            <img
              src={card.image}
              alt={card.title}
              draggable={false}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                pointerEvents: 'none',
                userSelect: 'none',
                WebkitUserSelect: 'none',
              }}
            />
            {/* Top-left Badge with Icon + Title */}
            <div
              style={{
                position: 'absolute',
                top: '13px',
                left: '13px',
                backgroundColor: 'rgba(255, 255, 255, 0.94)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                padding: '5px 13px',
                borderRadius: '9999px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.85)',
                pointerEvents: 'none',
              }}
            >
              <card.Icon size={15} weight="bold" color="#1E293B" />
              <span
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#111827',
                  lineHeight: 1,
                }}
              >
                {card.title}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function PublicStudioGallery() {
  const t = useTranslations('marketing.gallery')

  return (
    <section style={{ backgroundColor: '#FFFFFF', padding: '90px 0 80px', borderBottom: 'none', overflow: 'hidden' }}>
      {/* Editorial Text Container */}
      <div style={{ maxWidth: '860px', margin: '0 auto 60px', padding: '0 24px', textAlign: 'center' }}>
        <h2
          style={{
            fontFamily: 'var(--font-manrope)',
            fontSize: 'clamp(32px, 4.2vw, 50px)',
            fontWeight: 800,
            color: '#111827',
            lineHeight: 1.15,
            letterSpacing: '-0.03em',
            marginBottom: '20px',
          }}
        >
          {t('title')}
        </h2>

        <p
          style={{
            fontFamily: 'var(--font-inter)',
            fontSize: '17px',
            color: '#334155',
            lineHeight: 1.65,
            maxWidth: '780px',
            margin: '0 auto 16px',
            fontWeight: 450,
          }}
        >
          {t('p1')}
        </p>

        <p
          style={{
            fontFamily: 'var(--font-inter)',
            fontSize: '17px',
            fontWeight: 450,
            color: '#334155',
            lineHeight: 1.65,
            maxWidth: '780px',
            margin: '0 auto 16px',
          }}
        >
          {t('tagline')}
        </p>

        <p
          style={{
            fontFamily: 'var(--font-inter)',
            fontSize: '17px',
            color: '#334155',
            lineHeight: 1.65,
            maxWidth: '780px',
            margin: '0 auto',
            fontWeight: 450,
          }}
        >
          {t('p2')}
        </p>
      </div>

      {/* 2 Opposite Moving Draggable Marquee Rows */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {/* Row 1: Right to Left (←) */}
        <MarqueeRow items={studioCards} direction="left" initialOffset={0} />

        {/* Row 2: Left to Right (→) */}
        <MarqueeRow items={row2Cards} direction="right" initialOffset={-1400} />
      </div>
    </section>
  )
}
