import { NextResponse, type NextRequest } from 'next/server'

import { API, getKycSettings } from '@/lib/agents'

/** GET /api/kyc: the gateway's zkPassport settings for the verify button; 503 when verification is off. */
export async function GET() {
  const settings = await getKycSettings()
  return settings ? NextResponse.json(settings) : NextResponse.json({ message: 'zkPassport verification is off' }, { status: 503 })
}

/** POST /api/kyc `{ wallet, proofs, queryResult }`: the owner's zkPassport proof, passed to the gateway's `/kyc/zkpassport`. */
export async function POST(req: NextRequest) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ message: 'body must be JSON { wallet, proofs, queryResult }' }, { status: 400 })
  }
  const { wallet, proofs, queryResult, domain } = (body ?? {}) as Record<string, unknown>
  try {
    const res = await fetch(`${API}/kyc/zkpassport`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet, proofs, queryResult, domain }),
      cache: 'no-store',
      signal: AbortSignal.timeout(60_000),
    })
    return NextResponse.json(await res.json(), { status: res.status })
  } catch {
    return NextResponse.json({ message: 'The universe.eth gateway is not answering' }, { status: 502 })
  }
}
