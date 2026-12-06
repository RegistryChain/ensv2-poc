import { clampPage, MAX_PAGE_INDEX, registrarEqualityVariants } from '@utilities/buildEntitiesListQuery'
import { chainIdVariants } from '@utilities/chains'

import { type DirectoryFacets, FORM_CODE } from './facetDoc'
import {
  AGENT_REGISTRARS,
  DAO_REGISTRARS,
  type DirectoryKind,
  IMPORTED_AGENT_REGISTRAR,
  kindOfRegistrar,
  KIND_FORMS,
  SUPER_REGISTRARS,
} from './labels'
import type { DirectoryNetwork } from './network'
import { DIRECTORY_MAX_LIMIT, effectiveSearchQuery } from './params'

export type DirectoryType = 'all' | DirectoryKind
export type DirectorySort = 'az' | 'new' | 'old' | 'recent' | 'za'
/**
 * Agents' reviews, from 8004-sync's trust summary. `ranked`: rated by 5+ wallets with no wallet behind
 * most entries, best rated first (the top list). `unflagged`: hides records where a few wallets gave most entries.
 */
export type DirectoryReviews = 'any' | 'ranked' | 'unflagged'

/** The one-voice-per-wallet score a ranked list sorts by (8004-sync's `erc8004_ranked_top` index). */
export const RANKED_SORT_FIELD = 'erc8004__reputation.ratings.walletAvg'

/** The directory page's state; every field lives in the URL so a view can be shared. */
export type DirectoryQuery = {
  /** Undefined: the default network (mainnet when configured). */
  network?: DirectoryNetwork
  q: string
  type: DirectoryType
  /** Registrars, lower-case (`us-de`, `ai`, `public`). OR within, AND with the other filters. */
  jur: string[]
  /** ELF codes (upper-case), plus `agent` / `erc8004` / `super` for the Agent Entity, Agent 8004 and Super Entity forms. */
  form: string[]
  /** Agent chains (ERC-8004 chain ids): OR within, agents only. */
  chain: number[]
  reviews: DirectoryReviews
  /** Formed from / to, inclusive, YYYY-MM-DD. */
  from: string
  to: string
  sort: DirectorySort
  /** 0-based, capped at MAX_PAGE_INDEX. */
  page: number
  limit: number
}

export const PER_PAGE_OPTIONS = [25, DIRECTORY_MAX_LIMIT]

export type DirectoryDefaults = Partial<Pick<DirectoryQuery, 'jur' | 'limit' | 'sort' | 'type'>>

const TYPES: DirectoryType[] = ['all', 'legal', 'super', 'agent', 'dao']
const SORTS: DirectorySort[] = ['recent', 'new', 'old', 'az', 'za']
const REVIEWS: DirectoryReviews[] = ['any', 'ranked', 'unflagged']
const NETWORKS: DirectoryNetwork[] = ['mainnet', 'sepolia']
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const isFormValue = (v: string) => /^(?:agent|dao|erc8004|super)$/.test(v) || FORM_CODE.test(v)
const CHAIN_VALUE = /^[1-9]\d{0,14}$/

type Input = URLSearchParams | Record<string, string | string[] | undefined>

function read(input: Input, key: string): string {
  if (input instanceof URLSearchParams) {
    return input.get(key) ?? ''
  }
  const raw = input[key]
  return (Array.isArray(raw) ? raw[0] : raw) ?? ''
}

