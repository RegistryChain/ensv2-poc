import { describe, expect, it } from 'vitest'

import { facetsFromDoc, facetsFromGroups, featuredPages, interleave, normalizeElf, normalizeRegistrar, rotate } from './facetDoc'

const now = new Date('2026-10-30T03:30:00Z')

describe('normalisation', () => {
  it('folds registrar case and drops NULL', () => {
    expect(normalizeRegistrar('AI')).toBe('ai')
    expect(normalizeRegistrar(' US-DE ')).toBe('us-de')
    expect(normalizeRegistrar('NULL')).toBe('')
    expect(normalizeRegistrar(null)).toBe('')
  })

  it('accepts four-character ELF codes only', () => {
    expect(normalizeElf('hzeh')).toBe('HZEH')
    expect(normalizeElf('NULL')).toBe('')
    expect(normalizeElf('')).toBe('')
  })
})

describe('facetsFromGroups', () => {
  const facets = facetsFromGroups(
    [
      { _id: { r: 'AI', c: 1 }, n: 30 },
      { _id: { r: 'AI', c: 8453 }, n: 18 },
      { _id: { r: 'AI', c: '8453' }, n: 2 },
      { _id: { r: 'ai', c: '1' }, n: 4 },
      { _id: { r: 'ai' }, n: 1 },
      { _id: { r: 'ai', h: true, c: 8453 }, n: 7 },
      { _id: { r: 'public', f: '0001' }, n: 3 },
      { _id: { r: 'root' }, n: 1 },
      { _id: { r: 'us-de', f: 'HZEH' }, n: 100 },
      { _id: { r: 'us-ny', f: 'HZEH' }, n: 2 },
      { _id: { r: 'ie', f: '8888' }, n: 20 },
      { _id: { r: 'ie', f: 'NULL' }, n: 4 },
    ],
    [
      { _id: { f: 'HZEH', t: 'LIMITED LIABILITY COMPANY' }, n: 60 },
      { _id: { f: 'HZEH', t: 'Limited Liability Company' }, n: 40 },
      { _id: { f: 'HZEH', t: 'LLC' }, n: 2 },
      { _id: { f: '8888', t: 'SUB-FUND' }, n: 20 },
    ],
    now,
  )

  it('counts types with AI/ai merged and hidden agents left out', () => {
    expect(facets.total).toBe(185)
    expect(facets.types).toEqual({ agent: 55, dao: 0, legal: 126, super: 4 })
    expect(facets.registrar.slice(0, 2)).toEqual([
      { v: 'us-de', n: 100 },
      { v: 'ai', n: 55 },
    ])
  })

  it('names ELF codes by their most common form name and jurisdiction', () => {
    expect(facets.form.find((f) => f.v === 'HZEH')).toEqual({ v: 'HZEH', label: 'Limited liability company · US-DE', n: 102 })
    expect(facets.form.find((f) => f.v === '8888')?.label).toBe('Other legal form')
  })

  it('adds Agent Entity, Agent 8004 and Super Entity forms; NULL codes and Super Entity codes are not forms', () => {
    expect(facets.form.find((f) => f.v === 'agent')).toEqual({ v: 'agent', label: 'Agent Entity', n: 5 })
    expect(facets.form.find((f) => f.v === 'erc8004')).toEqual({ v: 'erc8004', label: 'Agent 8004', n: 50 })
    expect(facets.form.find((f) => f.v === 'super')?.n).toBe(4)
    expect(facets.form.map((f) => f.v)).not.toContain('0001')
    expect(facets.form.map((f) => f.v)).not.toContain('NULL')
  })

  it('counts an Anguilla company (registrar ai, with an ELF code) under its code, not as an agent form', () => {
    const anguilla = facetsFromGroups([{ _id: { r: 'ai', f: 'ABCD' }, n: 6 }, { _id: { r: 'ai' }, n: 1 }], [], now)
    expect(anguilla.form).toEqual([
      { v: 'ABCD', label: 'ELF ABCD', n: 6 },
      { v: 'agent', label: 'Agent Entity', n: 1 },
    ])
  })

  it('counts agents per chain, both spellings folded, hidden left out, no chain as Ethereum', () => {
    expect(facets.chain).toEqual([
      { v: '1', n: 35 },
      { v: '8453', n: 20 },
    ])
  })

  it('round-trips through the stored doc', () => {
    const stored = { _id: 'v1', ...facets, computedAt: now }
    expect(facetsFromDoc(stored)).toEqual({ ...facets, featured: [] })
  })

  it('reads a doc from before the chain facet with no chain counts', () => {
    const { chain: _chain, ...older } = facets
    expect(facetsFromDoc({ _id: 'v1', ...older, computedAt: now })).toEqual({ ...facets, chain: [], featured: [] })
  })
})

