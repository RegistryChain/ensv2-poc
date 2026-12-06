import type mongoose from 'mongoose'
import { getAddress, isAddress } from 'viem'

import type { RANKED_SORT_FIELD } from './directory/query'
import {
  buildBrowsePipeline,
  buildEntitiesListQuery,
  buildSearchMetaStage,
  buildSearchNameSortPipeline,
  buildSearchRelevancePipeline,
  countDedupedIdentifierHits,
  COUNT_DOCUMENTS_MAX_MS,
  IDENTIFIER_FIND_MAX_MS,
  isEmptyMatch,
  mergeIdentifierHits,
  SEARCH_AGGREGATE_MAX_MS,
  SearchUnavailableError,
  useRelevanceSortForSearch,
} from './buildEntitiesListQuery'
import { getSharedMongoConnection } from './mongo/client'

// The directory's read path of demo-ui's src/utilities/resolverDb.ts; reads only, never writes.
const ENTITY_COLLECTION = process.env.RESOLVER_COLLECTION || 'entityresolverrecords'

export { SearchUnavailableError } from './buildEntitiesListQuery'

function isMongoUnavailableError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false
  }
  const code = (err as { code?: number }).code
  if (code === 50 || code === 6 || code === 89) {
    return true
  }
  const name = err.name
  if (name === 'MongoServerSelectionError' || name === 'MongoNetworkTimeoutError') {
    return true
  }
  const msg = err.message.toLowerCase()
  return msg.includes('timed out') || msg.includes('maxtimems')
}

async function runAggregateList(
  collection: mongoose.mongo.Collection,
  pipeline: Record<string, unknown>[],
  maxTimeMS: number,
  hint?: Record<string, number>,
): Promise<Record<string, unknown>[]> {
  try {
    return await collection.aggregate(pipeline, hint ? { hint, maxTimeMS } : { maxTimeMS }).toArray()
  } catch (err) {
    if (isMongoUnavailableError(err)) {
      throw new SearchUnavailableError()
    }
    const msg = err instanceof Error ? err.message : String(err)
    if (pipeline.some((stage) => '$search' in stage || '$searchMeta' in stage)) {
      throw new SearchUnavailableError(msg)
    }
    throw err
  }
}

async function fetchIdentifierFastPath(
  collection: mongoose.mongo.Collection,
  identifierQueries: { kind: 'lei' | 'entityid'; filter: Record<string, unknown> }[],
): Promise<Record<string, unknown>[]> {
  const hits: Record<string, unknown>[] = []
  for (const { filter } of identifierQueries) {
    try {
      const doc = await collection.findOne(filter, {
        maxTimeMS: IDENTIFIER_FIND_MAX_MS,
      })
      if (doc) {
        hits.push(doc as Record<string, unknown>)
      }
    } catch (err) {
      if (isMongoUnavailableError(err)) {
        continue
      }
      throw err
    }
  }
  return hits
}

async function resolveTotalCount(
  collection: mongoose.mongo.Collection,
  baseMatch: Record<string, unknown>,
  hasSearch: boolean,
  searchMetaStage: Record<string, unknown> | null,
): Promise<{ totalCount: number; totalIsLowerBound: boolean }> {
  if (hasSearch && searchMetaStage) {
    try {
      const metaRows = await collection
        .aggregate([searchMetaStage], { maxTimeMS: SEARCH_AGGREGATE_MAX_MS })
        .toArray()
      const count = metaRows[0]?.count as { lowerBound?: number } | undefined
      const lowerBound = count?.lowerBound
      return {
        totalCount: typeof lowerBound === 'number' ? lowerBound : 0,
        totalIsLowerBound: true,
      }
    } catch (err) {
      if (isMongoUnavailableError(err)) {
        throw new SearchUnavailableError()
      }
      throw new SearchUnavailableError(err instanceof Error ? err.message : 'search failed')
    }
  }

  if (isEmptyMatch(baseMatch)) {
    try {
      const total = await collection.estimatedDocumentCount()
      return { totalCount: total, totalIsLowerBound: false }
    } catch (err) {
      if (isMongoUnavailableError(err)) {
        throw new SearchUnavailableError()
      }
      throw err
    }
  }

  try {
    const total = await collection.countDocuments(baseMatch, {
      maxTimeMS: COUNT_DOCUMENTS_MAX_MS,
    })
    return { totalCount: total, totalIsLowerBound: false }
  } catch (err) {
    if (isMongoUnavailableError(err)) {
      return { totalCount: 1000, totalIsLowerBound: true }
    }
    throw err
  }
}

