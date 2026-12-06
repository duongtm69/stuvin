import * as React from 'react'

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'primary' | 'success' | 'warning' | 'danger' | 'neutral'
  children: React.ReactNode
}

export function Badge({ variant = 'neutral', style, children, ...props }: BadgeProps) {
  const variantStyle: React.CSSProperties =
    variant === 'primary'
      ? { backgroundColor: 'var(--color-primary-light)', color: 'var(--color-primary)', border: '1px solid var(--color-primary)' }
      : variant === 'success'
      ? { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)', border: '1px solid var(--color-success)' }
      : variant === 'warning'
      ? { backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning)', border: '1px solid var(--color-warning)' }
      : variant === 'danger'
      ? { backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', border: '1px solid var(--color-danger)' }
      : { backgroundColor: 'var(--color-neutral-bg)', color: 'var(--color-neutral)', border: '1px solid var(--color-border)' }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        borderRadius: 'var(--radius-badge)',
        padding: '2px 9px',
        fontSize: '11px',
        fontWeight: 600,
        fontFamily: 'var(--font-inter)',
        lineHeight: 1.4,
        whiteSpace: 'nowrap',
        ...variantStyle,
        ...style,
      }}
      {...props}
    >
      {children}
    </span>
  )
}
