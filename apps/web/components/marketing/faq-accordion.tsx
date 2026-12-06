'use client'

import { useState } from 'react'
import { CaretDown } from '@phosphor-icons/react'

interface FaqItem {
  question: string
  answer: string
}

export function FaqAccordion({ items }: { items: FaqItem[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {items.map((item, idx) => {
        const isOpen = openIndex === idx
        return (
          <div
            key={idx}
            style={{
              borderRadius: '16px',
              border: `1px solid ${isOpen ? 'var(--brand-mint-500, #2DD4BF)' : 'rgba(0, 0, 0, 0.08)'}`,
              backgroundColor: isOpen ? '#F0FDFA' : '#FFFFFF',
              boxShadow: isOpen ? '0 4px 20px -2px rgba(45, 212, 191, 0.12)' : '0 1px 3px rgba(0, 0, 0, 0.04)',
              transition: 'all 200ms ease',
              overflow: 'hidden',
            }}
          >
            <button
              onClick={() => setOpenIndex(isOpen ? null : idx)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '20px 24px',
                background: 'none',
                border: 'none',
                textAlign: 'left',
                cursor: 'pointer',
                fontFamily: 'var(--font-manrope, sans-serif)',
                fontSize: '16px',
                fontWeight: 700,
                color: '#0F172A',
                gap: '16px',
              }}
            >
              <span>{item.question}</span>
              <div
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '999px',
                  backgroundColor: isOpen ? 'var(--brand-mint-500, #2DD4BF)' : '#F1F5F9',
                  color: isOpen ? '#0F172A' : '#64748B',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 200ms ease, background-color 200ms ease',
                }}
              >
                <CaretDown size={14} weight="bold" />
              </div>
            </button>
            {isOpen && (
              <div
                style={{
                  padding: '0 24px 20px 24px',
                  fontSize: '14.5px',
                  lineHeight: 1.65,
                  color: '#475569',
                  fontFamily: 'var(--font-inter, sans-serif)',
                  animation: 'fadeIn 200ms ease',
                }}
              >
                {item.answer}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
