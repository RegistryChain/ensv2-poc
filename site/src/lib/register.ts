import { decodeEventLog, isAddressEqual, type Address, type Log } from 'viem'

import { UNIVERSE_PARENT } from './names'

/**
 * Create an ERC-8004 agent on Ethereum: the registration file goes on chain as a `data:` URI (no host to run),
 * minted with `register(agentURI)` on the Identity Registry from the creator's wallet. The agent index picks the
 * mint up from the chain and the gateway then serves it as `<name>-<agentId>.universe.eth`; nothing else is written.
 */

/** ERC-8004 Identity Registry on Ethereum mainnet (same address the Entity.ID dashboard mints on). */
export const IDENTITY_REGISTRY: Address = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432'

export const identityRegistryAbi = [
  {
    type: 'function',
    name: 'register',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'agentURI', type: 'string' }],
    outputs: [{ name: 'agentId', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'setAgentURI',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'newURI', type: 'string' },
    ],
    outputs: [],
  },
  {
    type: 'event',
    name: 'Registered',
    inputs: [
      { name: 'agentId', type: 'uint256', indexed: true },
      { name: 'agentURI', type: 'string', indexed: false },
      { name: 'owner', type: 'address', indexed: true },
    ],
  },
] as const

export const TRUSTS = [
  { type: 'reputation', label: 'Reputation', hint: 'Clients leave feedback in the Reputation Registry.' },
  { type: 'crypto-economic', label: 'Crypto-economic', hint: 'Stake-secured re-execution or validation.' },
  { type: 'tee-attestation', label: 'TEE attestation', hint: 'Runs in a trusted execution environment.' },
] as const

export type Trust = (typeof TRUSTS)[number]['type']

/** The /form-ai steps, adapted: Basics, Services, Capabilities, Profile. */
export type AgentForm = {
  name: string
  description: string
  image: string
  mcp: string
  /** Comma-separated. */
  mcpTools: string
  a2a: string
  /** Comma-separated. */
  a2aSkills: string
  trusts: Trust[]
  x402: boolean
  website: string
  email: string
  /** Handle, with or without @. */
  x: string
  /** User or organisation. */
  github: string
}

export const emptyForm: AgentForm = {
  name: '',
  description: '',
  image: '',
  mcp: '',
  mcpTools: '',
  a2a: '',
  a2aSkills: '',
  trusts: [],
  x402: false,
  website: '',
  email: '',
  x: '',
  github: '',
}

const REGISTRATION_TYPE = 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1'

const isHttps = (value: string) => {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

const list = (value: string) =>
  value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)

/** The first problem with the form, or null when it can be minted. */
export function formError(form: AgentForm): null | string {
  if (!label(form.name)) {
    return 'Give the agent a name with at least one letter or digit.'
  }
  if (form.name.trim().length > 80) {
    return 'Keep the name under 80 characters.'
  }
  for (const [field, value] of [
    ['Image', form.image],
    ['MCP endpoint', form.mcp],
    ['A2A endpoint', form.a2a],
    ['Website', form.website],
  ] as const) {
    if (value.trim() && !isHttps(value.trim())) {
      return `${field} must be an https:// address.`
    }
  }
  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    return 'Email is not an email address.'
  }
  if (form.x.trim() && !/^@?[A-Za-z0-9_]{1,15}$/.test(form.x.trim())) {
    return 'X handle can hold letters, digits and _ only.'
  }
  if (form.github.trim() && !/^[A-Za-z0-9-]{1,39}$/.test(form.github.trim())) {
    return 'GitHub name can hold letters, digits and - only.'
  }
  return null
}

type Service = { name: string; endpoint: string; mcpTools?: string[]; a2aSkills?: string[] }

/**
 * The EIP-8004 registration file, in /form-ai's order: profile links, then endpoints; empty fields left out. With
 * `ens` (known only after the mint) it also names the agent's ENS name and its own registry entry (ENSIP-25 link back).
 */
export function registrationFile(form: AgentForm, ens?: { name: string; agentId: string }) {
  const t = (v: string) => v.trim()
  const services: Service[] = []
  if (t(form.website)) services.push({ name: 'web', endpoint: t(form.website) })
  if (t(form.email)) services.push({ name: 'email', endpoint: t(form.email) })
  if (t(form.x)) services.push({ name: 'twitter', endpoint: `https://x.com/${t(form.x).replace(/^@/, '')}` })
  if (t(form.github)) services.push({ name: 'github', endpoint: `https://github.com/${t(form.github)}` })
  if (t(form.mcp)) {
    const tools = list(form.mcpTools)
    services.push({ name: 'MCP', endpoint: t(form.mcp), ...(tools.length ? { mcpTools: tools } : {}) })
  }
  if (t(form.a2a)) {
    const skills = list(form.a2aSkills)
    services.push({ name: 'A2A', endpoint: t(form.a2a), ...(skills.length ? { a2aSkills: skills } : {}) })
  }
  if (ens) services.push({ name: 'ENS', endpoint: ens.name })
  const registrations = ens ? [{ agentId: Number(ens.agentId), agentRegistry: `eip155:1:${IDENTITY_REGISTRY}` }] : []
  return {
    type: REGISTRATION_TYPE,
    name: t(form.name),
    description: t(form.description),
    image: t(form.image),
    services,
    registrations,
    supportedTrusts: TRUSTS.map((x) => x.type).filter((x) => form.trusts.includes(x)),
    active: true,
    x402support: form.x402,
  }
}

/** The file as the agent URI: `data:application/json;base64,…` of its UTF-8 JSON. */
export function agentUri(file: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(file))
  let binary = ''
  for (const b of bytes) {
    binary += String.fromCharCode(b)
  }
  return `data:application/json;base64,${btoa(binary)}`
}

/** The agent index's label rule (8004-sync `normalizeLabel`), so the name shown matches the one it gives. */
export function label(name: string): string {
  return name
    .replace(/[()#"',.&/]/g, '')
    .replace(/ /g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/[^A-Za-z0-9-]/g, '')
    .toLowerCase()
    .replace(/^-+|-+$/g, '')
}

/**
 * The name the agent index gives a new Ethereum agent: `<name>-<agentId>`, the name part cut so the label stays
 * within 63 characters, `agent-<agentId>` without one. shortcut: the index falls back to `agent-<agentId>` when the
 * named id is already taken, so the page confirms the real name from the gateway before calling it live.
 */
export function expectedUniverseName(name: string, agentId: bigint | string): string {
  const id = String(agentId)
  const room = 63 - id.length - 1
  const part = label(name).slice(0, Math.max(room, 0)).replace(/-+$/g, '')
  return `${part || 'agent'}-${id}.${UNIVERSE_PARENT}`
}

/** agentId of the creator's mint from the receipt's `Registered` event; throws when there is none. */
export function mintedAgentId(logs: readonly Log[], owner: string): bigint {
  for (const log of logs) {
    if (!isAddressEqual(log.address, IDENTITY_REGISTRY)) {
      continue
    }
    try {
      const event = decodeEventLog({ abi: identityRegistryAbi, data: log.data, topics: log.topics })
      if (event.eventName === 'Registered' && isAddressEqual(event.args.owner, owner as Address)) {
        return event.args.agentId
      }
    } catch {
      // another event of the registry
    }
  }
  throw new Error('The transaction went through but carries no new agent. Check it on Etherscan.')
}
