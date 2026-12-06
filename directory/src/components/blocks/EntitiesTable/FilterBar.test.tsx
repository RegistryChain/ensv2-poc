import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { DirectoryFacets } from '@utilities/directory/facetDoc'
import { parseDirectoryQuery } from '@utilities/directory/query'

import { chainOptions, FilterBar, formOptions, jurisdictionOptions } from './FilterBar'

vi.mock('./index.module.scss', () => ({ default: {} }))

const facets: DirectoryFacets = {
  computedAt: '2026-10-30T03:30:00.000Z',
  total: 10,
  types: { agent: 3, legal: 5, super: 2 },
  registrar: [
    { v: 'us-de', n: 4 },
    { v: 'ai', n: 3 },
    { v: 'root', n: 1 },
    { v: 'public', n: 1 },
    { v: 'ie', n: 1 },
  ],
  form: [
    { v: 'HZEH', label: 'Limited liability company · US-DE', n: 4 },
    { v: 'agent', label: 'Agent Entity', n: 3 },
  ],
  chain: [
    { v: '1', n: 2 },
    { v: '8453', n: 1 },
  ],
}

describe('jurisdictionOptions', () => {
  it('lists the chains as the open registries, then places by full name; never ai, public or root', () => {
    const options = jurisdictionOptions(facets, [])
    expect(options.map((o) => o.v)).toEqual(['chain:1', 'chain:8453', 'us-de', 'ie'])
    expect(options.find((o) => o.v === 'chain:8453')).toMatchObject({ group: 'Open registries', label: 'Base', chainId: 8453, n: 1, more: false })
    expect(options.find((o) => o.v === 'us-de')).toMatchObject({ group: 'Countries & states', label: 'Delaware, United States', n: 4 })
  })

  it('keeps a registry a link selected', () => {
    expect(jurisdictionOptions(facets, ['ai']).map((o) => o.v)).toEqual(['ai', 'chain:1', 'chain:8453', 'us-de', 'ie'])
  })

  it('falls back to every country without counts when the facet doc is missing', () => {
    const options = jurisdictionOptions(null, ['us-de'])
    expect(options.some((o) => o.n !== undefined)).toBe(false)
    expect(options.map((o) => o.v)).toContain('us-de')
    expect(options.map((o) => o.v)).not.toContain('root')
  })
})

describe('FilterBar', () => {
  const many = { ...facets, chain: ['8453', '5042', '56', '1', '4663', '42220'].map((v, i) => ({ v, n: 60 - i })) }
  const html = (input: Record<string, string>) =>
    renderToStaticMarkup(
      <FilterBar facets={many} onChange={() => {}} onClearAll={() => {}} query={parseDirectoryQuery(input)} />,
    )

  it('lists Ethereum, then the top three chains with their logos, and a picked one past them', () => {
    const out = html({ chain: '42220' })
    expect(out).toContain('Open registries')
    expect(out).not.toContain('8004 by chain')
    expect(out.indexOf('aria-label="Ethereum"')).toBeLessThan(out.indexOf('aria-label="Base"'))
    expect(out).toContain('src="/images/chains/base.svg"')
    expect(out).toContain('aria-label="BNB Smart Chain"')
    expect(out).not.toContain('aria-label="Robinhood Chain"')
    expect(out).toContain('aria-label="Celo" type="checkbox" checked=""')
    expect(out).not.toContain('aria-label="ERC-8004 agents"')
    expect(out).not.toContain('<summary>Chain')
  })
})

describe('chainOptions', () => {
  it('names the facet doc’s chains with counts and keeps a selected chain the doc lacks', () => {
    expect(chainOptions(facets, [56])).toEqual([
      { v: '1', n: 2, label: 'Ethereum' },
      { v: '8453', n: 1, label: 'Base' },
      { v: '56', label: 'BNB Smart Chain' },
    ])
  })

  it('offers every mainnet chain without counts when the facet doc is missing', () => {
    const options = chainOptions(null, [])
    expect(options.slice(0, 3).map((o) => o.label)).toEqual(['Ethereum', 'Base', 'BNB Smart Chain'])
    expect(options.some((o) => o.n !== undefined)).toBe(false)
    expect(options.map((o) => o.v)).not.toContain('11155111')
  })
})

describe('formOptions', () => {
  it('keeps a selected code the facet doc lacks', () => {
    expect(formOptions(facets, ['8888']).at(-1)).toEqual({ v: '8888', label: 'ELF 8888' })
  })

  it('offers Entity.ID’s own forms without a facet doc', () => {
    expect(formOptions(null, []).map((o) => o.label)).toEqual(['Agent Entity', 'Agent 8004', 'Super Entity', 'DAO'])
  })

  it('lists Agent Entity, Agent 8004, then popular forms, then the rest by count', () => {
    const form = [
      { v: '8888', label: 'Other legal form', n: 9 },
      { v: 'erc8004', label: 'Agent 8004', n: 50 },
      { v: 'HZEH', label: 'Limited liability company · US-DE', n: 4 },
      { v: '54M6', label: 'Besloten vennootschap · NL', n: 3 },
      { v: 'agent', label: 'Agent Entity', n: 2 },
      { v: 'XTIQ', label: 'Corporation · US-DE', n: 1 },
    ]
    expect(formOptions({ ...facets, form }, []).map((o) => o.v)).toEqual(['agent', 'erc8004', 'XTIQ', 'HZEH', '8888', '54M6'])
  })
})
