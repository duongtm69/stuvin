import * as React from 'react'

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>


export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ style, ...props }, ref) => {
    return (
      <input
        ref={ref}
        style={{
          width: '100%',
          height: '38px',
          padding: '0 12px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-input)',
          color: 'var(--color-text-primary)',
          fontSize: '13px',
          fontFamily: 'var(--font-inter)',
          outline: 'none',
          transition: 'border-color 150ms',
          ...style,
        }}
        {...props}
      />
    )
  }
)
Input.displayName = 'Input'