export interface DirectoryListDirectParams {
  /** The network's resolver DB (see `directoryDbUri`). */
  uri: string
  match: Record<string, unknown>
  nameSubstring: string
  sortField: '_id' | 'birthdate' | 'name' | typeof RANKED_SORT_FIELD
  sortDir: 'asc' | 'desc'
  page: number
  limit: number
  fields: string[]
  /** Count the match live (only for registrar-only matches, which the registrar index answers). */
  countLive: boolean
  /** Index to force for the browse list; must exist in that network's DB. */
  hint?: Record<string, number>
}

export interface DirectoryListDirectResult {
  data: Record<string, unknown>[]
  /** Null when not counted (or the count timed out): the caller falls back to facet counts. */
  totalCount: null | number
  totalIsLowerBound: boolean
}

/**
 * One page of the directory from a network's resolver DB: the browse or search pipeline of
 * `buildEntitiesListQuery` on a caller-built match, with the LEI / Entity ID fast path on page 0.
 * Never counts a full collection: browse counts only when `countLive`, search uses $searchMeta.
 */
export async function fetchDirectoryListDirect(
  params: DirectoryListDirectParams,
): Promise<DirectoryListDirectResult> {
  const { match, nameSubstring, sortField, sortDir, page, limit, fields } = params
  const collection = (await getSharedMongoConnection(params.uri)).collection(ENTITY_COLLECTION)
  const skip = page * limit
  const hasSearch = Boolean(nameSubstring)

  const list = !hasSearch
    ? buildBrowsePipeline(match, sortField, sortDir, skip, limit, fields)
    : useRelevanceSortForSearch(sortField)
      ? buildSearchRelevancePipeline(nameSubstring, match, skip, limit, fields)
      : buildSearchNameSortPipeline(nameSubstring, match, sortDir, skip, limit, fields)

  const identifierQueries = buildEntitiesListQuery({ nameSubstring }).identifierQueries
  const count = async (): Promise<Pick<DirectoryListDirectResult, 'totalCount' | 'totalIsLowerBound'>> => {
    if (hasSearch) {
      return resolveTotalCount(collection, match, true, buildSearchMetaStage(nameSubstring))
    }
    if (isEmptyMatch(match)) {
      return resolveTotalCount(collection, match, false, null)
    }
    if (!params.countLive) {
      return { totalCount: null, totalIsLowerBound: false }
    }
    try {
      const total = await collection.countDocuments(match, { maxTimeMS: COUNT_DOCUMENTS_MAX_MS })
      return { totalCount: total, totalIsLowerBound: false }
    } catch (err) {
      if (isMongoUnavailableError(err)) {
        return { totalCount: null, totalIsLowerBound: false }
      }
      throw err
    }
  }

  const [listRows, counted, fastPathRows] = await Promise.all([
    runAggregateList(collection, list.pipeline, list.maxTimeMS, hasSearch ? undefined : params.hint),
    count(),
    page === 0 && identifierQueries.length > 0
      ? fetchIdentifierFastPath(collection, identifierQueries)
      : Promise.resolve([]),
  ])

  if (fastPathRows.length === 0) {
    return { data: listRows, ...counted }
  }
  return {
    data: mergeIdentifierHits(fastPathRows, listRows, limit),
    totalCount: Math.max(counted.totalCount ?? 0, countDedupedIdentifierHits(fastPathRows)),
    totalIsLowerBound: counted.totalIsLowerBound,
  }
}

/**
 * A wallet as the resolver DB may store it: as given, lower case and checksummed
 * (demo-ui's `listLiveEntitiesOwnedBy` matches owners the same way).
 */
export function ownerVariants(wallet: string): string[] {
  const owners = new Set([wallet, wallet.toLowerCase()])
  if (isAddress(wallet, { strict: false })) {
    owners.add(getAddress(wallet))
  }
  return [...owners]
}

/** One public record by Entity ID (lower case), with the owner wallet; null when absent. */
export async function fetchRecordByEntityId(
  uri: string,
  entityid: string,
  fields: string[],
): Promise<null | Record<string, unknown>> {
  const collection = (await getSharedMongoConnection(uri)).collection(ENTITY_COLLECTION)
  const projection = Object.fromEntries([...fields, 'owner'].map((f) => [f, 1]))
  return (await collection.findOne(
    { entityid },
    { maxTimeMS: IDENTIFIER_FIND_MAX_MS, projection },
  )) as null | Record<string, unknown>
}
