import { createPublicClient, http, isAddress } from 'viem'
import { mainnet } from 'viem/chains'

import { universeName } from './names'

/**
 * Reads agents from the universe.eth gateway's `/agents` (public, no key): the same ERC-8004 agents it resolves
 * as `<slug>.universe.eth`, Ethereum mainnet only for now. This site keeps no database of its own.
 */
export const API = (process.env.AGENTS_API_URL || 'https://ensv2-poc-gateway-gmttb.ondigitalocean.app').replace(/\/+$/, '')

export const PAGE_SIZE = 24

export type Agent = {
  name: string
  /** `<slug>.universe.eth` */
  universeName: string
  owner: string
  chainId: null | number
  agentId: null | string
  image: string
  description: string
  /** `zkpassport` when the owner wallet passed zkPassport (the gateway's `owner-kyc` record), else `''`. */
  ownerKyc: 'zkpassport' | ''
  /** The owner wallet's Human Passport score when fresh (the gateway's `owner-reputation-gitcoin` record), else `''`. */
  ownerReputationGitcoin: string
}

export type AgentPage = { agents: Agent[]; page: number }

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** A plain decimal with at most 2 decimals, as the gateway serves the score; anything else is dropped. */
const score = (v: unknown) => (/^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$/.test(text(v)) ? text(v) : '')

/** One gateway agent as an Agent; null when it is not an agent with a universe name. */
export function toAgent(record: Record<string, unknown>): Agent | null {
  const name = universeName(text(record.ensName))
  if (!name) {
    return null
  }
  const chainId = Number(record.chainId)
  const image = text(record.image)
  return {
    name: text(record.name) || name,
    universeName: name,
    owner: text(record.owner),
    chainId: Number.isInteger(chainId) && chainId > 0 ? chainId : null,
    agentId: text(String(record.agentId ?? '')) || null,
    image: image.startsWith('https://') ? image : '',
    description: text(record.description).slice(0, 280),
    ownerKyc: record.ownerKyc === 'zkpassport' ? 'zkpassport' : '',
    ownerReputationGitcoin: score(record.ownerReputationGitcoin),
  }
}

export function listUrl(opts: { q?: string; page?: number; owner?: string; rich?: boolean }): string {
  const url = new URL(`${API}/agents`)
  url.searchParams.set('page', String(opts.page ?? 0))
  if (opts.q) {
    url.searchParams.set('q', opts.q.slice(0, 100))
  }
  if (opts.owner) {
    url.searchParams.set('owner', opts.owner)
  }
  if (opts.rich) {
    url.searchParams.set('rich', '1')
  }
  return url.toString()
}

