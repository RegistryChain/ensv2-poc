'use client'

import { countryOptions } from '@components/CMSForm/fields/Select/countries'
import { chainIdOf, chainName, ERC8004_CHAINS } from '@utilities/chains'
import type { DirectoryFacets } from '@utilities/directory/facetDoc'
import { HIDDEN_JURISDICTIONS, jurisdictionLabel, KIND_FORMS } from '@utilities/directory/labels'
import type { DirectoryQuery, DirectoryReviews } from '@utilities/directory/query'
import React, { useEffect, useMemo, useRef, useState } from 'react'

import { Jurisdiction } from './DirectoryTable'
import classes from './index.module.scss'

/** `more`: listed only after Show all or a search. */
type Option = { v: string; label: string; n?: number; group?: string; chainId?: number; more?: boolean }

/** One choice at a time; "Hide flagged" is the in/out switch for agents where a few wallets gave most entries. */
export const REVIEW_OPTIONS: Option[] = [
  { v: 'ranked', label: 'Ranked: rated by 5+ wallets, best first' },
  { v: 'unflagged', label: 'Hide flagged: most entries from a few wallets' },
]
type Patch = (patch: Partial<DirectoryQuery>) => void

const fmt = (n: number) => n.toLocaleString('en-US')
const OPEN_GROUP = 'Open registries'
const COUNTRY_GROUP = 'Countries & states'
/** A chain's value in the Jurisdiction list: it sets the `chain` filter, not `jur`. */
const CHAIN_PREFIX = 'chain:'
/** Chains shown before Show all: Ethereum, then Base, Arc and BNB, which hold most agents. */
const CHAINS_SHOWN = 4
/** Listed first, in this order: Entity.ID's own forms, then the forms tech and crypto companies pick most. */
const FORMS_FIRST = [
  'agent',
  'erc8004',
  'super',
  'dao',
  'XTIQ', // Corporation · US-DE
  'HZEH', // Limited liability company · US-DE
  'IWZF', // Private company limited by shares · SG
  'H0PO', // Private limited company · GB
  'OSBR', // Company limited by shares · KY
  '6EH6', // Company limited by shares · VG
  'K575', // Foundation company · KY
  '2JZ4', // Foundation · CH
  'MVII', // Company limited by shares (AG) · CH
  '254M', // Private company limited by shares · HK
  'JC0Y', // Osaühing · EE
  'NB58', // Limited liability company · US-WY
  'RWVW', // Limited liability company · AE
  'EZL8', // Limited liability company · MH
  'MNQ7', // Private company limited by shares · IE
]

/**
 * Jurisdiction options: the chains as the open registries (Ethereum first, then most agents), then the
 * facet doc's countries and states (with counts), else every country without counts. The `ai` and
 * `public` registries are not listed (Legal form has their entities); a link that selects one keeps it.
 */
export function jurisdictionOptions(
  facets: DirectoryFacets | null,
  selected: string[],
  selectedChains: number[] = [],
): Option[] {
  const rows: { v: string; n?: number }[] = facets
    ? facets.registrar
    : countryOptions.map((c) => ({ v: c.value.toLowerCase() }))
  const known = new Set(rows.map((r) => r.v))
  const options = [...rows, ...selected.filter((v) => !known.has(v)).map((v) => ({ v }))]
    .filter((r) => !HIDDEN_JURISDICTIONS.has(r.v))
    .map((r) => {
      const label = jurisdictionLabel(r.v)
      return { ...r, label: label.name, group: label.open ? OPEN_GROUP : COUNTRY_GROUP }
    })
  const chains = chainOptions(facets, selectedChains)
    .sort((a, b) => Number(b.v === '1') - Number(a.v === '1'))
    .map((o, i) => ({
      ...o,
      v: `${CHAIN_PREFIX}${o.v}`,
      group: OPEN_GROUP,
      chainId: Number(o.v),
      more: i >= CHAINS_SHOWN,
    }))
  return [
    ...options.filter((o) => o.group === OPEN_GROUP && selected.includes(o.v)),
    ...chains,
    ...options.filter((o) => o.group === COUNTRY_GROUP),
  ]
}

