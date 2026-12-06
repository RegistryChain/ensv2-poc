import { afterEach, describe, expect, it, vi } from 'vitest'

import { countAgents, PAGE_SIZE } from './agents'

/** A fake gateway holding `n` agents, PAGE_SIZE a page, pages capped at 400; `total` when it supports ?count=1. */
function gateway(n: number, withTotal = false) {
  return vi.fn(async (url: string) => {
    const params = new URL(url).searchParams
    const page = Math.min(Number(params.get('page')), 400)
    const len = Math.max(0, Math.min(PAGE_SIZE, n - page * PAGE_SIZE))
    const total = withTotal && params.get('count') === '1' ? { total: n } : {}
    return new Response(JSON.stringify({ agents: Array.from({ length: len }, () => ({})), page, ...total }))
  })
}

describe('countAgents', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([0, 5, 24, 25, 1536, 1537, 3366, 9600, 9623])('counts %i agents', async (n) => {
    vi.stubGlobal('fetch', gateway(n))
    expect(await countAgents()).toBe(n)
  })

  it('uses the gateway total when there is one', async () => {
    const fetchFn = gateway(56867, true)
    vi.stubGlobal('fetch', fetchFn)
    expect(await countAgents()).toBe(56867)
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('gives null past the 400-page cap without a gateway total', async () => {
    vi.stubGlobal('fetch', gateway(56867))
    expect(await countAgents()).toBeNull()
  })

  it('gives null when the gateway fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    expect(await countAgents()).toBeNull()
  })
})
