import { NextResponse } from 'next/server'
import { execSync } from 'node:child_process'
import packageJson from '../../../package.json'

export const dynamic = 'force-dynamic'

export async function GET() {
  let commitSha = process.env.NEXT_PUBLIC_GIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || ''
  if (!commitSha) {
    try {
      commitSha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
    } catch {
      commitSha = 'unknown'
    }
  }

  const buildTimestamp = process.env.BUILD_TIMESTAMP || new Date().toISOString()
  const appVersion = packageJson.version || '0.1.0'
  const environment = process.env.NODE_ENV || 'development'

  return NextResponse.json({
    commitSha,
    buildTimestamp,
    appVersion,
    environment,
    runtimePid: process.pid,
    cwd: process.cwd(),
  })
}
