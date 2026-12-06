import * as React from 'react'

export function Skeleton({ style, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      style={{
        backgroundColor: 'var(--color-surface-raised)',
        borderRadius: 'var(--radius-button)',
        animation: 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        ...style,
      }}
      {...props}
    />
  )
}
