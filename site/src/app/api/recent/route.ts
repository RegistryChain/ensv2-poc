import { NextResponse, type NextRequest } from 'next/server'

import { recentMints } from '@/lib/recent'

/** GET /api/recent?owner=0x…: agents the wallet minted on Ethereum in the last hours, read from the chain. */
export async function GET(req: NextRequest) {
  try {
    return NextResponse.json({ agents: await recentMints(req.nextUrl.searchParams.get('owner') ?? '') })
  } catch {
    return NextResponse.json({ agents: [] }, { status: 502 })
  }
}
