import { createPublicClient, http, isAddress, parseAbiItem, type Address } from 'viem'
import { mainnet } from 'viem/chains'

import type { Agent } from './agents'
import { expectedUniverseName, IDENTITY_REGISTRY } from './register'

/** About 6 hours of mainnet blocks: the agent index picks new mints up well within that. */
const LOOKBACK_BLOCKS = 1800n

const transfer = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)')
const tokenUriAbi = [
  { type: 'function', name: 'tokenURI', stateMutability: 'view', inputs: [{ name: 'id', type: 'uint256' }], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'ownerOf', stateMutability: 'view', inputs: [{ name: 'id', type: 'uint256' }], outputs: [{ type: 'address' }] },
] as const

/** Name, image and description from a `data:application/json;base64,` agent URI; empty for any other URI. */
export function fromDataUri(uri: string): { name: string; image: string; description: string } {
  const empty = { name: '', image: '', description: '' }
  const m = /^data:application\/json;base64,(.+)$/.exec(uri)
  if (!m) return empty
  try {
    const f = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1]!), (c) => c.charCodeAt(0)))) as Record<string, unknown>
    const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
    return { name: s(f.name), image: s(f.image).startsWith('https://') ? s(f.image) : '', description: s(f.description) }
  } catch {
    return empty
  }
}

/**
 * Agents the wallet minted on Ethereum in the last few hours, read straight from the ERC-8004 registry, so "Your
 * agents" shows a new agent at once instead of after the index's next sync. shortcut: mints only (not transfers in),
 * last ~6 h; the index covers everything older.
 */
export async function recentMints(wallet: string, rpcUrl = process.env.MAINNET_RPC_URL || 'https://ethereum-rpc.publicnode.com'): Promise<Agent[]> {
  if (!isAddress(wallet, { strict: false })) return []
  const client = createPublicClient({ chain: mainnet, transport: http(rpcUrl, { timeout: 10_000 }) })
  const latest = await client.getBlockNumber()
  const logs = await client.getLogs({
    address: IDENTITY_REGISTRY,
    event: transfer,
    args: { from: '0x0000000000000000000000000000000000000000', to: wallet as Address },
    fromBlock: latest - LOOKBACK_BLOCKS,
    toBlock: latest,
  })
  const ids = [...new Set(logs.map((l) => l.args.tokenId).filter((id): id is bigint => id !== undefined))]
  const agents = await Promise.all(
    ids.map(async (id): Promise<Agent | null> => {
      const [owner, uri] = await Promise.all([
        client.readContract({ address: IDENTITY_REGISTRY, abi: tokenUriAbi, functionName: 'ownerOf', args: [id] }),
        client.readContract({ address: IDENTITY_REGISTRY, abi: tokenUriAbi, functionName: 'tokenURI', args: [id] }).catch(() => ''),
      ])
      if (owner.toLowerCase() !== wallet.toLowerCase()) return null
      const meta = fromDataUri(uri)
      return {
        name: meta.name || `Agent #${id}`,
        universeName: expectedUniverseName(meta.name, id),
        owner,
        chainId: 1,
        agentId: String(id),
        image: meta.image,
        description: meta.description,
        ownerKyc: '',
        ownerReputationGitcoin: '',
      }
    }),
  )
  return agents.filter((a): a is Agent => a !== null).sort((a, b) => Number(b.agentId) - Number(a.agentId))
}
