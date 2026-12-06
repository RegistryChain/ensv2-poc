import { NextResponse } from 'next/server'

import { API } from '@/lib/agents'

/** GET /api/reserved/<label>: whether the gateway reserves `<label>.universe.eth`, passed through. */
export async function GET(_req: Request, { params }: { params: Promise<{ label: string }> }) {
  const { label } = await params
  try {
    const res = await fetch(`${API}/claim/reserved/${encodeURIComponent(label)}`, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(10_000) })
    return NextResponse.json(await res.json(), { status: res.status })
  } catch {
    return NextResponse.json({ message: 'The universe.eth gateway is not answering' }, { status: 502 })
  }
}
