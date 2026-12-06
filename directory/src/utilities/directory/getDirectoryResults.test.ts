import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@root/utilities/resolverDb', () => ({ fetchDirectoryListDirect: vi.fn() }))
vi.mock('@utilities/gleifNames', () => ({ elfNameIn: vi.fn(), loadGleifNames: vi.fn() }))

import { directoryHint } from './getDirectoryResults'
import { parseDirectoryQuery } from './query'

describe('directoryHint', () => {
  const base = parseDirectoryQuery({ chain: '8453' })

  it('walks a chain index in the page order, so no in-memory sort of a whole chain', () => {
    expect(directoryHint(base, 'mainnet', '_id')).toEqual({ erc8004__chainId: 1, _id: -1 })
    expect(directoryHint(base, 'mainnet', 'birthdate')).toEqual({ erc8004__chainId: 1, birthdate: -1 })
    expect(directoryHint(base, 'mainnet', 'name')).toEqual({ name: 1 })
  })

  it('a ranked list walks the small ranked-agents index, chain or not', () => {
    const ranked = parseDirectoryQuery({ reviews: 'ranked', chain: '8453' })
    expect(directoryHint(ranked, 'mainnet', 'erc8004__reputation.ratings.walletAvg')).toEqual({ 'erc8004__reputation.ratings.walletAvg': -1 })
    expect(directoryHint(ranked, 'sepolia', 'erc8004__reputation.ratings.walletAvg')).toBeUndefined()
  })

  it('walks the registrar index for any DAO-only list', () => {
    for (const input of [{ type: 'dao' }, { form: 'dao' }, { form: 'EIDF-DG04' }, { jur: 'dao' }]) {
      expect(directoryHint(parseDirectoryQuery(input), 'mainnet', '_id')).toEqual({ registrar: -1 })
      expect(directoryHint(parseDirectoryQuery(input), 'mainnet', 'name')).toEqual({ registrar: -1 })
      expect(directoryHint(parseDirectoryQuery(input), 'sepolia', '_id')).toBeUndefined()
    }
    expect(directoryHint(parseDirectoryQuery({ form: 'EIDF-DG04,XTIQ' }), 'mainnet', '_id')).toBeUndefined()
  })

  it('hints the registrar index for Super Entities but not for agents, who are millions', () => {
    expect(directoryHint(parseDirectoryQuery({ type: 'super' }), 'mainnet', '_id')).toEqual({ registrar: -1 })
    expect(directoryHint(parseDirectoryQuery({ type: 'agent' }), 'mainnet', '_id')).toBeUndefined()
    expect(directoryHint(parseDirectoryQuery({ type: 'agent' }), 'mainnet', 'name')).toBeUndefined()
  })

  it('hints nothing off mainnet, where those indexes may be absent', () => {
    expect(directoryHint(base, 'sepolia', '_id')).toBeUndefined()
  })
})
