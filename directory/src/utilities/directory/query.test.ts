import { describe, expect, it } from 'vitest'

import type { DirectoryFacets } from './facetDoc'
import {
  buildDirectoryMatch,
  facetEstimate,
  isFeaturedView,
  isDaoOnlyQuery,
  isRegistrarOnlyQuery,
  pageCountOf,
  pageWindow,
  parseDirectoryQuery,
  patchDirectoryQuery,
  serializeDirectoryQuery,
  sortOf,
} from './query'

const q = (raw: Record<string, string> = {}) => parseDirectoryQuery(raw)

describe('parseDirectoryQuery', () => {
  it('applies defaults', () => {
    expect(q()).toEqual({ chain: [], form: [], from: '', jur: [], limit: 25, network: undefined, page: 0, q: '', reviews: 'any', sort: 'recent', to: '', type: 'all' })
  })

  it('reads filters and drops invalid values', () => {
    const parsed = q({
      form: 'hzeh,agent,erc8004,bogus-value,8888',
      from: '2020-01-01',
      jur: 'US-DE,ai,us-de',
      limit: '999',
      network: 'goerli',
      page: '400',
      sort: 'za',
      to: '2020-13-45',
      type: 'legal',
    })
    expect(parsed).toMatchObject({
      form: ['HZEH', 'agent', 'erc8004', '8888'],
      from: '2020-01-01',
      jur: ['us-de', 'ai'],
      limit: 25,
      network: undefined,
      page: 39,
      sort: 'za',
      to: '',
      type: 'legal',
    })
  })

  it('accepts per page 40 and the old page’s registrar / category / sort params', () => {
    expect(q({ limit: '40', network: 'sepolia' })).toMatchObject({ limit: 40, network: 'sepolia' })
    expect(q({ category: 'ai', registrar: 'any', sortDir: 'asc', sortField: 'name' })).toMatchObject({ jur: [], sort: 'az', type: 'agent' })
    expect(q({ registrar: 'us-de', sortField: 'birthdate', sortDir: 'asc' })).toMatchObject({ jur: ['us-de'], sort: 'old' })
  })

  it('has no status, verification or record-control filters', () => {
    expect(Object.keys(q({ status: 'issued', verified: 'true', claim: 'true' })).sort()).toEqual(
      ['chain', 'form', 'from', 'jur', 'limit', 'network', 'page', 'q', 'reviews', 'sort', 'to', 'type'],
    )
  })

  it('reads agent chains as positive ids and drops the rest', () => {
    expect(q({ chain: '8453,1,base,0,8453' }).chain).toEqual([8453, 1])
  })

  it('round-trips through the URL and omits defaults', () => {
    const query = q({ chain: '8453', form: 'HZEH', jur: 'us-de,ie', network: 'mainnet', page: '2', q: 'acme', type: 'legal', from: '2001-02-03' })
    const qs = serializeDirectoryQuery(query)
    expect(parseDirectoryQuery(new URLSearchParams(qs))).toEqual(query)
    expect(serializeDirectoryQuery(q())).toBe('')
  })

  it('resets the page on a filter change', () => {
    expect(patchDirectoryQuery(q({ page: '5' }), { type: 'agent' }).page).toBe(0)
  })
})

