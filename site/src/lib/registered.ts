import { unstable_cache } from 'next/cache'
import { createPublicClient, http } from 'viem'
import { mainnet } from 'viem/chains'

import { IDENTITY_REGISTRY } from './register'

const ownerOfAbi = [
  { type: 'function', name: 'ownerOf', stateMutability: 'view', inputs: [{ name: 'id', type: 'uint256' }], outputs: [{ type: 'address' }] },
] as const

/**
 * The highest id for which `exists` is true, ids being handed out 1, 2, 3, …: doubling, then halving (about 2·log2 n checks).
 * shortcut: a burned id at a probe point can make it stop short; fine for a headline count.
 */
export async function lastId(exists: (id: bigint) => Promise<boolean>): Promise<bigint> {
  if (!(await exists(1n))) return 0n
  let lo = 1n
  let hi = 2n
  while (await exists(hi)) {
    lo = hi
    hi *= 2n
  }
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n
    if (await exists(mid)) lo = mid
    else hi = mid
  }
  return lo
}

/** ERC-8004 agents registered on Ethereum mainnet (the registry's highest agent id), cached an hour; null when the RPC fails. */
export const registeredOnEthereum = unstable_cache(
  async (): Promise<null | number> => {
    const client = createPublicClient({ chain: mainnet, transport: http('https://ethereum-rpc.publicnode.com', { timeout: 10_000 }) })
    const exists = (id: bigint) =>
      client.readContract({ address: IDENTITY_REGISTRY, abi: ownerOfAbi, functionName: 'ownerOf', args: [id] }).then(
        () => true,
        () => false,
      )
    try {
      return Number(await lastId(exists))
    } catch {
      return null
    }
  },
  ['registered-on-ethereum'],
  { revalidate: 3600 },
)
