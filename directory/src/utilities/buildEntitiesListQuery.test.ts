import { describe, expect, it } from 'vitest'

import {
  parseClientOr,
  buildBaseMatch,
  buildEntitiesListQuery,
  buildRegistrarFilter,
  buildSearchRelevancePipeline,
  clampPage,
  countDedupedIdentifierHits,
  isEntityIdQuery,
  isLeiQuery,
  mapSortField,
  MAX_PAGE_INDEX,
  mergeIdentifierHits,
  registrarEqualityVariants,
} from './buildEntitiesListQuery'

describe('buildEntitiesListQuery', () => {
  it('builds browse pipeline with birthdate sort and tiebreak _id', () => {
    const { list, normalized } = buildEntitiesListQuery({
      registrar: 'any',
      page: 0,
      limit: 25,
      sortField: 'birthdate',
      sortDir: 'desc',
    })
    expect(normalized.hasSearch).toBe(false)
    expect(list.pipeline[0]).toEqual({ $match: { registrar: { $nin: ['public', 'PUBLIC'] } } })
    expect(list.pipeline[1]).toEqual({ $sort: { birthdate: -1 } })
    expect(list.maxTimeMS).toBe(5000)
  })

  it('builds search relevance pipeline with compound must/should and score sort', () => {
    const { list, normalized, searchMetaStage } = buildEntitiesListQuery({
      nameSubstring: 'KV Solutions',
      sortField: 'birthdate',
      registrar: 'any',
    })
    expect(normalized.useRelevanceSort).toBe(true)
    const searchStage = list.pipeline[0] as { $search: Record<string, unknown> }
    expect(searchStage.$search.index).toBe('default')
    const compound = searchStage.$search.compound as {
      must: unknown[]
      should: unknown[]
    }
    expect(compound.must).toHaveLength(1)
    expect(compound.should).toHaveLength(1)
    expect(searchStage.$search.sort).toBeUndefined()
    // No blocking sort: it reads every match before the first page (over 1M for "AI").
    expect(list.pipeline.some((s) => '$sort' in s)).toBe(false)
    expect(list.maxTimeMS).toBe(8000)
    expect(searchMetaStage).toMatchObject({
      $searchMeta: {
        count: { type: 'lowerBound', threshold: 1000 },
      },
    })
  })

  it('detects LEI fast path for KV Solutions LEI', () => {
    const lei = '097900CAKA0000213957'
    expect(isLeiQuery(lei)).toBe(true)
    const { identifierQueries } = buildEntitiesListQuery({
      nameSubstring: lei,
      registrar: 'sk',
    })
    expect(identifierQueries).toEqual([
      { kind: 'lei', filter: { legalentity__lei: '097900CAKA0000213957' } },
    ])
  })

  it('detects entityid fast path for kv-solutions and agent-22771', () => {
    const kvId = 'kv-solutions-s-r-o.sk.entity.id'
    const agentId = 'agent-22771.ai.entity.id'
    expect(isEntityIdQuery(kvId)).toBe(true)
    expect(isEntityIdQuery(agentId)).toBe(true)
    const kv = buildEntitiesListQuery({ nameSubstring: kvId, registrar: 'sk' })
    expect(kv.identifierQueries).toContainEqual({
      kind: 'entityid',
      filter: { entityid: kvId },
    })
    const agent = buildEntitiesListQuery({ nameSubstring: agentId, registrar: 'ai' })
    expect(agent.identifierQueries).toContainEqual({
      kind: 'entityid',
      filter: { entityid: agentId },
    })
  })

  it('applies US registrar filter with casing variants', () => {
    const match = buildBaseMatch('us', undefined, {})
    expect(match).toEqual({ registrar: { $in: ['us', 'US'] } })
  })

  it('uses registrar $in for ai casing variants', () => {
    expect(buildRegistrarFilter('ai')).toEqual({ registrar: { $in: ['ai', 'AI'] } })
    expect(registrarEqualityVariants('ai')).toEqual(['ai', 'AI'])
  })

  it('corporate category with explicit us uses $in variants', () => {
    const { list } = buildEntitiesListQuery({
      category: 'corporate',
      registrar: 'us',
      page: 0,
      limit: 25,
    })
    expect(list.pipeline[0]).toEqual({ $match: { registrar: { $in: ['us', 'US'] } } })
  })

  it('any registrar excludes public unless explicitly public', () => {
    expect(buildRegistrarFilter('any')).toEqual({
      registrar: { $nin: ['public', 'PUBLIC'] },
    })
    expect(buildRegistrarFilter('public')).toEqual({
      registrar: { $in: ['public', 'PUBLIC'] },
    })
  })

  it('clamps page to MAX_PAGE_INDEX', () => {
    expect(clampPage(0)).toBe(0)
    expect(clampPage(100)).toBe(MAX_PAGE_INDEX)
    expect(MAX_PAGE_INDEX).toBe(39)
  })

  it('maps creationdate sort to birthdate', () => {
    expect(mapSortField('creationdate')).toBe('birthdate')
    const { list } = buildEntitiesListQuery({ sortField: 'creationdate' })
    expect((list.pipeline[1] as { $sort: Record<string, number> }).$sort).toHaveProperty(
      'birthdate',
    )
  })

  it('does not exclude public registrar when extraMatch.$or is set (dashboard listings)', () => {
    const ownerOr = [{ owner__address: '0xabc' }]
    expect(buildBaseMatch('any', undefined, { $or: ownerOr })).toEqual({ $or: ownerOr })

    const { list } = buildEntitiesListQuery({
      registrar: 'any',
      extraMatch: { $or: ownerOr },
    })
    expect(list.pipeline[0]).toEqual({ $match: { $or: ownerOr } })
  })

  it('allowlists extraMatch fields with equality only', () => {
    const match = buildBaseMatch('any', undefined, {
      status: 'active',
      type: 'llc',
      jurisdiction: 'US',
      evil: { $gt: 1 },
      name: 'should-drop',
    })
    expect(match).toEqual({
      $and: [
        { registrar: { $nin: ['public', 'PUBLIC'] } },
        { status: 'active', type: 'llc', jurisdiction: 'US' },
      ],
    })
  })

  it('counts deduped identifier fast-path rows by entityid', () => {
    const rows = [
      { entityid: 'a.entity.id' },
      { entityid: 'a.entity.id' },
      { entityid: 'b.entity.id' },
    ]
    expect(countDedupedIdentifierHits(rows)).toBe(2)
  })

  it('dedupes identifier hits prepended to page rows', () => {
    const fast = [{ entityid: 'a.entity.id', name: 'A' }]
    const page = [
      { entityid: 'a.entity.id', name: 'A dup' },
      { entityid: 'b.entity.id', name: 'B' },
    ]
    expect(mergeIdentifierHits(fast, page, 25)).toEqual([
      { entityid: 'a.entity.id', name: 'A' },
      { entityid: 'b.entity.id', name: 'B' },
    ])
  })
})

