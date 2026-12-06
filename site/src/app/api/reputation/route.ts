import { NextResponse, type NextRequest } from 'next/server'

import { API } from '@/lib/agents'

/** POST /api/reputation `{ wallet }`: the owner's Human Passport score fetch, passed to the gateway's `/reputation/gitcoin`. */
export async function POST(req: NextRequest) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ message: 'body must be JSON { wallet }' }, { status: 400 })
  }
  const { wallet } = (body ?? {}) as Record<string, unknown>
  try {
    const res = await fetch(`${API}/reputation/gitcoin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet }),
      cache: 'no-store',
      signal: AbortSignal.timeout(70_000),
    })
    return NextResponse.json(await res.json(), { status: res.status })
  } catch {
    return NextResponse.json({ message: 'The universe.eth gateway is not answering' }, { status: 502 })
  }
}
