import type { NextRequest } from 'next/server'
import {
  handleGetNetworkPassLifecycleReport,
  handlePostNetworkPassLifecycleCommand,
} from '@/lib/network-pass-lifecycle-api'

export async function GET(request: NextRequest) {
  return handleGetNetworkPassLifecycleReport(request)
}

export async function POST(request: NextRequest) {
  return handlePostNetworkPassLifecycleCommand(request)
}
