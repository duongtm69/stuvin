import React from 'react'

/**
 * apps/web/app/(dashboard)/loading.tsx — Dashboard Skeleton Loading State
 */
export default function DashboardLoading() {
  return (
    <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px', width: '100%', maxWidth: '1280px', margin: '0 auto' }}>
      {/* Header Skeleton */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
        <div>
          <div
            style={{
              width: '220px',
              height: '28px',
              backgroundColor: 'var(--bg-surface-muted)',
              borderRadius: '6px',
              marginBottom: '8px',
              animation: 'pulse 1.5s infinite',
            }}
          />
          <div
            style={{
              width: '340px',
              height: '16px',
              backgroundColor: 'var(--bg-surface-muted)',
              borderRadius: '4px',
              animation: 'pulse 1.5s infinite',
            }}
          />
        </div>
        <div
          style={{
            width: '120px',
            height: '38px',
            backgroundColor: 'var(--bg-surface-muted)',
            borderRadius: '8px',
            animation: 'pulse 1.5s infinite',
          }}
        />
      </div>

      {/* KPI Cards Skeleton */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-default)',
              padding: '20px',
              height: '110px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ width: '100px', height: '14px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px' }} />
              <div style={{ width: '28px', height: '28px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '6px' }} />
            </div>
            <div style={{ width: '140px', height: '24px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px' }} />
          </div>
        ))}
      </div>

      {/* Main Content Body Skeleton */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '14px',
          border: '1px solid var(--border-default)',
          padding: '24px',
          height: '360px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ width: '180px', height: '20px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px' }} />
        <div style={{ width: '100%', height: '1px', backgroundColor: 'var(--border-subtle)', margin: '4px 0' }} />
        <div style={{ width: '100%', height: '40px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '6px' }} />
        <div style={{ width: '100%', height: '40px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '6px' }} />
        <div style={{ width: '100%', height: '40px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '6px' }} />
        <div style={{ width: '100%', height: '40px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '6px' }} />
      </div>
    </div>
  )
}
