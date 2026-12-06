/** Max page index (0-based). Pages 0..39 → 40 pages. */
export const MAX_PAGE_INDEX = 39

export const LIST_AGGREGATE_MAX_MS = 5000
export const SEARCH_AGGREGATE_MAX_MS = 8000
export const COUNT_DOCUMENTS_MAX_MS = 2000
export const IDENTIFIER_FIND_MAX_MS = 3000

export const LEI_REGEX = /^[A-Z0-9]{18}\d{2}$/i
export const ENTITY_ID_REGEX = /\.entity\.id$/i

const SAFE_SORT = /^\w+$/

const PUBLIC_REGISTRAR_VARIANTS = ['public', 'PUBLIC']
const AI_REGISTRAR_VARIANTS = ['ai', 'AI']
const CORPORATE_EXCLUDED_REGISTRARS = [...AI_REGISTRAR_VARIANTS, ...PUBLIC_REGISTRAR_VARIANTS, 'dao', 'DAO']
const CORPORATE_EXCLUDED_REGISTRAR_LOWERS = new Set(['ai', 'dao', 'public'])

const EXTRA_MATCH_ALLOWLIST = new Set(['jurisdiction', 'status', 'type'])

export class SearchUnavailableError extends Error {
  readonly code = 'search_unavailable'

  constructor(message = 'search_unavailable') {
    super(message)
    this.name = 'SearchUnavailableError'
  }
}

export interface EntitiesListQueryParams {
  registrar?: string
  page?: number
  nameSubstring?: string
  sortField?: string
  sortDir?: 'asc' | 'desc'
  limit?: number
  category?: string
  extraMatch?: Record<string, unknown>
  fields?: string[]
}

export interface NormalizedListParams {
  registrar: string
  page: number
  nameSubstring: string
  sortField: string
  sortDir: 'asc' | 'desc'
  limit: number
  category?: string
  extraMatch: Record<string, unknown>
  fields?: string[]
  hasSearch: boolean
  useRelevanceSort: boolean
  baseMatch: Record<string, unknown>
  skip: number
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Known registrar token → equality $in variants (uses registrar_-1). */
export function registrarEqualityVariants(value: string): string[] {
  const trimmed = value.trim()
  const lower = trimmed.toLowerCase()
  if (lower === 'ai') {
    return [...AI_REGISTRAR_VARIANTS]
  }
  if (lower === 'public') {
    return [...PUBLIC_REGISTRAR_VARIANTS]
  }
  const upper = trimmed.toUpperCase()
  if (lower === upper) {
    return [trimmed]
  }
  return [lower, upper]
}

export function buildRegistrarFilter(
  registrar: string,
  category?: string,
  opts?: { skipPublicExclusionForAny?: boolean },
): Record<string, unknown> {
  const normalized = (registrar || 'any').trim()
  const lowerRegistrar = normalized.toLowerCase()

  if (category === 'corporate') {
    const corporateDefault = { registrar: { $nin: [...CORPORATE_EXCLUDED_REGISTRARS] } }
    if (!normalized || lowerRegistrar === 'any') {
      return corporateDefault
    }

    const requested = normalized.includes(',')
      ? normalized.split(',').map((v) => v.trim()).filter(Boolean)
      : [normalized]
    const allowed = requested.filter(
      (v) => !CORPORATE_EXCLUDED_REGISTRAR_LOWERS.has(v.trim().toLowerCase()),
    )
    if (allowed.length === 0) {
      // Leftover ai/public only is treated as 'any' (see resolveDirectoryFetchParams).
      return corporateDefault
    }

    const variants = [...new Set(allowed.flatMap((v) => registrarEqualityVariants(v)))]
    return { registrar: { $in: variants } }
  }

  if (!normalized || lowerRegistrar === 'any') {
    if (opts?.skipPublicExclusionForAny) {
      return {}
    }
    return { registrar: { $nin: [...PUBLIC_REGISTRAR_VARIANTS] } }
  }

  if (normalized.includes(',')) {
    const values = normalized
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
    const variants = [...new Set(values.flatMap((v) => registrarEqualityVariants(v)))]
    return { registrar: { $in: variants } }
  }

  return { registrar: { $in: registrarEqualityVariants(normalized) } }
}

const WALLET_ADDRESS = /^0x[0-9a-fA-F]{40}$/
const WALLET_FILTER_KEYS = new Set(['owner', 'partners.wallet__address', 'partners.walletaddress'])

/** A caller's `$or`, checked, with the wallets and member emails it looks up. */
export interface ClientOr {
  clauses: Record<string, unknown>[]
  emails: string[]
  wallets: string[]
}

function onlyEntry(value: unknown): [string, unknown] | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  const entries = Object.entries(value)
  return entries.length === 1 ? entries[0] : null
}