/** Legal form options: Agent Entity, Agent 8004, Super Entity and popular forms first, then ELF codes by count. */
export function formOptions(facets: DirectoryFacets | null, selected: string[]): Option[] {
  const rows: Option[] = facets
    ? facets.form.map((f) => ({ v: f.v, label: f.label, n: f.n }))
    : (['agent', 'erc8004', 'super', 'dao'] as const).map((v) => ({ v, label: KIND_FORMS[v] }))
  const known = new Set(rows.map((r) => r.v))
  const rank = (v: string) => {
    const i = FORMS_FIRST.indexOf(v)
    return i < 0 ? FORMS_FIRST.length : i
  }
  return [...rows, ...selected.filter((v) => !known.has(v)).map((v) => ({ v, label: `ELF ${v}` }))].sort(
    (a, b) => rank(a.v) - rank(b.v),
  )
}

/**
 * Agent chain options: the facet doc's chains (with counts, most agents first), else every
 * mainnet chain of the registry without counts. A selected chain the doc lacks stays listed.
 */
export function chainOptions(facets: DirectoryFacets | null, selected: number[]): Option[] {
  const rows: { v: string; n?: number }[] = facets
    ? facets.chain
    : ERC8004_CHAINS.filter((c) => !c.testnet).map((c) => ({ v: String(c.id) }))
  const known = new Set(rows.map((r) => r.v))
  return [...rows, ...selected.map(String).filter((v) => !known.has(v)).map((v) => ({ v }))]
    .filter((r) => chainIdOf(r.v) !== null)
    .map((r) => ({ ...r, label: chainName(Number(r.v)) }))
}

const FacetList: React.FC<{
  title: string
  options: Option[]
  selected: string[]
  onToggle: (v: string) => void
  limit?: number
}> = ({ title, options, selected, onToggle, limit = 8 }) => {
  const [find, setFind] = useState('')
  const [all, setAll] = useState(false)
  const needle = find.trim().toLowerCase()
  const matching = needle
    ? options.filter((o) => `${o.label} ${o.v}`.toLowerCase().includes(needle))
    : options
  let counted = 0
  const shown =
    needle || all
      ? matching
      : matching.filter((o) => (!o.more && counted++ < limit) || selected.includes(o.v))
  let group = ''
  return (
    <div className={classes.fb}>
      {options.length > limit && (
        <input
          aria-label={`Find ${title.toLowerCase()}`}
          className={classes.find}
          onChange={(e) => setFind(e.target.value)}
          placeholder={`Find ${title.toLowerCase()}`}
          type="search"
          value={find}
        />
      )}
      {shown.map((o) => {
        const heading = o.group && o.group !== group ? o.group : ''
        group = o.group ?? group
        return (
          <React.Fragment key={o.v}>
            {heading && <div className={classes.grp}>{heading}</div>}
            <label className={classes.opt}>
              <input
                aria-label={o.label}
                checked={selected.includes(o.v)}
                onChange={() => onToggle(o.v)}
                type="checkbox"
              />
              <span className={classes.optLabel}>
                {o.group ? <Jurisdiction chainId={o.chainId} code={o.v} /> : o.label}
              </span>
              {o.n !== undefined && <span className={classes.optCount}>{fmt(o.n)}</span>}
            </label>
          </React.Fragment>
        )
      })}
      {!needle && matching.length > limit && (
        <button className={classes.more} onClick={() => setAll(!all)} type="button">
          {all ? 'Show fewer' : `Show all ${fmt(matching.length)}`}
        </button>
      )}
      {shown.length === 0 && <div className={classes.muted}>No match</div>}
    </div>
  )
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** A YYYY-MM-DD box: the URL only changes once the date is whole (or cleared). */
const IsoDate: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({
  label,
  value,
  onChange,
}) => {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      maxLength={10}
      onChange={(e) => {
        const v = e.target.value
        setText(v)
        if (!v || (ISO_DATE.test(v) && !Number.isNaN(Date.parse(v)))) {
          onChange(v)
        }
      }}
      pattern="\d{4}-\d{2}-\d{2}"
      placeholder="YYYY-MM-DD"
      type="text"
      value={text}
    />
  )
}

