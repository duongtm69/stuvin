/**
 * apps/web/lib/auth-client.ts
 *
 * Better Auth browser client.
 * Import in Client Components ('use client') only.
 */
import { createAuthClient } from 'better-auth/react'
import { twoFactorClient } from 'better-auth/client/plugins'

type StudioAuthClientOptions = { plugins: [ReturnType<typeof twoFactorClient>]; baseURL: string }
export const authClient: ReturnType<typeof createAuthClient<StudioAuthClientOptions>> = createAuthClient<StudioAuthClientOptions>({
  plugins: [twoFactorClient()],
  baseURL: typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.host}`
    : (process.env.BETTER_AUTH_URL ?? 'http://localhost:4000'),
})
