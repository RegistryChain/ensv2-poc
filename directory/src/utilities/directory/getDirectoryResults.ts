import { elfNameIn, loadGleifNames } from '@utilities/gleifNames'
import mongoose from 'mongoose'
import 'server-only'

import { fetchDirectoryListDirect, fetchRecordByEntityId, ownerVariants } from '@root/utilities/resolverDb'
import { isAddress } from 'viem'

import type { DirectoryFacets } from './facetDoc'
import { readDirectoryFacets } from './facets'
import { availableDirectoryNetworks, directoryDbUri, type DirectoryNetwork } from './network'
import { effectiveSearchQuery } from './params'
import {
  buildDirectoryMatch,
  type DirectoryQuery,
  facetEstimate,
  isDaoOnlyQuery,
  isFeaturedView,
  isRegistrarOnlyQuery,
  parseDirectoryQuery,
  RANKED_SORT_FIELD,
  sortOf,
} from './query'
import { DIRECTORY_ROW_FIELDS, type DirectoryRow, mapDirectoryRow } from './rows'

export type DirectoryMeta = {
  /** Networks with a configured DB, mainnet first; the switch hides the others. */
  networks: DirectoryNetwork[]
  network: DirectoryNetwork | null
  /** Null when the nightly doc is missing: counts are hidden, never shown as zero. */
  facets: DirectoryFacets | null
}

export type DirectoryResults =
  | {
      status: 'ok'
      rows: DirectoryRow[]
      /** Null: too costly to count live and not answerable from the facet counts ("many"). */
      totalCount: null | number
      totalIsLowerBound: boolean
    }
  | { status: 'unavailable' }

/** The requested network when configured, else the first configured one (mainnet first). */
export function pickNetwork(requested: DirectoryNetwork | undefined, networks: DirectoryNetwork[]): DirectoryNetwork | null {
  return requested && networks.includes(requested) ? requested : (networks[0] ?? null)
}

export async function getDirectoryMeta(requested?: DirectoryNetwork): Promise<DirectoryMeta> {
  const networks = availableDirectoryNetworks()
  const network = pickNetwork(requested, networks)
  const uri = network ? directoryDbUri(network) : undefined
  return { networks, network, facets: uri ? await readDirectoryFacets(uri) : null }
}

/**
 * Super Entity records are few among mainnet's records and mostly lack a birthdate, so the
 * planner's birthdate-index walk times out; the registrar index finds them in under a second.
 * DAOs are a few hundred records: any DAO-only list (type, DAO forms, the `dao` registrar) walks it too.
 * Agents are no longer small (2.26M on mainnet, 2026-11-25): through the registrar index every page
 * sorted them all in memory and timed out, while the planner's own plan lists them in about a second.
 * shortcut: mainnet only (Sepolia has no registrar index); revisit if a type grows past ~100k.
 * shortcut: agents sorted by formation date still time out on mainnet; needs an index such as
 * {registrar: 1, birthdate: -1}, added by whoever runs production's indexes.
 */
function isSmallTypeQuery(query: DirectoryQuery): boolean {
  return (
    (query.type === 'super' && query.jur.length === 0 && !query.form.length && !query.chain.length) ||
    isDaoOnlyQuery(query)
  )
}

/**
 * A chain filter walks an index that starts with the chain, in the page's sort order, so no sort
 * runs in memory (Base alone has 1.16M agents: 113 s sorting through the `(chainId, agentId)` index,
 * 10-30 ms through these). The first two are 8004-sync's partial agent indexes (`erc8004_chain_recent`,
 * `erc8004_chain_formed`, created by its migrate); by name it walks mainnet's `name` index.
 * Mainnet only, like the registrar hint: a hint naming an absent index fails the whole page.
 */
const CHAIN_HINTS: Record<SortField, Record<string, number>> = {
  _id: { erc8004__chainId: 1, _id: -1 },
  birthdate: { erc8004__chainId: 1, birthdate: -1 },
  name: { name: 1 },
  [RANKED_SORT_FIELD]: { [RANKED_SORT_FIELD]: -1 },
}

type SortField = ReturnType<typeof sortOf>['sortField']

export function directoryHint(
  query: DirectoryQuery,
  network: DirectoryNetwork | null,
  sortField: SortField,
): Record<string, number> | undefined {
  if (network !== 'mainnet') {
    return undefined
  }
  // Ranked agents are few: 8004-sync's partial `erc8004_ranked_top` index holds only them.
  if (query.reviews === 'ranked') {
    return { [RANKED_SORT_FIELD]: -1 }
  }
  if (query.chain.length) {
    return CHAIN_HINTS[sortField]
  }
  return isSmallTypeQuery(query) ? { registrar: -1 } : undefined
}

