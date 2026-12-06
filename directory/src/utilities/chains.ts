// Ported from 8004-sync src/chains.ts (claude/entity-id-multichain-agents-wz4cgr) - keep in sync.
// Only what the directory and the record pages display: chain names, slugs,
// explorers, 8004scan hosts and the identity registry per chain. No RPCs.
// Client-safe: no server imports.

export type Erc8004Chain = {
  id: number
  /** Lowercase slug used in URLs and names: `base`, `base-sepolia`. */
  slug: string
  name: string
  testnet: boolean
  /** Block explorer origin, no trailing slash; '' when none is known. */
  explorer: string
  /** 8004scan: `https://<scanHost>/agents/<scanSlug>/<agentId>`. */
  scanHost: string
  scanSlug: string
  identityRegistry: string
}

export const MAINNET_IDENTITY_REGISTRY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432'
export const TESTNET_IDENTITY_REGISTRY = '0x8004A818BFB912233c491871b3d84c89A494BD9e'

/** `scanSlug` defaults to the slug; a chain whose 8004scan slug was not seen in use links by chain id. */
type Row = [id: number, slug: string, name: string, explorer: string, testnet?: boolean, scanSlug?: string]

const ROWS: Row[] = [
  // 8004scan lists Ethereum under `mainnet` (verified 2026-11-04); our slug stays `ethereum`.
  [1, 'ethereum', 'Ethereum', 'https://etherscan.io', false, 'mainnet'],
  [8453, 'base', 'Base', 'https://basescan.org'],
  [56, 'bsc', 'BNB Smart Chain', 'https://bscscan.com'],
  [11155111, 'sepolia', 'Sepolia', 'https://sepolia.etherscan.io', true],
  [84532, 'base-sepolia', 'Base Sepolia', 'https://sepolia.basescan.org', true],
  [42161, 'arbitrum', 'Arbitrum One', 'https://arbiscan.io'],
  [10, 'optimism', 'Optimism', 'https://optimistic.etherscan.io'],
  [137, 'polygon', 'Polygon', 'https://polygonscan.com'],
  [42220, 'celo', 'Celo', 'https://celoscan.io'],
  [100, 'gnosis', 'Gnosis', 'https://gnosisscan.io'],
  [43114, 'avalanche', 'Avalanche', 'https://snowtrace.io'],
  [59144, 'linea', 'Linea', 'https://lineascan.build'],
  [534352, 'scroll', 'Scroll', 'https://scrollscan.com'],
  [5000, 'mantle', 'Mantle', 'https://mantlescan.xyz'],
  [167000, 'taiko', 'Taiko', 'https://taikoscan.io'],
  [1088, 'metis', 'Metis', 'https://explorer.metis.io'],
  [143, 'monad', 'Monad', 'https://monadscan.com'],
  [1868, 'soneium', 'Soneium', 'https://soneium.blockscout.com', false, '1868'],
  [196, 'xlayer', 'X Layer', 'https://www.oklink.com/xlayer'],
  [4326, 'megaeth', 'MegaETH', 'https://mega.etherscan.io'],
  [2345, 'goat', 'GOAT Network', 'https://explorer.goat.network'],
  [1187947933, 'skale-base', 'SKALE Base', 'https://skale-base-explorer.skalenodes.com', false, '1187947933'],
  [1776, 'injective', 'Injective', 'https://blockscout.injective.network', false, '1776'],
  [4663, 'robinhood', 'Robinhood Chain', 'https://robinhoodchain.blockscout.com', false, '4663'],
  [45056, 'billions', 'Billions', 'https://billions-explorer.eu-north-2.gateway.fm', false, '45056'],
  [5042, 'arc', 'Arc', 'https://explorer.arc.io', false, '5042'],
  [42, 'lukso', 'LUKSO', 'https://explorer.execution.mainnet.lukso.network', false, '42'],
  [360, 'shape', 'Shape', 'https://shapescan.xyz', false, '360'],
  [4217, 'tempo', 'Tempo', 'https://explore.tempo.xyz', false, '4217'],
]