describe('buildDirectoryMatch', () => {
  it('filters by DAO form through the registrar', () => {
    expect(parseDirectoryQuery({ form: 'eidf-dg04,XTIQ,eidf-x,BR-LTDA' }).form).toEqual(['EIDF-DG04', 'XTIQ'])
    expect(buildDirectoryMatch(q({ form: 'EIDF-DG04,EIDF-DS01' }))).toEqual({ registrar: { $in: ['dao', 'DAO'] }, legalentity__lei__elf: { $in: ['EIDF-DG04', 'EIDF-DS01'] } })
    expect(buildDirectoryMatch(q({ form: 'EIDF-DG04,XTIQ' }))).toEqual({
      $or: [{ registrar: { $in: ['dao', 'DAO'] }, legalentity__lei__elf: { $in: ['EIDF-DG04'] } }, { legalentity__lei__elf: { $in: ['XTIQ'] } }],
    })
  })
  it('knows a DAO-only list', () => {
    for (const input of [{ type: 'dao' }, { form: 'dao' }, { form: 'EIDF-DG04' }, { form: 'dao,EIDF-DG04' }, { jur: 'dao' }] as Record<string, string>[]) {
      expect(isDaoOnlyQuery(q(input))).toBe(true)
    }
    for (const input of [{}, { form: 'EIDF-DG04,XTIQ' }, { type: 'dao', q: 'uniswap' }, { form: 'dao', chain: '1' }, { jur: 'dao,us-de' }] as Record<string, string>[]) {
      expect(isDaoOnlyQuery(q(input))).toBe(false)
    }
  })

  it('matches everything for All', () => {
    expect(buildDirectoryMatch(q())).toEqual({})
  })

  it('maps types onto registrar sets; agents hide hidden records', () => {
    expect(buildDirectoryMatch(q({ type: 'agent' }))).toEqual({
      $and: [{ registrar: { $in: ['AI', 'ai'] } }, { v3k__hidden: { $ne: true } }],
    })
    expect(buildDirectoryMatch(q({ type: 'legal' }))).toEqual({
      registrar: { $nin: ['AI', 'ai', 'dao', 'DAO', 'public', 'PUBLIC', 'testnet', 'TESTNET', 'root', 'ROOT', '', null] },
    })
  })

  it('ORs jurisdictions (both cases) and ANDs them with the type', () => {
    expect(buildDirectoryMatch(q({ jur: 'us-de,ie' }))).toEqual({ registrar: { $in: ['us-de', 'US-DE', 'ie', 'IE'] } })
    expect(buildDirectoryMatch(q({ jur: 'us-de,public', type: 'super' }))).toEqual({ registrar: { $in: ['public', 'PUBLIC'] } })
    expect(buildDirectoryMatch(q({ type: 'dao' }))).toEqual({ registrar: { $in: ['dao', 'DAO'] } })
    expect(buildDirectoryMatch(q({ form: 'dao' }))).toEqual({ registrar: { $in: ['dao', 'DAO'] } })
    expect(buildDirectoryMatch(q({ jur: 'us-de', type: 'agent' }))).toMatchObject({ $and: [{ registrar: { $in: [] } }, expect.anything()] })
  })

  it('maps legal forms to ELF codes, Agent Entity to agents formed on Entity.ID and Agent 8004 to imported ones', () => {
    expect(buildDirectoryMatch(q({ form: 'HZEH' }))).toEqual({ legalentity__lei__elf: { $in: ['HZEH'] } })
    expect(buildDirectoryMatch(q({ form: 'agent,HZEH' }))).toEqual({
      $or: [{ registrar: 'ai', legalentity__lei__elf: { $exists: false } }, { legalentity__lei__elf: { $in: ['HZEH'] } }],
    })
    expect(buildDirectoryMatch(q({ form: 'erc8004' }))).toEqual({
      $and: [{ registrar: 'AI' }, { v3k__hidden: { $ne: true } }],
    })
  })

  it('filters agents by chain, both spellings of the id, and implies the agent registry', () => {
    expect(buildDirectoryMatch(q({ chain: '8453' }))).toEqual({
      $and: [
        { registrar: { $in: ['AI', 'ai'] } },
        { erc8004__chainId: { $in: [8453, '8453'] } },
        { v3k__hidden: { $ne: true } },
      ],
    })
    expect(buildDirectoryMatch(q({ chain: '1,56', type: 'agent' }))).toEqual({
      $and: [
        { registrar: { $in: ['AI', 'ai'] } },
        { erc8004__chainId: { $in: [1, '1', 56, '56'] } },
        { v3k__hidden: { $ne: true } },
      ],
    })
  })

  it('matches formed dates stored as strings or Dates, inclusive', () => {
    expect(buildDirectoryMatch(q({ from: '2020-01-01', to: '2020-12-31' }))).toEqual({
      $or: [
        { birthdate: { $gte: '2020-01-01', $lt: '2021-01-01' } },
        { birthdate: { $gte: new Date('2020-01-01'), $lt: new Date('2021-01-01') } },
      ],
    })
  })

  it('leaves undated records out of oldest first', () => {
    expect(buildDirectoryMatch(q({ sort: 'old' }))).toEqual({
      $or: [{ birthdate: { $gte: '1600-01-02' } }, { birthdate: { $gte: new Date('1600-01-02') } }],
    })
  })
})