export async function getDirectoryResults(query: DirectoryQuery): Promise<DirectoryResults> {
  const network = pickNetwork(query.network, availableDirectoryNetworks())
  const uri = network ? directoryDbUri(network) : undefined
  if (!uri) {
    return { status: 'unavailable' }
  }
  // A Formed range sorted by _id scans the whole range (7s on mainnet); newest formed first is instant.
  const sort = sortOf(query.sort === 'recent' && (query.from || query.to) ? 'new' : query.sort, query.reviews === 'ranked')
  // demo-ui also reads KYC badges from Payload here; the ZK KYC of this POC will replace them.
  const fields = DIRECTORY_ROW_FIELDS
  try {
    const [facets, names] = await Promise.all([readDirectoryFacets(uri), loadGleifNames()])
    // Past the mixed pages the slice is empty and the newest records follow (their first rows skipped).
    // A doc from before record ids (entity IDs) fails the check and shows the newest records until the next run.
    const featured = isFeaturedView(query)
      ? (facets?.featured ?? []).slice(query.page * query.limit, (query.page + 1) * query.limit).filter((id) => /^[0-9a-f]{24}$/.test(id))
      : []
    const picked = featured.length
      ? await fetchDirectoryListDirect({
          uri,
          match: { _id: { $in: featured.map((id) => new mongoose.Types.ObjectId(id)) } },
          nameSubstring: '',
          sortField: '_id',
          sortDir: 'desc',
          page: 0,
          limit: featured.length,
          fields: [...fields, '_id'],
          countLive: false,
        })
      : null
    // A pick deleted since last night drops out; none left shows the newest records.
    const result = picked?.data.length
      ? { ...picked, data: [...picked.data].sort((a, b) => featured.indexOf(String(a._id)) - featured.indexOf(String(b._id))) }
      : await fetchDirectoryListDirect({
          uri,
          match: buildDirectoryMatch(query),
          nameSubstring: effectiveSearchQuery(query.q),
          ...sort,
          page: query.page,
          limit: query.limit,
          fields,
          // The ranked set is small and indexed, so it is counted live.
          countLive: isRegistrarOnlyQuery(query) || (query.reviews === 'ranked' && !effectiveSearchQuery(query.q)),
          hint: directoryHint(query, network, sort.sortField),
        })
    return {
      status: 'ok',
      rows: result.data.map((record) => mapDirectoryRow(record, elfNameIn(names))),
      // Prefer the nightly counts when they answer the query, so the total matches the type pills.
      totalCount: facetEstimate(query, facets) ?? result.totalCount,
      totalIsLowerBound: result.totalIsLowerBound,
    }
  } catch {
    return { status: 'unavailable' }
  }
}

/** The agents a wallet owns on a network, newest first (at most 100); the same rows as the list. */
export async function getOwnedAgents(wallet: string, requested?: DirectoryNetwork): Promise<DirectoryResults> {
  const network = pickNetwork(requested, availableDirectoryNetworks())
  const uri = network ? directoryDbUri(network) : undefined
  if (!uri || !isAddress(wallet, { strict: false })) {
    return { status: 'unavailable' }
  }
  try {
    const agents = buildDirectoryMatch(parseDirectoryQuery({ type: 'agent' }))
    const names = await loadGleifNames()
    // shortcut: one page of 100, no paging; page it when a wallet owns more agents than that.
    const result = await fetchDirectoryListDirect({
      uri,
      match: { $and: [agents, { owner: { $in: ownerVariants(wallet) } }] },
      nameSubstring: '',
      sortField: '_id',
      sortDir: 'desc',
      page: 0,
      limit: 100,
      fields: DIRECTORY_ROW_FIELDS,
      countLive: true,
    })
    return {
      status: 'ok',
      rows: result.data.map((record) => mapDirectoryRow(record, elfNameIn(names))),
      totalCount: result.totalCount,
      totalIsLowerBound: result.totalIsLowerBound,
    }
  } catch {
    return { status: 'unavailable' }
  }
}

export type DirectoryRecord = { network: DirectoryNetwork; row: DirectoryRow; owner: string }

/** One record's public row and owner wallet, from the first configured network that has it. */
export async function getDirectoryRecord(entityid: string, requested?: DirectoryNetwork): Promise<DirectoryRecord | null> {
  const networks = availableDirectoryNetworks()
  const first = pickNetwork(requested, networks)
  for (const network of first ? [first, ...networks.filter((n) => n !== first)] : []) {
    const record = await fetchRecordByEntityId(directoryDbUri(network)!, entityid.trim().toLowerCase(), DIRECTORY_ROW_FIELDS)
    if (record) {
      const names = await loadGleifNames()
      const owner = typeof record.owner === 'string' ? record.owner : ''
      return { network, row: mapDirectoryRow(record, elfNameIn(names)), owner }
    }
  }
  return null
}