/** `fresh` skips the 60 s cache: the agent page shows what the owner just added. */
async function getJson(url: string, fresh = false): Promise<null | Record<string, unknown>> {
  const cache: RequestInit = fresh ? { cache: 'no-store' } : { next: { revalidate: 60 } }
  const res = await fetch(url, { ...cache, signal: AbortSignal.timeout(20_000) })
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

/** Without a search the list keeps to agents with an image, so it leads with real profiles, not "ERC-8004 Agent 9999". */
export function listAgents(q = '', page = 0): Promise<AgentPage> {
  return fetchPage(listUrl({ q, page, rich: !q }), page)
}

/**
 * How many agents the list holds (`rich`: only those with a picture). Uses the gateway's `?count=1` total; a gateway
 * without it is probed page by page (doubling, then halving; each read cached an hour), which only works below its
 * 400-page cap, so past the cap the answer is null.
 */
export async function countAgents(rich = false): Promise<number | null> {
  const read = async (page: number, count = false) => {
    const res = await fetch(listUrl({ page, rich }) + (count ? '&count=1' : ''), { next: { revalidate: 3600 }, signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(`The agents API answered ${res.status}`)
    return (await res.json()) as { agents?: unknown[]; page?: number; total?: unknown }
  }
  const size = async (page: number) => {
    const body = await read(page)
    if (typeof body.page === 'number' && body.page !== page) throw new Error('past the page cap')
    return Array.isArray(body.agents) ? body.agents.length : 0
  }
  try {
    const first = await read(0, true)
    if (typeof first.total === 'number') return first.total
    if (!Array.isArray(first.agents) || first.agents.length === 0) return 0
    const CAP = 400
    let lo = 0
    let hi = 64
    while ((await size(hi)) === PAGE_SIZE) {
      if (hi === CAP) return null // every reachable page is full: the real total is past the cap
      lo = hi
      hi = Math.min(hi * 2, CAP)
    }
    // page lo is full, page hi is not: find the last page with any agent in [lo, hi]
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if ((await size(mid)) > 0) lo = mid
      else hi = mid
    }
    const tail = await size(hi)
    return tail > 0 ? hi * PAGE_SIZE + tail : lo * PAGE_SIZE + (await size(lo))
  } catch {
    return null
  }
}

/** Agents the wallet owns (first page of 24). */
export function agentsOwnedBy(wallet: string, page = 0): Promise<AgentPage> {
  if (!isAddress(wallet, { strict: false })) {
    return Promise.resolve({ agents: [], page })
  }
  return fetchPage(listUrl({ owner: wallet, page }), page)
}

/** One agent by its `<slug>.universe.eth` name; null when the gateway does not serve it (not an agent, or not on mainnet). */
export async function getAgent(name: string): Promise<Agent | null> {
  const body = await getJson(`${API}/agents/${encodeURIComponent(name)}`, true)
  return body ? toAgent(body) : null
}

/** The gateway's zkPassport settings; the owner's verify button must use the same ones for its proof to pass. */
export type KycSettings = { domain: string; domains: string[]; scope: string; devMode: boolean }

/** null when the gateway has zkPassport verification off (or does not answer). */
export async function getKycSettings(): Promise<KycSettings | null> {
  try {
    const res = await fetch(`${API}/kyc/zkpassport`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) {
      return null
    }
    const body = (await res.json()) as Record<string, unknown>
    const domain = text(body.domain)
    const domains = Array.isArray(body.domains) ? body.domains.map(text).filter(Boolean) : [domain]
    return domain ? { domain, domains, scope: text(body.scope), devMode: body.devMode === true } : null
  } catch {
    return null
  }
}

/** Whether the gateway can fetch an owner's Human Passport score (`GET /reputation/gitcoin`). */
export async function gitcoinScoreOn(): Promise<boolean> {
  try {
    const res = await fetch(`${API}/reputation/gitcoin`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(10_000) })
    return res.ok
  } catch {
    return false
  }
}

/** ERC-7930 form of the mainnet Identity Registry, as the gateway keys its ENSIP-25 `agent-registration` record. */
const REGISTRY_7930 = '0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432'

/**
 * The agent's ENS records as any ENS client reads them: viem through the Universal Resolver, which follows the
 * gateway's CCIP-Read. Null when the read fails, so the page can say so instead of breaking.
 */
export async function ensRecords(name: string, agentId: null | string): Promise<null | Record<string, unknown>> {
  const keys = ['name', 'description', 'avatar', 'url', 'agent-uri', 'agent-wallet', 'agent-endpoint[mcp]', 'agent-endpoint[a2a]', 'agent-context']
  if (agentId) keys.push(`agent-registration[${REGISTRY_7930}][${agentId}]`)
  const client = createPublicClient({ chain: mainnet, transport: http('https://ethereum-rpc.publicnode.com', { timeout: 10_000 }) })
  try {
    const [address, ...values] = await Promise.all([
      client.getEnsAddress({ name }),
      ...keys.map((key) => client.getEnsText({ name, key })),
    ])
    return { address, text: Object.fromEntries(keys.map((k, i) => [k, values[i]])) }
  } catch {
    return null
  }
}
