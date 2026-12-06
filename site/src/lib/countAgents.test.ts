import { afterEach, describe, expect, it, vi } from 'vitest'

import { countAgents, PAGE_SIZE } from './agents'

/** A fake gateway holding `n` agents, PAGE_SIZE a page. */
function gateway(n: number) {
  return vi.fn(async (url: string) => {
    const page = Number(new URL(url).searchParams.get('page'))
    const len = Math.max(0, Math.min(PAGE_SIZE, n - page * PAGE_SIZE))
    return new Response(JSON.stringify({ agents: Array.from({ length: len }, () => ({})) }))
  })
}

describe('countAgents', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([0, 5, 24, 25, 1536, 1537, 3366, 56867])('counts %i agents', async (n) => {
    vi.stubGlobal('fetch', gateway(n))
    expect(await countAgents()).toBe(n)
  })

  it('gives null when the gateway fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    expect(await countAgents()).toBeNull()
  })
})
