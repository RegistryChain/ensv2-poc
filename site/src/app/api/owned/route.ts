import { NextResponse, type NextRequest } from 'next/server'
import { isAddress } from 'viem'

import { agentsOwnedBy } from '@/lib/agents'

/** GET /api/owned?owner=0x…: the agents a wallet owns, read from the universe.eth gateway. */
export async function GET(req: NextRequest) {
  const owner = req.nextUrl.searchParams.get('owner') ?? ''
  if (!isAddress(owner, { strict: false })) {
    return NextResponse.json({ error: 'owner must be a wallet address' }, { status: 400 })
  }
  try {
    return NextResponse.json(await agentsOwnedBy(owner))
  } catch {
    return NextResponse.json({ error: 'The agent list is not answering' }, { status: 502 })
  }
}