const Dates: React.FC<{ query: DirectoryQuery; onChange: Patch }> = ({ query, onChange }) => (
  <div className={`${classes.fb} ${classes.dates}`}>
    <IsoDate label="Formed from" onChange={(from) => onChange({ from })} value={query.from} />
    <IsoDate label="Formed to" onChange={(to) => onChange({ to })} value={query.to} />
  </div>
)

export type FilterBarProps = {
  query: DirectoryQuery
  facets: DirectoryFacets | null
  onChange: Patch
  onClearAll: () => void
}

/** Dropdown filters: the bottom row of the search card. */
export const FilterBar: React.FC<FilterBarProps> = ({ query, facets, onChange, onClearAll }) => {
  const bar = useRef<HTMLDivElement>(null)
  const jur = useMemo(
    () => jurisdictionOptions(facets, query.jur, query.chain),
    [facets, query.jur, query.chain],
  )
  const form = useMemo(() => formOptions(facets, query.form), [facets, query.form])
  const flip = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  // The query ANDs a chain with a registry (an OR can't walk one index: Base alone holds 1.2M agents),
  // so a pick of one kind clears the other rather than empty the list.
  const toggleRegistry = (v: string) =>
    onChange(
      v.startsWith(CHAIN_PREFIX)
        ? { jur: [], chain: flip(query.chain, Number(v.slice(CHAIN_PREFIX.length))) }
        : { chain: [], jur: flip(query.jur, v) },
    )

  // One dropdown open at a time; a click outside closes it.
  useEffect(() => {
    const close = (e: MouseEvent) =>
      bar.current?.querySelectorAll('details[open]').forEach((d) => {
        if (!d.contains(e.target as Node)) {
          d.removeAttribute('open')
        }
      })
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [])

  const facetsList = [
    {
      key: 'jur',
      title: 'Jurisdiction & registry',
      options: jur,
      limit: 12,
      selected: [...query.jur, ...query.chain.map((id) => `${CHAIN_PREFIX}${id}`)],
      onToggle: toggleRegistry,
    },
    {
      key: 'form',
      title: 'Legal form',
      options: form,
      limit: 12,
      selected: query.form,
      onToggle: (v: string) => onChange({ form: flip(query.form, v) }),
    },
  ]
  const dated = Boolean(query.from || query.to)
  const reviewed = query.reviews !== 'any'
  const selectedCount = query.jur.length + query.form.length + query.chain.length + (dated ? 1 : 0) + (reviewed ? 1 : 0)

  return (
    <div className={classes.fbar} ref={bar}>
      <span className={classes.fLabel}>Filter</span>
      {facetsList.map((f) => (
        <details className={`${classes.pop} ${f.selected.length ? classes.popOn : ''}`} key={f.key}>
          <summary>
            {f.title}
            {f.selected.length > 0 && <span className={classes.sel}>{f.selected.length}</span>}
          </summary>
          <div className={classes.panel}>
            <FacetList
              limit={f.limit}
              onToggle={f.onToggle}
              options={f.options}
              selected={f.selected}
              title={f.title}
            />
          </div>
        </details>
      ))}
      <details className={`${classes.pop} ${reviewed ? classes.popOn : ''}`}>
        <summary>Reviews{reviewed && <span className={classes.sel}>1</span>}</summary>
        <div className={classes.panel}>
          <FacetList
            onToggle={(v) => onChange({ reviews: query.reviews === v ? 'any' : (v as DirectoryReviews) })}
            options={REVIEW_OPTIONS}
            selected={reviewed ? [query.reviews] : []}
            title="Reviews"
          />
        </div>
      </details>
      <details className={`${classes.pop} ${dated ? classes.popOn : ''}`}>
        <summary>Formed{dated && <span className={classes.sel}>1</span>}</summary>
        <div className={classes.panel}>
          <Dates onChange={onChange} query={query} />
        </div>
      </details>
      {selectedCount > 0 && (
        <button className={classes.clr} onClick={onClearAll} type="button">
          Clear all
        </button>
      )}
    </div>
  )
}
