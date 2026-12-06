/** Chains with an ERC-8004 registry that show up in the data; anything else reads "Chain <id>". */
const CHAINS: Record<number, string> = {
  1: 'Ethereum',
  10: 'Optimism',
  56: 'BNB Chain',
  100: 'Gnosis',
  137: 'Polygon',
  143: 'Monad',
  5000: 'Mantle',
  4663: 'Robinhood Chain',
  5042: 'Arc',
  8453: 'Base',
  42161: 'Arbitrum',
  42220: 'Celo',
  43114: 'Avalanche',
  59144: 'Linea',
  534352: 'Scroll',
  11155111: 'Sepolia',
  84532: 'Base Sepolia',
}

export const chainLabel = (id: number): string => CHAINS[id] ?? `Chain ${id}`
