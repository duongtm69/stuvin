import * as React from 'react'

// ============================================================
// Card — white surface, 12px radius, subtle border + shadow
// ============================================================

interface CardProps {
  children: React.ReactNode
  padding?: number | string
  style?: React.CSSProperties
  className?: string
}

export function Card({ children, padding = 20, style, className }: CardProps) {
  return (
    <div
      className={className}
      style={{
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-card)',
        boxShadow: 'var(--shadow-card)',
        padding,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

// ============================================================
// CardHeader — section heading inside a Card
// ============================================================

interface CardHeaderProps {
  title: string
  subtitle?: string
  action?: React.ReactNode
}

export function CardHeader({ title, subtitle, action }: CardHeaderProps) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        marginBottom: '16px',
        gap: '12px',
      }}
    >
      <div>
        <h2
          style={{
            fontFamily: 'var(--font-manrope)',
            fontSize: '16px',
            fontWeight: 700,
            color: 'var(--color-text-primary)',
            margin: 0,
            lineHeight: 1.3,
          }}
        >
          {title}
        </h2>
        {subtitle && (
          <p
            style={{
              fontFamily: 'var(--font-inter)',
              fontSize: '12px',
              color: 'var(--color-text-muted)',
              margin: '2px 0 0',
            }}
          >
            {subtitle}
          </p>
        )}
      </div>
      {action && <div style={{ flexShrink: 0 }}>{action}</div>}
    </div>
  )
}

// ============================================================
// KPICard — operational metric card for Dashboard
// Constitution §5.8
// ============================================================

type KPIColor = 'primary' | 'success' | 'warning' | 'danger' | 'neutral'

interface KPICardProps {
  label: string
  value: string | number
  icon: React.ReactNode
  iconColor?: KPIColor
  trend?: string
  trendPositive?: boolean
  footer?: string
  footerColor?: KPIColor
}

const ICON_COLORS: Record<KPIColor, { bg: string; color: string }> = {
  primary: { bg: 'var(--brand-surface)', color: 'var(--brand-text)' },
  success: { bg: 'var(--state-success-bg)', color: 'var(--state-success-text)' },
  warning: { bg: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' },
  danger:  { bg: 'var(--state-danger-bg)', color: 'var(--state-danger-text)' },
  neutral: { bg: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' },
}

const FOOTER_COLORS: Record<KPIColor, string> = {
  primary: 'var(--brand-text)',
  success: 'var(--state-success-text)',
  warning: 'var(--state-warning-text)',
  danger:  'var(--state-danger-text)',
  neutral: 'var(--text-muted)',
}

export function KPICard({
  label,
  value,
  icon,
  iconColor = 'primary',
  footer,
  footerColor = 'success',
}: KPICardProps) {
  const iconStyle = ICON_COLORS[iconColor]

  return (
    <Card padding={20}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px' }}>
        {/* Icon circle */}
        <div
          style={{
            width: '40px',
            height: '40px',
            borderRadius: '50%',
            backgroundColor: iconStyle.bg,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            color: iconStyle.color,
          }}
        >
          {icon}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontFamily: 'var(--font-inter)',
              fontSize: '12px',
              color: 'var(--color-text-secondary)',
              marginBottom: '4px',
            }}
          >
            {label}
          </div>
          <div
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: '26px',
              fontWeight: 700,
              color: 'var(--color-text-primary)',
              lineHeight: 1.1,
              letterSpacing: '-0.02em',
            }}
          >
            {value}
          </div>
          {footer && (
            <div
              style={{
                fontFamily: 'var(--font-inter)',
                fontSize: '11px',
                color: FOOTER_COLORS[footerColor],
                marginTop: '4px',
              }}
            >
              {footer}
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
