/**
 * apps/web/app/api/auth/[...all]/route.ts
 * Better Auth handler — xử lý /api/auth/* requests
 */
import { auth } from '@stuvin/auth'
import { toNextJsHandler } from 'better-auth/next-js'

export const { GET, POST } = toNextJsHandler(auth)
