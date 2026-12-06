import { NextResponse, type NextRequest } from 'next/server'

import { API } from '@/lib/agents'

/** POST /api/attest `{ label, agentId, claimer }`: the claim attestation from the universe.eth gateway, passed through. */
export async function POST(req: NextRequest) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ message: 'body must be JSON { label, agentId, claimer }' }, { status: 400 })
  }
  const { label, agentId, claimer } = (body ?? {}) as Record<string, unknown>
  try {
    const res = await fetch(`${API}/claim/attest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, agentId, claimer }),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    return NextResponse.json(await res.json(), { status: res.status })
  } catch {
    return NextResponse.json({ message: 'The universe.eth gateway is not answering' }, { status: 502 })
  }
}
