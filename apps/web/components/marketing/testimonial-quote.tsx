'use client'

import { Quotes } from '@phosphor-icons/react'
import { useTranslations } from 'next-intl'

export function PublicTestimonialQuote() {
  const t = useTranslations('marketing.testimonial')

  return (
    <section style={{ backgroundColor: '#FFFFFF', padding: '90px 24px', textAlign: 'center', borderTop: '1px solid #E2E8F0', borderBottom: '1px solid #E2E8F0' }}>
      <div style={{ maxWidth: '860px', margin: '0 auto' }}>
        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            backgroundColor: '#EEF2FF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 24px',
          }}
        >
          <Quotes size={24} weight="fill" color="#4F46E5" />
        </div>

        <blockquote
          style={{
            fontFamily: 'var(--font-manrope)',
            fontSize: 'clamp(22px, 3.2vw, 34px)',
            fontWeight: 700,
            color: '#111827',
            lineHeight: 1.35,
            letterSpacing: '-0.02em',
            marginBottom: '28px',
          }}
        >
          {t('quote')}
        </blockquote>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
          <img
            src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80"
            alt="Studio Owner Avatar"
            style={{ width: '44px', height: '44px', borderRadius: '50%', objectFit: 'cover' }}
          />
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '15px', fontWeight: 700, color: '#111827' }}>
              {t('author')}
            </div>
            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: '#64748B' }}>
              {t('role')}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