describe('counts', () => {
  const facets: DirectoryFacets = {
    computedAt: '',
    total: 1000,
    types: { agent: 100, legal: 880, super: 20 },
    registrar: [
      { v: 'us-de', n: 300 },
      { v: 'ie', n: 50 },
      { v: 'public', n: 20 },
    ],
    form: [{ v: 'HZEH', label: 'LLC', n: 70 }],
    chain: [
      { v: '1', n: 60 },
      { v: '8453', n: 40 },
    ],
  }

  it('counts live only registrar-only queries', () => {
    expect(isRegistrarOnlyQuery(q({ jur: 'us-de' }))).toBe(true)
    expect(isRegistrarOnlyQuery(q({ type: 'legal' }))).toBe(true)
    expect(isRegistrarOnlyQuery(q())).toBe(false)
    expect(isRegistrarOnlyQuery(q({ jur: 'us-de', form: 'HZEH' }))).toBe(false)
    expect(isRegistrarOnlyQuery(q({ type: 'agent' }))).toBe(false)
    expect(isRegistrarOnlyQuery(q({ chain: '8453' }))).toBe(false)
    expect(isRegistrarOnlyQuery(q({ jur: 'us-de', q: 'acme' }))).toBe(false)
  })

  it('estimates single-facet queries from the facet doc, else null', () => {
    expect(facetEstimate(q(), facets)).toBe(1000)
    expect(facetEstimate(q({ type: 'agent' }), facets)).toBe(100)
    expect(facetEstimate(q({ chain: '8453' }), facets)).toBe(40)
    expect(facetEstimate(q({ chain: '1,8453', type: 'agent' }), facets)).toBe(100)
    expect(facetEstimate(q({ chain: '8453', jur: 'ai' }), facets)).toBeNull()
    expect(facetEstimate(q({ chain: '8453', form: 'agent' }), facets)).toBeNull()
    expect(facetEstimate(q({ jur: 'us-de,ie' }), facets)).toBe(350)
    expect(facetEstimate(q({ jur: 'us-de,public', type: 'super' }), facets)).toBe(20)
    expect(facetEstimate(q({ form: 'HZEH' }), facets)).toBe(70)
    expect(facetEstimate(q({ form: 'HZEH', jur: 'us-de' }), facets)).toBeNull()
    expect(facetEstimate(q({ from: '2020-01-01' }), facets)).toBeNull()
    expect(facetEstimate(q({ type: 'agent' }), null)).toBeNull()
  })

  it('does not count a DAO form twice when DAO is also selected', () => {
    const withDao = { ...facets, form: [...facets.form, { v: 'dao', n: 300, label: 'DAO' }, { v: 'EIDF-DG04', n: 5, label: 'Token vote, timelock (Governor Bravo)' }] }
    expect(facetEstimate(q({ form: 'dao,EIDF-DG04,HZEH' }), withDao)).toBe(370)
    expect(facetEstimate(q({ form: 'EIDF-DG04' }), withDao)).toBe(5)
  })
})

