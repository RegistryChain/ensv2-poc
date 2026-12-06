import { isAddress } from 'viem'

import { universeName } from './names'

/**
 * Reads agents from the universe.eth gateway's `/agents` (public, no key): the same ERC-8004 agents it resolves
 * as `<slug>.universe.eth`, Ethereum mainnet only for now. This site keeps no database of its own.
 */
const API = (process.env.AGENTS_API_URL || 'https://ensv2-poc-gateway-gmttb.ondigitalocean.app').replace(/\/+$/, '')

export const PAGE_SIZE = 24

export type Agent = {
  name: string
  /** `<slug>.ai.entity.id` */
  entityId: string
  /** `<slug>.universe.eth` */
  universeName: string
  owner: string
  chainId: null | number
  agentId: null | string
  image: string
  description: string
}

export type AgentPage = { agents: Agent[]; page: number }

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** One gateway agent as an Agent; null when it is not an agent with a universe name. */
export function toAgent(record: Record<string, unknown>): Agent | null {
  const entityId = text(record.entityId).toLowerCase()
  const name = universeName(entityId)
  if (!name) {
    return null
  }
  const chainId = Number(record.chainId)
  const image = text(record.image)
  return {
    name: text(record.name) || entityId,
    entityId,
    universeName: name,
    owner: text(record.owner),
    chainId: Number.isInteger(chainId) && chainId > 0 ? chainId : null,
    agentId: text(String(record.agentId ?? '')) || null,
    image: image.startsWith('https://') ? image : '',
    description: text(record.description).slice(0, 280),
  }
}

export function listUrl(opts: { q?: string; page?: number; owner?: string }): string {
  const url = new URL(`${API}/agents`)
  url.searchParams.set('page', String(opts.page ?? 0))
  if (opts.q) {
    url.searchParams.set('q', opts.q.slice(0, 100))
  }
  if (opts.owner) {
    url.searchParams.set('owner', opts.owner)
  }
  return url.toString()
}

async function getJson(url: string): Promise<null | Record<string, unknown>> {
  const res = await fetch(url, { next: { revalidate: 60 }, signal: AbortSignal.timeout(20_000) })
  if (res.status === 404) {
    return null
  }
  if (!res.ok) {
    throw new Error(`The agents API answered ${res.status}`)
  }
  return (await res.json()) as Record<string, unknown>
}

async function fetchPage(url: string, page: number): Promise<AgentPage> {
  const body = await getJson(url)
  const rows = Array.isArray(body?.agents) ? (body.agents as Record<string, unknown>[]) : []
  return { agents: rows.map(toAgent).filter((a): a is Agent => a !== null), page }
}

export function listAgents(q = '', page = 0): Promise<AgentPage> {
  return fetchPage(listUrl({ q, page }), page)
}

/** Agents the wallet owns (first page of 24). */
export function agentsOwnedBy(wallet: string, page = 0): Promise<AgentPage> {
  if (!isAddress(wallet, { strict: false })) {
    return Promise.resolve({ agents: [], page })
  }
  return fetchPage(listUrl({ owner: wallet, page }), page)
}

/** One agent by its Entity.ID name; null when the gateway does not serve it (not an agent, or not on mainnet). */
export async function getAgent(entityId: string): Promise<Agent | null> {
  const body = await getJson(`${API}/agents/${encodeURIComponent(entityId)}`)
  return body ? toAgent(body) : null
}