const pick = <T extends string>(value: string, allowed: T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

const list = (value: string) => [...new Set(value.split(',').map((v) => v.trim()).filter(Boolean))]

const validDay = (value: string) => (ISO_DAY.test(value) && !Number.isNaN(Date.parse(value)) ? value : '')

/** The old page's `category` (ai / public / corporate / civil) as a type. */
function legacyType(category: string): DirectoryType | '' {
  return ({ ai: 'agent', civil: 'legal', corporate: 'legal', public: 'super' } as Record<string, DirectoryType>)[category] ?? ''
}

/** The old page's `sortField` + `sortDir`. */
function legacySort(field: string, dir: string): DirectorySort | '' {
  if (field === 'name') {
    return dir === 'desc' ? 'za' : 'az'
  }
  if (field === 'birthdate') {
    return dir === 'asc' ? 'old' : 'new'
  }
  return ''
}

export function clampPerPage(value: number): number {
  return PER_PAGE_OPTIONS.includes(value) ? value : PER_PAGE_OPTIONS[0]
}

export function parseDirectoryQuery(input: Input, defaults: DirectoryDefaults = {}): DirectoryQuery {
  const registrar = read(input, 'registrar').toLowerCase()
  const jurRaw = read(input, 'jur') || (registrar && registrar !== 'any' ? registrar : '')
  const page = Number.parseInt(read(input, 'page'), 10)
  return {
    network: NETWORKS.find((n) => n === read(input, 'network')),
    q: read(input, 'q').slice(0, 200),
    type: pick(read(input, 'type') || legacyType(read(input, 'category')), TYPES, defaults.type ?? 'all'),
    jur: jurRaw ? list(jurRaw.toLowerCase()) : (defaults.jur ?? []),
    form: list(read(input, 'form'))
      .map((v) => (v.length === 4 || /^eidf-/i.test(v) ? v.toUpperCase() : v))
      .filter(isFormValue),
    chain: list(read(input, 'chain')).filter((v) => CHAIN_VALUE.test(v)).map(Number),
    reviews: pick(read(input, 'reviews'), REVIEWS, 'any'),
    from: validDay(read(input, 'from')),
    to: validDay(read(input, 'to')),
    sort: pick(
      read(input, 'sort') || legacySort(read(input, 'sortField'), read(input, 'sortDir')),
      SORTS,
      defaults.sort ?? 'recent',
    ),
    page: clampPage(Number.isFinite(page) ? page : 0),
    limit: clampPerPage(Number.parseInt(read(input, 'limit'), 10) || (defaults.limit ?? PER_PAGE_OPTIONS[0])),
  }
}

export function serializeDirectoryQuery(query: DirectoryQuery, defaults: DirectoryDefaults = {}): string {
  const sp = new URLSearchParams()
  const set = (key: string, value: string, fallback = '') => value !== fallback && sp.set(key, value)
  set('network', query.network ?? '')
  set('q', query.q)
  set('type', query.type, defaults.type ?? 'all')
  set('jur', query.jur.join(','), (defaults.jur ?? []).join(','))
  set('form', query.form.join(','))
  set('chain', query.chain.join(','))
  set('reviews', query.reviews, 'any')
  set('from', query.from)
  set('to', query.to)
  set('sort', query.sort, defaults.sort ?? 'recent')
  set('limit', String(query.limit), String(defaults.limit ?? PER_PAGE_OPTIONS[0]))
  set('page', String(query.page), '0')
  return sp.toString()
}

/** A filter change starts again at the first page; paging keeps the filters. */
export function patchDirectoryQuery(query: DirectoryQuery, patch: Partial<DirectoryQuery>): DirectoryQuery {
  return { ...query, page: 0, ...patch }
}

export const hasActiveFilters = (query: DirectoryQuery) =>
  query.type !== 'all' ||
  query.jur.length > 0 ||
  query.form.length > 0 ||
  query.chain.length > 0 ||
  query.reviews !== 'any' ||
  Boolean(query.from || query.to || query.q)

/**
 * Sort → the list pipeline's field and direction. Search ranks by relevance unless sorted by name.
 * Recently added is newest record first (`_id`), so new GLEIF imports and formations lead the list.
 */
export function sortOf(
  sort: DirectorySort,
  ranked = false,
): { sortField: '_id' | 'birthdate' | 'name' | typeof RANKED_SORT_FIELD; sortDir: 'asc' | 'desc' } {
  // A ranked list's default order is best rated first; the column sorts still apply.
  if (ranked && sort === 'recent') {
    return { sortField: RANKED_SORT_FIELD, sortDir: 'desc' }
  }
  if (sort === 'recent') {
    return { sortField: '_id', sortDir: 'desc' }
  }
  return {
    sortField: sort === 'az' || sort === 'za' ? 'name' : 'birthdate',
    sortDir: sort === 'old' || sort === 'az' ? 'asc' : 'desc',
  }
}

const variantsOf = (registrars: string[]) => [...new Set(registrars.flatMap(registrarEqualityVariants))]

/** The registrar constraint of the type and the jurisdictions, or null for none. A chain filter is agents only. */
function registrarClause(query: DirectoryQuery): Record<string, unknown> | null {
  if (query.jur.length) {
    const kept = query.jur.filter((j) => query.type === 'all' || kindOfRegistrar(j) === query.type)
    return { registrar: { $in: variantsOf(kept) } }
  }
  switch (query.type) {
    case 'agent':
      return { registrar: { $in: AGENT_REGISTRARS } }
    case 'all':
      return query.chain.length ? { registrar: { $in: AGENT_REGISTRARS } } : null
    case 'super':
      return { registrar: { $in: [...SUPER_REGISTRARS, null] } }
    case 'dao':
      return { registrar: { $in: DAO_REGISTRARS } }
    case 'legal':
      return { registrar: { $nin: [...AGENT_REGISTRARS, ...DAO_REGISTRARS, ...SUPER_REGISTRARS, null] } }
    default:
      return null
  }
}

/** Legal form: ELF codes, DAO forms (`EIDF-`), or the Agent Entity / Agent 8004 / Super Entity / DAO forms (a registrar set). */
function formClause(form: string[]): Record<string, unknown> | null {
  if (!form.length) {
    return null
  }
  const ors: Record<string, unknown>[] = []
  if (form.includes('agent')) {
    // Anguilla's GLEIF companies share the `ai` registrar; only they carry an ELF code.
    ors.push({ registrar: 'ai', legalentity__lei__elf: { $exists: false } })
  }
  if (form.includes('erc8004')) {
    ors.push({ registrar: IMPORTED_AGENT_REGISTRAR })
  }
  if (form.includes('super')) {
    ors.push({ registrar: { $in: [...SUPER_REGISTRARS, null] } })
  }
  if (form.includes('dao')) {
    ors.push({ registrar: { $in: DAO_REGISTRARS } })
  }
  const codes = form.filter((f) => !(f in KIND_FORMS))
  const daoCodes = codes.filter((f) => f.startsWith('EIDF-'))
  if (daoCodes.length) {
    // Through the registrar, so a DAO form list can walk the registrar index (directoryHint).
    ors.push({ registrar: { $in: DAO_REGISTRARS }, legalentity__lei__elf: { $in: daoCodes } })
  }
  const elfCodes = codes.filter((f) => !f.startsWith('EIDF-'))
  if (elfCodes.length) {
    ors.push({ legalentity__lei__elf: { $in: elfCodes } })
  }
  return ors.length === 1 ? ors[0] : { $or: ors }
}

/**
 * Agents of the selected chains. The importer stores `erc8004__chainId` as a number, records written
 * through Entity.ID as a string (text records), so both spellings are named; the unique index
 * `erc8004_chain_agent_unique` serves the `$in`.
 */
function chainClause(chain: number[]): Record<string, unknown> | null {
  return chain.length ? { erc8004__chainId: { $in: chain.flatMap(chainIdVariants) } } : null
}

/** Reviews: only ranked agents (8004-sync's partial `erc8004_ranked_top` index holds just those), or no flagged record. */
function reviewsClause(reviews: DirectoryReviews): Record<string, unknown> | null {
  if (reviews === 'ranked') {
    return { 'erc8004__reputation.trust.ranked': true }
  }
  return reviews === 'unflagged' ? { 'erc8004__reputation.trust.concentrated': { $ne: true } } : null
}

const nextDay = (day: string) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10)