describe('DAO forms', () => {
  it('counts each DAO form beside the DAO total, names it, and still refuses other non-ELF values', () => {
    const names: Record<string, string> = { 'EIDF-DG04': 'Token vote, timelock (Governor Bravo)', 'EIDF-DS01': 'Offchain vote only' }
    const f = facetsFromGroups(
      [
        { _id: { r: 'dao', f: 'EIDF-DG04' }, n: 3 },
        { _id: { r: 'dao', f: 'EIDF-DS01' }, n: 5 },
        { _id: { r: 'dao' }, n: 1 },
        { _id: { r: 'dao', f: 'not-a-code' }, n: 1 },
        { _id: { r: 'br', f: 'BR-LTDA' }, n: 2 },
      ],
      [],
      now,
      (code) => names[String(code)] ?? '',
    )
    expect(f.types.dao).toBe(10)
    expect(f.types.legal).toBe(2)
    expect(f.form.find((x) => x.v === 'dao')?.n).toBe(10)
    expect(f.form.find((x) => x.v === 'EIDF-DS01')).toEqual({ v: 'EIDF-DS01', n: 5, label: 'Offchain vote only' })
    expect(f.form.find((x) => x.v === 'EIDF-DG04')?.label).toBe('Token vote, timelock (Governor Bravo)')
    expect(f.form.map((x) => x.v).sort()).toEqual(['EIDF-DG04', 'EIDF-DS01', 'dao'])
    expect([normalizeElf('eidf-dg04'), normalizeElf('EIDF-DG4'), normalizeElf('BR-LTDA'), normalizeElf('XTIQ')]).toEqual(['EIDF-DG04', '', '', 'XTIQ'])
    // A code nobody names: a DAO code reads as itself, as in its row.
    const unnamed = facetsFromGroups([{ _id: { r: 'dao', f: 'EIDF-ZZZZ' }, n: 1 }], [], now, () => '')
    expect(unnamed.form.find((x) => x.v === 'EIDF-ZZZZ')?.label).toBe('EIDF-ZZZZ')
  })
  it('still reads a doc written before DAO forms existed', () => {
    expect(facetsFromDoc({ total: 1, types: { agent: 0, legal: 1, super: 0 }, registrar: [], form: [], computedAt: '' })?.types.dao).toBeUndefined()
  })
})

describe('facetsFromDoc', () => {
  it('reads a missing or malformed doc as null (counts hidden, not zero)', () => {
    expect(facetsFromDoc(null)).toBeNull()
    expect(facetsFromDoc({ _id: 'v1', total: 3 })).toBeNull()
    expect(facetsFromDoc({ total: 1, types: { agent: 1 }, registrar: [], form: [] })).toBeNull()
  })

  it('prefers the GLEIF code list name when one is given', () => {
    const named = facetsFromGroups([{ _id: { r: 'de', f: '2HBR' }, n: 5 }], [{ _id: { f: '2HBR', t: 'GmbH & Co. KG' }, n: 5 }], now, (c) =>
      c === '2HBR' ? 'Gesellschaft mit beschränkter Haftung' : '',
    )
    expect(named.form.find((f) => f.v === '2HBR')?.label).toBe('Gesellschaft mit beschränkter Haftung · DE')
  })
})

describe('featured mix', () => {
  it('rotates a pool by day, wrapping, never more than the pool', () => {
    expect(rotate(['a', 'b', 'c', 'd', 'e'], 2, 0)).toEqual(['a', 'b'])
    expect(rotate(['a', 'b', 'c', 'd', 'e'], 2, 1)).toEqual(['c', 'd'])
    expect(rotate(['a', 'b', 'c', 'd', 'e'], 2, 2)).toEqual(['e', 'a'])
    expect(rotate(['a', 'b'], 5, 7)).toEqual(['a', 'b'])
    expect(rotate([], 3, 1)).toEqual([])
  })

  it('interleaves the slices so the first rows show every kind, without duplicates', () => {
    expect(interleave([['s1', 's2'], ['l1'], ['b1', 'b2', 'b3'], ['s1', 'e1']])).toEqual(['s1', 'l1', 'b1', 's2', 'b2', 'e1', 'b3'])
  })

  it('builds full pages: short pools spread across pages, companies fill the rest', () => {
    const pages = featuredPages(['s1', 's2', 's3'], [['b1', 'b2', 'b3', 'b4']], ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'], 3, 4)
    expect(pages).toEqual(['s1', 'c1', 'b1', 'b4', 's2', 'c2', 'b2', 'c3', 's3', 'c4', 'b3', 'c5'])
  })

  it('stops at the first page it cannot fill, so page offsets stay aligned', () => {
    expect(featuredPages(['s1'], [], ['c1', 'c2', 'c3'], 3, 2)).toEqual(['s1', 'c1', 'c2', 'c3'])
  })

  it('reads stored picks, keeping only strings; an older doc has none', () => {
    const doc = { total: 1, types: { agent: 0, legal: 1, super: 0 }, registrar: [], form: [], computedAt: '' }
    expect(facetsFromDoc({ ...doc, featured: ['a.entity.id', 7, null] })?.featured).toEqual(['a.entity.id'])
    expect(facetsFromDoc(doc)?.featured).toEqual([])
  })
})
