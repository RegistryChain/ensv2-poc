import { afterEach, describe, expect, it, vi } from 'vitest'

import { getAgent, listAgents, listUrl, toAgent } from './agents'

describe('toAgent', () => {
  it('keeps public fields and names the agent <slug>.universe.eth', () => {
    const agent = toAgent({
      name: 'Minara AI',
      ensName: 'agent-6888.universe.eth',
      owner: '0xB27AfB1741AA9BE0B924d99b26EbF5577054A138',
      chainId: 1,
      agentId: '6888',
      image: 'https://example.com/a.png',
      description: '',
      ownerKyc: 'zkpassport',
      ownerReputationGitcoin: '25.5',
    })
    expect(agent).toEqual({
      name: 'Minara AI',
      universeName: 'agent-6888.universe.eth',
      owner: '0xB27AfB1741AA9BE0B924d99b26EbF5577054A138',
      chainId: 1,
      agentId: '6888',
      image: 'https://example.com/a.png',
      description: '',
      ownerKyc: 'zkpassport',
      ownerReputationGitcoin: '25.5',
    })
  })

  it('takes ownerKyc only when it is zkpassport', () => {
    expect(toAgent({ ensName: 'a.universe.eth' })?.ownerKyc).toBe('')
    expect(toAgent({ ensName: 'a.universe.eth', ownerKyc: 'other' })?.ownerKyc).toBe('')
  })

  it('takes ownerReputationGitcoin only as a plain decimal', () => {
    const score = (v: unknown) => toAgent({ ensName: 'a.universe.eth', ownerReputationGitcoin: v })?.ownerReputationGitcoin
    expect([score('25.5'), score('0'), score(undefined), score('1e5'), score('25.555'), score(25.5), score('<b>')]).toEqual([
      '25.5',
      '0',
      '',
      '',
      '',
      '',
      '',
    ])
  })

  it('drops records that are not agents and non-https images', () => {
    expect(toAgent({ ensName: 'a.b.universe.eth' })).toBeNull()
    expect(toAgent({ ensName: 'a.universe.eth', image: 'ipfs://x' })?.image).toBe('')
  })
})

describe('listUrl', () => {
  it('asks the gateway for a page, with search and owner when given', () => {
    const url = new URL(listUrl({ q: 'minara', owner: '0x52908400098527886e0f7030069857d2e4169ee7', page: 2 }))
    expect(url.pathname).toBe('/agents')
    expect(url.searchParams.get('page')).toBe('2')
    expect(url.searchParams.get('q')).toBe('minara')
    expect(url.searchParams.get('owner')).toBe('0x52908400098527886e0f7030069857d2e4169ee7')
    expect(url.searchParams.has('rich')).toBe(false)
    expect(new URL(listUrl({ rich: true })).searchParams.get('rich')).toBe('1')
  })
})

describe('gateway caching', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads one agent uncached, so a score or badge the owner just added shows; lists stay cached a minute', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      Response.json(url.includes('/agents/') ? { ensName: 'a.universe.eth', ownerReputationGitcoin: '22.1' } : { agents: [] }),
    )
    vi.stubGlobal('fetch', fetchMock)
    expect((await getAgent('a.universe.eth'))?.ownerReputationGitcoin).toBe('22.1')
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ cache: 'no-store' })
    expect(fetchMock.mock.calls[0]![1]).not.toHaveProperty('next')
    await listAgents()
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ next: { revalidate: 60 } })
  })
})