/** Every chain with an ERC-8004 Identity Registry, Ethereum and Base first. */
export const ERC8004_CHAINS: Erc8004Chain[] = ROWS.map(([id, slug, name, explorer, testnet = false, scanSlug = slug]) => ({
  id,
  slug,
  name,
  testnet,
  explorer,
  scanHost: testnet ? 'testnet.8004scan.io' : '8004scan.io',
  scanSlug,
  identityRegistry: testnet ? TESTNET_IDENTITY_REGISTRY : MAINNET_IDENTITY_REGISTRY,
}))

const BY_ID = new Map(ERC8004_CHAINS.map((c) => [c.id, c]))
const BY_SLUG = new Map(ERC8004_CHAINS.map((c) => [c.slug, c]))

export const chainById = (id: number): Erc8004Chain | undefined => BY_ID.get(id)
export const chainBySlug = (slug: string): Erc8004Chain | undefined => BY_SLUG.get(slug.trim().toLowerCase())

/**
 * A chain id stored as a number (the importer) or a numeric string (records written through
 * Entity.ID, whose text records are strings); anything else is null.
 */
export function chainIdOf(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  if (typeof value === 'string' && /^\d{1,15}$/.test(value.trim())) {
    const n = Number(value.trim())
    return n > 0 ? n : null
  }
  return null
}

/** `eip155:<chainId>:<address>` (EIP-8004 `agentRegistry`), or null. */
export function parseEip155(value: unknown): { chainId: number; address: string } | null {
  if (typeof value !== 'string') {
    return null
  }
  const match = /^eip155:(\d{1,15}):(0x[a-f0-9]{40})$/i.exec(value.trim())
  return match ? { chainId: Number(match[1]), address: match[2] } : null
}

/**
 * Chains of the DAO register list (eidRoles.json) that ROWS lacks: names only, so these chains stay
 * out of the agent chain filter and get no explorer link.
 */
const REGISTER_CHAIN_NAMES: Record<number, string> = {
  25: 'Cronos',
  122: 'Fuse',
  146: 'Sonic',
  250: 'Fantom',
  252: 'Fraxtal',
  291: 'Orderly',
  324: 'ZKsync Era',
  416: 'SX Network',
  592: 'Astar',
  1284: 'Moonbeam',
  1116: 'Core',
  1285: 'Moonriver',
  2109: 'Exosama',
  4337: 'Beam',
  8217: 'Kaia',
  10000: 'Smart Bitcoin Cash',
  16718: 'AirDAO',
  53935: 'DFK Chain',
  57073: 'Ink',
  81457: 'Blast',
  1666600000: 'Harmony',
}

export const chainName = (id: number): string => BY_ID.get(id)?.name ?? REGISTER_CHAIN_NAMES[id] ?? `Chain ${id}`

/** Both spellings of a chain id, for a type-strict Mongo equality (`$in`). */
export const chainIdVariants = (id: number): (number | string)[] => [id, String(id)]

/** The chain's explorer origin, or '' when none is known: never another chain's. */
export const explorerOrigin = (id: number): string => BY_ID.get(id)?.explorer ?? ''

export function explorerAddressUrl(id: number, address: string): string {
  const origin = explorerOrigin(id)
  return origin && address ? `${origin}/address/${address}` : ''
}

export function explorerBlockUrl(id: number, block: number): string {
  const origin = explorerOrigin(id)
  return origin && block > 0 ? `${origin}/block/${block}` : ''
}

/** The agent's 8004scan page, or '' for a chain 8004scan does not know. */
export function scanAgentUrl(id: number, agentId: string): string {
  const chain = BY_ID.get(id)
  return chain && /^\d+$/.test(agentId) ? `https://${chain.scanHost}/agents/${chain.scanSlug}/${agentId}` : ''
}

export const identityRegistryFor = (id: number): string => BY_ID.get(id)?.identityRegistry ?? ''