const CORPORATE_NIN = { registrar: { $nin: ['ai', 'AI', 'public', 'PUBLIC', 'dao', 'DAO'] } }

describe('buildRegistrarFilter corporate and civil', () => {
  it('Corporate+us => $in us variants', () => {
    expect(buildRegistrarFilter('us', 'corporate')).toEqual({
      registrar: { $in: ['us', 'US'] },
    })
  })

  it('Corporate+us,sk => $in both registrar variant sets', () => {
    expect(buildRegistrarFilter('us,sk', 'corporate')).toEqual({
      registrar: { $in: ['us', 'US', 'sk', 'SK'] },
    })
  })

  it('Corporate+us,ai => us variants only', () => {
    expect(buildRegistrarFilter('us,ai', 'corporate')).toEqual({
      registrar: { $in: ['us', 'US'] },
    })
  })

  it('Corporate+ai => corporate $nin', () => {
    expect(buildRegistrarFilter('ai', 'corporate')).toEqual(CORPORATE_NIN)
  })

  it('Corporate+public => corporate $nin', () => {
    expect(buildRegistrarFilter('public', 'corporate')).toEqual(CORPORATE_NIN)
  })

  it('Corporate+any => corporate $nin', () => {
    expect(buildRegistrarFilter('any', 'corporate')).toEqual(CORPORATE_NIN)
  })

  it('keeps DAOs out of the company list', () => {
    expect(buildRegistrarFilter('any', 'corporate')).toEqual({ registrar: { $nin: ['ai', 'AI', 'public', 'PUBLIC', 'dao', 'DAO'] } })
    expect(buildRegistrarFilter('us,dao', 'corporate')).toEqual({ registrar: { $in: ['us', 'US'] } })
  })

  it('Civil+us => $in us variants', () => {
    expect(buildRegistrarFilter('us', 'civil')).toEqual({
      registrar: { $in: ['us', 'US'] },
    })
  })

  it('Civil+any => public $nin', () => {
    expect(buildRegistrarFilter('any', 'civil')).toEqual({
      registrar: { $nin: ['public', 'PUBLIC'] },
    })
  })
})