describe('pager', () => {
  it('caps pages at 40 and opens the next page of an uncounted total only when full', () => {
    expect(pageCountOf(145620, 40, 0, 40)).toBe(40)
    expect(pageCountOf(51, 25, 0, 25)).toBe(3)
    expect(pageCountOf(null, 25, 3, 25)).toBe(5)
    expect(pageCountOf(null, 25, 3, 7)).toBe(4)
    expect(pageCountOf(0, 25, 0, 0)).toBe(1)
  })

  it('windows the page buttons with gaps', () => {
    expect(pageWindow(1, 40)).toEqual([1, 2, 0, 40])
    expect(pageWindow(20, 40)).toEqual([1, 0, 19, 20, 21, 0, 40])
    expect(pageWindow(2, 3)).toEqual([1, 2, 3])
  })
})

describe('Recently added (the default sort)', () => {
  it('is newest record first and leaves the URL clean', () => {
    expect(sortOf('recent')).toEqual({ sortField: '_id', sortDir: 'desc' })
    expect(serializeDirectoryQuery(q({ sort: 'recent' }))).toBe('')
    expect(serializeDirectoryQuery(q({ sort: 'new' }))).toBe('sort=new')
    expect(sortOf('new')).toEqual({ sortField: 'birthdate', sortDir: 'desc' })
  })
})

describe('reviews filter (8004-sync trust summary)', () => {
  it('keeps ranked and unflagged in the URL and drops anything else', () => {
    expect(parseDirectoryQuery({ reviews: 'ranked' }).reviews).toBe('ranked')
    expect(parseDirectoryQuery({ reviews: 'bogus' }).reviews).toBe('any')
    expect(serializeDirectoryQuery(parseDirectoryQuery({ reviews: 'unflagged' }))).toBe('reviews=unflagged')
    expect(serializeDirectoryQuery(parseDirectoryQuery({}))).toBe('')
  })

  it('ranked: only ranked agents (only agents have a trust summary), never hidden ones, best rated first by default', () => {
    const q = parseDirectoryQuery({ reviews: 'ranked' })
    expect(buildDirectoryMatch(q)).toEqual({
      $and: [{ 'erc8004__reputation.trust.ranked': true }, { v3k__hidden: { $ne: true } }],
    })
    expect(sortOf(q.sort, true)).toEqual({ sortField: 'erc8004__reputation.ratings.walletAvg', sortDir: 'desc' })
    expect(sortOf('az', true)).toEqual({ sortField: 'name', sortDir: 'asc' })
  })

  it('unflagged: every record except those where a few wallets gave most entries', () => {
    expect(buildDirectoryMatch(parseDirectoryQuery({ reviews: 'unflagged' }))).toEqual({
      'erc8004__reputation.trust.concentrated': { $ne: true },
    })
  })

  it('the nightly counts cannot answer a reviews filter', () => {
    const facets = { total: 10, types: { legal: 5, super: 1, agent: 4 }, registrar: [], form: [], chain: [] } as never
    expect(facetEstimate(parseDirectoryQuery({ reviews: 'unflagged' }), facets)).toBeNull()
    expect(isRegistrarOnlyQuery(parseDirectoryQuery({ reviews: 'unflagged', jur: 'us-de' }))).toBe(false)
  })
})

describe('isFeaturedView', () => {
  it('is only the unfiltered list in the default order, on any page', () => {
    expect(isFeaturedView(parseDirectoryQuery({}))).toBe(true)
    expect(isFeaturedView(parseDirectoryQuery({ page: '3' }))).toBe(true)
    for (const input of [{ q: 'acme' }, { type: 'agent' }, { jur: 'gb' }, { chain: '8453' }, { sort: 'az' }, { reviews: 'ranked' }, { limit: '40' }, { from: '2020-01-01' }]) {
      expect(isFeaturedView(parseDirectoryQuery(input))).toBe(false)
    }
  })
})