/** `birthdate` is an ISO string on some records and a Date on others; match both. */
function formedClause(from: string, to: string): Record<string, unknown> | null {
  if (!from && !to) {
    return null
  }
  const str: Record<string, string> = {}
  const date: Record<string, Date> = {}
  if (from) {
    str.$gte = from
    date.$gte = new Date(from)
  }
  if (to) {
    str.$lt = nextDay(to)
    date.$lt = new Date(nextDay(to))
  }
  return { $or: [{ birthdate: str }, { birthdate: date }] }
}

// Oldest first skips undated records and the registries' 0001-01-01 / 1600-01-01 placeholder dates.
const OLDEST_FLOOR = '1600-01-02'

/** Only agents: hidden agents stay out, as on the old page. */
export const agentsOnly = (query: DirectoryQuery) =>
  query.type === 'agent' ||
  query.chain.length > 0 ||
  query.reviews === 'ranked' ||
  (query.form.length > 0 && query.form.every((f) => f === 'agent' || f === 'erc8004')) ||
  (query.jur.length > 0 && query.jur.every((j) => kindOfRegistrar(j) === 'agent'))

/** The $match for the query's filters (search is applied by the pipeline). */
export function buildDirectoryMatch(query: DirectoryQuery): Record<string, unknown> {
  const clauses = [
    registrarClause(query),
    chainClause(query.chain),
    reviewsClause(query.reviews),
    formClause(query.form),
    formedClause(query.from || (query.sort === 'old' ? OLDEST_FLOOR : ''), query.to),
    agentsOnly(query) ? { v3k__hidden: { $ne: true } } : null,
  ].filter((c): c is Record<string, unknown> => c !== null)
  if (clauses.length === 0) {
    return {}
  }
  return clauses.length === 1 ? clauses[0] : { $and: clauses }
}