/** A string or `{ $in: [up to 10 strings] }`, as the strings it matches. */
function matchedStrings(value: unknown): string[] | null {
  if (typeof value === 'string') {
    return [value]
  }
  const entry = onlyEntry(value)
  const list = entry?.[0] === '$in' ? entry[1] : null
  if (!Array.isArray(list) || list.length === 0 || list.length > 10) {
    return null
  }
  return list.every((v) => typeof v === 'string') ? list : null
}

/**
 * Check a caller's `$or` (JSON) before it reaches `$match`. Only owner or member wallet
 * lookups pass, plus member email lookups the route must tie to the signed-in user; any
 * other field or operator returns null. The raw `$or` let anyone filter on private fields.
 */
export function parseClientOr(raw: string): ClientOr | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 10) {
    return null
  }
  const emails: string[] = []
  const wallets: string[] = []
  for (const clause of parsed) {
    let entry = onlyEntry(clause)
    if (entry?.[0] === 'partners') {
      const elemMatch = onlyEntry(entry[1])
      const inner = elemMatch?.[0] === '$elemMatch' ? onlyEntry(elemMatch[1]) : null
      entry = inner ? [`partners.${inner[0]}`, inner[1]] : null
    }
    const values = entry ? matchedStrings(entry[1]) : null
    if (!entry || !values) {
      return null
    }
    if (entry[0] === 'partners.email') {
      emails.push(...values)
    } else if (WALLET_FILTER_KEYS.has(entry[0]) && values.every((v) => WALLET_ADDRESS.test(v))) {
      wallets.push(...values)
    } else {
      return null
    }
  }
  return { clauses: parsed as Record<string, unknown>[], emails, wallets }
}

export function buildBaseMatch(
  registrar: string,
  category?: string,
  extraMatch: Record<string, unknown> = {},
): Record<string, unknown> {
  const andClauses: Record<string, unknown>[] = []

  const clientOr = extraMatch.$or
  const hasClientOr = Array.isArray(clientOr) && clientOr.length > 0

  const registrarFilter = buildRegistrarFilter(registrar, category, {
    skipPublicExclusionForAny: hasClientOr,
  })
  if (Object.keys(registrarFilter).length > 0) {
    andClauses.push(registrarFilter)
  }

  const paramsFilter: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(extraMatch)) {
    if (k === '$or' || k === 'category') {
      continue
    }
    if (!EXTRA_MATCH_ALLOWLIST.has(k)) {
      continue
    }
    if (typeof v === 'string' && v.length > 0) {
      paramsFilter[k] = v
    } else if (v !== undefined && v !== null && typeof v !== 'string') {
      paramsFilter[k] = v
    }
  }
  if (Object.keys(paramsFilter).length > 0) {
    andClauses.push(paramsFilter)
  }

  if (registrar.toLowerCase() === 'ai') {
    andClauses.push({
      $or: [{ v3k__hidden: false }, { v3k__hidden: { $exists: false } }],
    })
  }
  if (hasClientOr) {
    andClauses.push({ $or: clientOr })
  }

  if (andClauses.length === 0) {
    return {}
  }
  if (andClauses.length === 1) {
    return andClauses[0]
  }
  return { $and: andClauses }
}

export function mapSortField(rawSortField: string): string {
  if (!SAFE_SORT.test(rawSortField)) {
    return 'birthdate'
  }
  if (rawSortField === 'creationdate') {
    return 'birthdate'
  }
  return rawSortField
}