describe('buildSearchRelevancePipeline', () => {
  it('does not include ATLAS_ID_CAP or regex union stages', () => {
    const { pipeline } = buildSearchRelevancePipeline('test', {}, 0, 25)
    const serialized = JSON.stringify(pipeline)
    expect(serialized).not.toContain('ATLAS_ID_CAP')
    expect(serialized).not.toMatch(/entity__name/)
    expect(pipeline.filter((s) => '$limit' in s && (s as { $limit: number }).$limit === 2000)).toHaveLength(
      0,
    )
  })
})

// The raw `$or` reached `$match`, so anyone could filter on members' private fields (review 2026-11-09).
describe('parseClientOr', () => {
  const W = '0x848cE069f1f4F1A8f2A422eb2c849B5DE29Ef5fE'

  it('accepts the mobile app and dashboard wallet and email lookups', () => {
    const app = parseClientOr(JSON.stringify([{ owner: { $in: [W.toLowerCase(), W] } }, { 'partners.wallet__address': { $in: [W] } }]))
    expect(app?.wallets).toEqual([W.toLowerCase(), W, W])
    const dashboard = parseClientOr(
      JSON.stringify([
        { owner: W },
        { partners: { $elemMatch: { wallet__address: W } } },
        { partners: { $elemMatch: { walletaddress: W } } },
        { partners: { $elemMatch: { email: 'ada@example.com' } } },
      ]),
    )
    expect(dashboard?.emails).toEqual(['ada@example.com'])
    expect(dashboard?.clauses).toHaveLength(4)
  })

  it.each([
    ['operators on a private field', [{ 'partners.email': { $regex: '^a' } }]],
    ['$expr', [{ $expr: { $function: {} } }]],
    ['another field', [{ name: { $exists: true } }]],
    ['a nested $or', [{ $or: [{ owner: W }] }]],
    ['two keys in one clause', [{ owner: W, name: 'x' }]],
    ['a non-wallet owner', [{ owner: 'alice' }]],
    ['non-string $in values', [{ owner: { $in: [{ $ne: null }] } }]],
    ['a second $elemMatch field', [{ partners: { $elemMatch: { email: 'a@x.co', name: 'A' } } }]],
    ['too many clauses', Array.from({ length: 11 }, () => ({ owner: W }))],
    ['an empty list', []],
  ])('refuses %s', (_label, clauses) => {
    expect(parseClientOr(JSON.stringify(clauses))).toBeNull()
  })

  it('refuses text that is not a JSON list', () => {
    expect(parseClientOr('{')).toBeNull()
    expect(parseClientOr(JSON.stringify({ owner: W }))).toBeNull()
  })
})