/** The unfiltered list, whose first pages show the nightly mix (facets.featured) instead of the newest records. */
export const isFeaturedView = (query: DirectoryQuery): boolean =>
  query.sort === 'recent' &&
  query.limit === PER_PAGE_OPTIONS[0] &&
  query.type === 'all' &&
  query.reviews === 'any' &&
  !effectiveSearchQuery(query.q) &&
  !query.jur.length &&
  !query.form.length &&
  !query.chain.length &&
  !query.from &&
  !query.to

/** Only a registrar filter: `countDocuments` walks the registrar index and is cheap enough to run live. */
export function isRegistrarOnlyQuery(query: DirectoryQuery): boolean {
  return (
    !effectiveSearchQuery(query.q) &&
    !query.form.length &&
    !query.from &&
    !query.to &&
    query.reviews === 'any' &&
    query.sort !== 'old' &&
    !agentsOnly(query) &&
    (query.type !== 'all' || query.jur.length > 0)
  )
}

/** Only DAOs, without search or chain: a few hundred records, read through the registrar index. */
export function isDaoOnlyQuery(query: DirectoryQuery): boolean {
  if (effectiveSearchQuery(query.q) || query.chain.length) {
    return false
  }
  if (query.type === 'dao') {
    return true
  }
  if (query.type !== 'all') {
    return false
  }
  if (query.form.length) {
    return !query.jur.length && query.form.every((f) => f === 'dao' || f.startsWith('EIDF-'))
  }
  return query.jur.length > 0 && query.jur.every((j) => kindOfRegistrar(j) === 'dao')
}

/**
 * The result total from the nightly facet counts, when the query is a single facet (or a type plus
 * jurisdictions); null when the counts can't say (search, dates, or filters across facets).
 */
export function facetEstimate(query: DirectoryQuery, facets: DirectoryFacets | null): number | null {
  if (!facets || effectiveSearchQuery(query.q) || query.from || query.to || query.sort === 'old' || query.reviews !== 'any') {
    return null
  }
  const sum = (rows: { v: string; n: number }[], keep: (v: string) => boolean) =>
    rows.reduce((total, row) => total + (keep(row.v) ? row.n : 0), 0)
  if (query.form.length) {
    if (query.jur.length || query.chain.length || query.type !== 'all') {
      return null
    }
    // The `dao` row already counts every DAO form.
    return sum(facets.form, (v) => query.form.includes(v) && !(query.form.includes('dao') && v.startsWith('EIDF-')))
  }
  if (query.chain.length) {
    // The chain facet counts agents only, so it answers for All and Agent Entity alike.
    if (query.jur.length || (query.type !== 'all' && query.type !== 'agent')) {
      return null
    }
    const wanted = query.chain.map(String)
    return sum(facets.chain, (v) => wanted.includes(v))
  }
  if (query.jur.length) {
    return sum(facets.registrar, (v) => query.jur.includes(v) && (query.type === 'all' || kindOfRegistrar(v) === query.type))
  }
  return query.type === 'all' ? facets.total : (facets.types[query.type] ?? null)
}

/**
 * Pages the pager offers, never past MAX_PAGE_INDEX. Unknown totals ("many") open the next page
 * only while the current one is full.
 */
export function pageCountOf(total: null | number, limit: number, page: number, rowsOnPage: number): number {
  const known = total === null ? (rowsOnPage === limit ? page + 2 : page + 1) : Math.ceil(total / limit)
  return Math.max(1, Math.min(known, MAX_PAGE_INDEX + 1))
}

/** 1-based page buttons around `current` (1-based): 1 … p-1 p p+1 … last; 0 marks a gap. */
export function pageWindow(current: number, count: number): number[] {
  const pages = [...new Set([1, count, current, current + 1, current - 1])]
    .filter((p) => p >= 1 && p <= count)
    .sort((a, b) => a - b)
  return pages.flatMap((p, i) => (i > 0 && p - pages[i - 1] > 1 ? [0, p] : [p]))
}