export function clampPage(page: number): number {
  const n = Number(page)
  if (!Number.isFinite(n) || n < 0) {
    return 0
  }
  return Math.min(Math.floor(n), MAX_PAGE_INDEX)
}

export function clampLimit(rawLimit: number): number {
  return Math.min(Math.max(Number(rawLimit) || 25, 1), 200)
}

export function isLeiQuery(q: string): boolean {
  return LEI_REGEX.test(q.trim())
}

export function isEntityIdQuery(q: string): boolean {
  return ENTITY_ID_REGEX.test(q.trim())
}

/** Search uses relevance unless the user explicitly sorts by name. */
export function useRelevanceSortForSearch(sortField: string): boolean {
  return sortField !== 'name'
}

export function buildSearchCompound(query: string): Record<string, unknown> {
  const q = query.trim()
  return {
    must: [
      {
        text: {
          query: q,
          path: ['name', 'keywords', 'description'],
        },
      },
    ],
    should: [
      {
        phrase: {
          query: q,
          path: 'name',
          score: { boost: { value: 5 } },
        },
      },
    ],
  }
}

export function buildSearchMetaStage(query: string): Record<string, unknown> {
  return {
    $searchMeta: {
      index: 'default',
      compound: buildSearchCompound(query),
      count: { type: 'lowerBound', threshold: 1000 },
    },
  }
}

function browseSortStage(sortField: string, sortDir: 'asc' | 'desc'): Record<string, number> {
  const sortDirection = sortDir === 'asc' ? 1 : -1
  // No _id tiebreak: {field, _id} can't use the single-field birthdate/name indexes, and on mainnet
  // (3.6M records) that blocking sort exceeds maxTimeMS. Index order already makes ties stable.
  return { [sortField]: sortDirection }
}

function projectStage(fields?: string[]): Record<string, unknown>[] {
  if (!fields || fields.length === 0) {
    return []
  }
  return [{ $project: { _id: 0, ...Object.fromEntries(fields.map((f) => [f, 1])) } }]
}

export interface ListPipelineResult {
  pipeline: Record<string, unknown>[]
  maxTimeMS: number
}

export function buildBrowsePipeline(
  baseMatch: Record<string, unknown>,
  sortField: string,
  sortDir: 'asc' | 'desc',
  skip: number,
  limit: number,
  fields?: string[],
): ListPipelineResult {
  const pipeline: Record<string, unknown>[] = [
    { $match: baseMatch },
    { $sort: browseSortStage(sortField, sortDir) },
    { $skip: skip },
    { $limit: limit },
    ...projectStage(fields),
  ]
  return { pipeline, maxTimeMS: LIST_AGGREGATE_MAX_MS }
}

export function buildSearchRelevancePipeline(
  query: string,
  baseMatch: Record<string, unknown>,
  skip: number,
  limit: number,
  fields?: string[],
): ListPipelineResult {
  const pipeline: Record<string, unknown>[] = [
    {
      $search: {
        index: 'default',
        compound: buildSearchCompound(query),
      },
    },
    { $match: baseMatch },
    // $search already returns best score first. A $sort here would read every match before the
    // first page: "AI" matches over 1M agents, and that sort times out (search unavailable).
    { $skip: skip },
    { $limit: limit },
    ...projectStage(fields),
  ]
  return { pipeline, maxTimeMS: SEARCH_AGGREGATE_MAX_MS }
}

export function buildSearchNameSortPipeline(
  query: string,
  baseMatch: Record<string, unknown>,
  sortDir: 'asc' | 'desc',
  skip: number,
  limit: number,
  fields?: string[],
): ListPipelineResult {
  const sortDirection = sortDir === 'asc' ? 1 : -1
  const pipeline: Record<string, unknown>[] = [
    {
      $search: {
        index: 'default',
        compound: buildSearchCompound(query),
      },
    },
    { $match: baseMatch },
    { $sort: { name: sortDirection, _id: sortDirection } },
    { $skip: skip },
    { $limit: limit },
    ...projectStage(fields),
  ]
  return { pipeline, maxTimeMS: SEARCH_AGGREGATE_MAX_MS }
}

