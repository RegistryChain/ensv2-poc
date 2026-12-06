import { getAddress, isAddress } from 'viem'

import { universeName } from './names'

/**
 * Reads agents from the public Entity.ID API (no key). This site keeps no database of its own:
 * every list, search and owner lookup is one call to it.
 */
const API = process.env.ENTITY_ID_API_URL || 'https://entity.id/api/entities'

// Only public fields are asked for, and only these leave the server.
const FIELDS = ['name', 'entityid', 'owner', 'erc8004__chainId', 'erc8004__agentId', 'avatar', 'image', 'description']

export const PAGE_SIZE = 24

export type Agent = {
  name: string
  /** `<slug>.ai.entity.id` */
  entityId: string
  /** `<slug>.ai.universe.eth` */
  universeName: string
  owner: string
  chainId: null | number
  agentId: null | string
  image: string
  description: string
}

export type AgentPage = { agents: Agent[]; total: null | number; page: number }

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** One API record as an Agent; null when it is not an agent with a universe name. */
export function toAgent(record: Record<string, unknown>): Agent | null {
  const entityId = text(record.entityid).toLowerCase()
  const name = universeName(entityId)
  if (!name) {
    return null
  }
  const chainId = Number(record.erc8004__chainId)
  const agentId = text(String(record.erc8004__agentId ?? ''))
  const image = [record.avatar, record.image].map(text).find((u) => u.startsWith('https://')) ?? ''
  return {
    name: text(record.name) || entityId,
    entityId,
    universeName: name,
    owner: text(record.owner),
    chainId: Number.isInteger(chainId) && chainId > 0 ? chainId : null,
    agentId: agentId || null,
    image,
    description: text(record.description).slice(0, 280),
  }
}

/** A wallet as records may store it: lower case and checksummed. */
export function walletVariants(wallet: string): string[] {
  return isAddress(wallet, { strict: false }) ? [...new Set([wallet.toLowerCase(), getAddress(wallet)])] : []
}

export function listUrl(opts: { q?: string; page?: number; owner?: string }): string {
  const url = new URL(API)
  url.searchParams.set('registrar', 'AI')
  url.searchParams.set('limit', String(PAGE_SIZE))
  url.searchParams.set('page', String(opts.page ?? 0))
  url.searchParams.set('fields', FIELDS.join(','))
  // Newest first: the API's birthdate sort times out on the agent set with a field list.
  url.searchParams.set('sortField', '_id')
  url.searchParams.set('sortDir', 'desc')
  if (opts.q) {
    url.searchParams.set('nameSubstring', opts.q.slice(0, 200))
  }
  if (opts.owner) {
    url.searchParams.set('$or', JSON.stringify(walletVariants(opts.owner).map((owner) => ({ owner }))))
  }
  return url.toString()
}

async function fetchPage(url: string, page: number): Promise<AgentPage> {
  const res = await fetch(url, { next: { revalidate: 60 }, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) {
    throw new Error(`Entity.ID API answered ${res.status}`)
  }
  const body = (await res.json()) as { data?: Record<string, unknown>[]; totalCount?: number }
  const agents = (body.data ?? []).map(toAgent).filter((a): a is Agent => a !== null)
  return { agents, total: typeof body.totalCount === 'number' ? body.totalCount : null, page }
}

export function listAgents(q = '', page = 0): Promise<AgentPage> {
  return fetchPage(listUrl({ q, page }), page)
}

/** Agents the wallet owns (first page of 24, newest first). */
export function agentsOwnedBy(wallet: string, page = 0): Promise<AgentPage> {
  if (!walletVariants(wallet).length) {
    return Promise.resolve({ agents: [], total: 0, page })
  }
  return fetchPage(listUrl({ owner: wallet, page }), page)
}

/** One agent by its Entity.ID name; the API's search finds an exact Entity ID first. */
export async function getAgent(entityId: string): Promise<Agent | null> {
  const { agents } = await fetchPage(listUrl({ q: entityId }), 0)
  return agents.find((a) => a.entityId === entityId) ?? null
}
