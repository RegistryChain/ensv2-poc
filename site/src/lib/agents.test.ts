import { describe, expect, it } from 'vitest'

import { listUrl, toAgent } from './agents'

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
    })
  })

  it('takes ownerKyc only when it is zkpassport', () => {
    expect(toAgent({ ensName: 'a.universe.eth' })?.ownerKyc).toBe('')
    expect(toAgent({ ensName: 'a.universe.eth', ownerKyc: 'other' })?.ownerKyc).toBe('')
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
  })
})