export function buildEntitiesListQuery(params: EntitiesListQueryParams): {
  normalized: NormalizedListParams
  list: ListPipelineResult
  searchMetaStage: Record<string, unknown> | null
  identifierQueries: { kind: 'lei' | 'entityid'; filter: Record<string, unknown> }[]
} {
  const registrar = params.registrar ?? 'any'
  const page = clampPage(params.page ?? 0)
  const nameSubstring = (params.nameSubstring ?? '').trim()
  const rawSort = params.sortField ?? 'birthdate'
  const mappedSort = mapSortField(SAFE_SORT.test(rawSort) ? rawSort : 'birthdate')
  const sortDir = params.sortDir === 'asc' ? 'asc' : 'desc'
  const limit = clampLimit(params.limit ?? 25)
  const extraMatch = params.extraMatch ?? {}
  const hasSearch = Boolean(nameSubstring)
  const sortField = hasSearch && useRelevanceSortForSearch(mappedSort) ? 'relevance' : mappedSort
  const useRelevanceSort = hasSearch && sortField === 'relevance'
  const baseMatch = buildBaseMatch(registrar, params.category, extraMatch)
  const skip = limit * page

  const identifierQueries: { kind: 'lei' | 'entityid'; filter: Record<string, unknown> }[] = []
  if (hasSearch) {
    if (isLeiQuery(nameSubstring)) {
      identifierQueries.push({
        kind: 'lei',
        filter: { legalentity__lei: nameSubstring.toUpperCase() },
      })
    }
    if (isEntityIdQuery(nameSubstring)) {
      identifierQueries.push({
        kind: 'entityid',
        filter: { entityid: nameSubstring.toLowerCase() },
      })
    }
  }

  let list: ListPipelineResult
  if (!hasSearch) {
    list = buildBrowsePipeline(baseMatch, mappedSort, sortDir, skip, limit, params.fields)
  } else if (useRelevanceSort) {
    list = buildSearchRelevancePipeline(nameSubstring, baseMatch, skip, limit, params.fields)
  } else {
    list = buildSearchNameSortPipeline(
      nameSubstring,
      baseMatch,
      sortDir,
      skip,
      limit,
      params.fields,
    )
  }

  const searchMetaStage = hasSearch ? buildSearchMetaStage(nameSubstring) : null

  return {
    normalized: {
      registrar,
      page,
      nameSubstring,
      sortField,
      sortDir,
      limit,
      category: params.category,
      extraMatch,
      fields: params.fields,
      hasSearch,
      useRelevanceSort,
      baseMatch,
      skip,
    },
    list,
    searchMetaStage,
    identifierQueries,
  }
}

export function isEmptyMatch(match: Record<string, unknown>): boolean {
  return Object.keys(match).length === 0
}

export function identifierHitKey(row: Record<string, unknown>): string {
  const id = row.entityid
  if (typeof id === 'string') {
    return id.toLowerCase()
  }
  const oid = row._id
  if (oid == null) {
    return ''
  }
  if (typeof oid === 'string' || typeof oid === 'number') {
    return String(oid)
  }
  return ''
}

/** Unique fast-path rows (same dedupe key as mergeIdentifierHits). */
export function countDedupedIdentifierHits(rows: Record<string, unknown>[]): number {
  const seen = new Set<string>()
  let count = 0
  for (const row of rows) {
    const k = identifierHitKey(row)
    if (k && seen.has(k)) {
      continue
    }
    if (k) {
      seen.add(k)
    }
    count += 1
  }
  return count
}

export function mergeIdentifierHits(
  fastPath: Record<string, unknown>[],
  pageRows: Record<string, unknown>[],
  limit: number,
): Record<string, unknown>[] {
  const seen = new Set<string>()
  const key = identifierHitKey

  const merged: Record<string, unknown>[] = []
  for (const row of fastPath) {
    const k = key(row)
    if (k && seen.has(k)) {
      continue
    }
    if (k) {
      seen.add(k)
    }
    merged.push(row)
  }
  for (const row of pageRows) {
    const k = key(row)
    if (k && seen.has(k)) {
      continue
    }
    if (k) {
      seen.add(k)
    }
    merged.push(row)
    if (merged.length >= limit) {
      break
    }
  }
  return merged.slice(0, limit)
}

export { escapeRegex }
