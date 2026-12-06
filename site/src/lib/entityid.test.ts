import { describe, expect, it } from 'vitest'

import { listUrl, toAgent, walletVariants } from './entityid'

describe('toAgent', () => {
  it('keeps public fields and adds the universe name', () => {
    const agent = toAgent({
      name: 'agent',
      entityid: 'agent-base-46256.ai.entity.id',
      owner: '0x4602973Aa67b70BfD08D299f2AafC084179A8101',
      erc8004__chainId: 8453,
      erc8004__agentId: '46256',
      avatar: 'https://example.com/a.png',
      email: 'private@example.com',
    })
    expect(agent).toEqual({
      name: 'agent',
      entityId: 'agent-base-46256.ai.entity.id',
      universeName: 'agent-base-46256.ai.universe.eth',
      owner: '0x4602973Aa67b70BfD08D299f2AafC084179A8101',
      chainId: 8453,
      agentId: '46256',
      image: 'https://example.com/a.png',
      description: '',
    })
  })

  it('drops records that are not agents and non-https images', () => {
    expect(toAgent({ entityid: 'acme.public.entity.id' })).toBeNull()
    expect(toAgent({ entityid: 'a.ai.entity.id', avatar: 'ipfs://x' })?.image).toBe('')
  })
})

describe('walletVariants', () => {
  it('gives lower case and checksummed forms, nothing for a non-address', () => {
    expect(walletVariants('0x52908400098527886e0f7030069857d2e4169ee7')).toEqual([
      '0x52908400098527886e0f7030069857d2e4169ee7',
      '0x52908400098527886E0F7030069857D2E4169EE7',
    ])
    expect(walletVariants('nope')).toEqual([])
  })
})

describe('listUrl', () => {
  it('asks for agents only, with an owner filter when given', () => {
    const url = new URL(listUrl({ owner: '0x52908400098527886e0f7030069857d2e4169ee7', page: 2 }))
    expect(url.searchParams.get('registrar')).toBe('AI')
    expect(url.searchParams.get('page')).toBe('2')
    expect(JSON.parse(url.searchParams.get('$or')!)).toHaveLength(2)
  })
})
