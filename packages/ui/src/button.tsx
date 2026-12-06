import * as React from 'react'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', style, children, ...props }, ref) => {
    const variantStyle: React.CSSProperties =
      variant === 'primary'
        ? { backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-foreground)', border: 'none' }
        : variant === 'secondary'
        ? { backgroundColor: 'var(--color-surface-raised)', color: 'var(--color-text-primary)', border: '1px solid var(--color-border)' }
        : variant === 'outline'
        ? { backgroundColor: 'transparent', color: 'var(--color-text-primary)', border: '1px solid var(--color-border)' }
        : variant === 'ghost'
        ? { backgroundColor: 'transparent', color: 'var(--color-text-secondary)', border: 'none' }
        : { backgroundColor: 'var(--color-danger)', color: 'white', border: 'none' }

    const sizeStyle: React.CSSProperties =
      size === 'sm'
        ? { height: '32px', padding: '0 12px', fontSize: '12px' }
        : size === 'lg'
        ? { height: '44px', padding: '0 20px', fontSize: '15px' }
        : { height: '38px', padding: '0 16px', fontSize: '13px' }

    return (
      <button
        ref={ref}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          borderRadius: 'var(--radius-button)',
          fontWeight: 500,
          fontFamily: 'var(--font-inter)',
          cursor: props.disabled ? 'not-allowed' : 'pointer',
          opacity: props.disabled ? 0.6 : 1,
          transition: 'background-color 150ms, opacity 150ms',
          ...variantStyle,
          ...sizeStyle,
          ...style,
        }}
        {...props}
      >
        {children}
      </button>
    )
  }
)
Button.displayName = 'Button'
