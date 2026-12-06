'use client'

import * as React from 'react'

// ============================================================
// Button & IconButton — STUVIN Design System v3.0
// Primary CTA uses Indigo with a readable foreground in both themes.
// Strict Semantic Token Usage across Light & Dark modes.
// ============================================================

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outlined'
  | 'ghost'
  | 'danger'
  | 'danger-outlined'
  | 'success'
  | 'warning'

export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: React.ReactNode
  iconPosition?: 'left' | 'right'
  children?: React.ReactNode
}

const VARIANT_STYLES: Record<ButtonVariant, React.CSSProperties> = {
  primary: {
    backgroundColor: 'var(--brand-action-bg)',
    color: 'var(--brand-action-text)',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--brand-action-bg)',
  },
  secondary: {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--border-default)',
  },
  outlined: {
    backgroundColor: 'transparent',
    color: 'var(--brand-text)',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--brand-primary)',
  },
  ghost: {
    backgroundColor: 'transparent',
    color: 'var(--text-secondary)',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'transparent',
  },
  danger: {
    backgroundColor: 'var(--state-danger-text)',
    color: 'var(--text-inverse)',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--state-danger-text)',
  },
  'danger-outlined': {
    backgroundColor: 'transparent',
    color: 'var(--state-danger-text)',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--state-danger-border, var(--state-danger-text))',
  },
  success: {
    backgroundColor: 'var(--state-success-text)',
    color: 'var(--text-inverse)',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--state-success-text)',
  },
  warning: {
    backgroundColor: 'var(--state-warning-text)',
    color: 'var(--text-inverse)',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--state-warning-text)',
  },
}

const SIZE_STYLES: Record<ButtonSize, React.CSSProperties> = {
  sm: { height: '32px', minHeight: '32px', padding: '0 12px', fontSize: '12px', gap: '6px' },
  md: { height: '38px', minHeight: '38px', padding: '0 16px', fontSize: '13.5px', gap: '8px' },
  lg: { height: '44px', minHeight: '44px', padding: '0 20px', fontSize: '15px', gap: '8px' },
}

function Spinner() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      style={{ animation: 'spin 0.7s linear infinite', flexShrink: 0 }}
    >
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
    </svg>
  )
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      icon,
      iconPosition = 'left',
      children,
      disabled,
      style,
      onMouseEnter,
      onMouseLeave,
      className,
      ...props
    },
    ref,
  ) => {
    const [hovered, setHovered] = React.useState(false)

    const isDisabled = disabled || loading

    const hoverStyles: React.CSSProperties =
      hovered && !isDisabled
        ? variant === 'primary'
          ? { backgroundColor: 'var(--brand-action-hover)', borderColor: 'var(--brand-action-hover)' }
          : variant === 'danger'
          ? { opacity: 0.9 }
          : variant === 'secondary'
          ? { backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-strong)' }
          : variant === 'ghost'
          ? { backgroundColor: 'var(--bg-surface-muted)', color: 'var(--text-primary)' }
          : variant === 'outlined'
          ? { backgroundColor: 'var(--brand-surface)' }
          : {}
        : {}

    return (
      <button
        ref={ref}
        disabled={isDisabled}
        onMouseEnter={(e) => {
          setHovered(true)
          onMouseEnter?.(e)
        }}
        onMouseLeave={(e) => {
          setHovered(false)
          onMouseLeave?.(e)
        }}
        className={className}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 'var(--radius-button, 10px)',
          fontFamily: 'var(--font-inter, sans-serif)',
          fontWeight: 600,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          cursor: isDisabled ? 'not-allowed' : 'pointer',
          opacity: isDisabled ? 0.5 : 1,
          transition: 'all 150ms cubic-bezier(0.4, 0, 0.2, 1)',
          userSelect: 'none',
          outline: 'none',
          ...VARIANT_STYLES[variant],
          ...SIZE_STYLES[size],
          ...hoverStyles,
          ...style,
        }}
        {...props}
      >
        {loading && <Spinner />}
        {!loading && icon && iconPosition === 'left' && (
          <span style={{ display: 'flex', flexShrink: 0 }}>{icon}</span>
        )}
        {children}
        {!loading && icon && iconPosition === 'right' && (
          <span style={{ display: 'flex', flexShrink: 0 }}>{icon}</span>
        )}
      </button>
    )
  },
)

Button.displayName = 'Button'

// ============================================================
// IconButton — Icon-only button with strict touch target
// ============================================================

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: React.ReactNode
  'aria-label': string
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outlined'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      icon,
      'aria-label': ariaLabel,
      variant = 'ghost',
      size = 'md',
      loading = false,
      disabled,
      style,
      className,
      ...props
    },
    ref,
  ) => {
    const dimMap = {
      sm: { width: '32px', height: '32px' },
      md: { width: '38px', height: '38px' },
      lg: { width: '44px', height: '44px' }, // Mobile touch target
    }

    return (
      <Button
        ref={ref}
        variant={variant}
        size={size}
        loading={loading}
        disabled={disabled}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={className}
        style={{
          ...dimMap[size],
          padding: 0,
          borderRadius: 'var(--radius-button, 10px)',
          ...style,
        }}
        {...props}
      >
        {loading ? null : icon}
      </Button>
    )
  },
)

IconButton.displayName = 'IconButton'
