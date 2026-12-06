'use client'

import { ThemeProvider as NextThemesProvider, useTheme as useNextTheme } from 'next-themes'
import { ReactNode } from 'react'

// Filter out the React 19 false-positive warning caused by next-themes injecting a script tag
if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const orig = console.error
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('Encountered a script tag')) {
      return
    }
    orig.apply(console, args)
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey="stuvin_theme"
      disableTransitionOnChange
      scriptProps={{ suppressHydrationWarning: true }}
    >
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      {children as any}
    </NextThemesProvider>
  )
}

export interface UseThemeReturn {
  theme: 'light' | 'dark' | 'system'
  resolvedTheme: 'light' | 'dark'
  setTheme: (theme: string) => void
  toggleTheme: () => void
}

export function useTheme(): UseThemeReturn {
  const { theme, setTheme, resolvedTheme } = useNextTheme()

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light'
    setTheme(next)
  }

  return {
    theme: (theme ?? 'system') as 'light' | 'dark' | 'system',
    resolvedTheme: (resolvedTheme ?? 'light') as 'light' | 'dark',
    setTheme,
    toggleTheme,
  }
}

