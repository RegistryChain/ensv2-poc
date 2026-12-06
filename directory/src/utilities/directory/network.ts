import { AGENT_FILE_NETWORKS, type AgentFileNetwork } from '@utilities/agentFileNetwork'

export type DirectoryNetwork = AgentFileNetwork

/** Mainnet first: it is the default whenever its DB is configured. */
export const DIRECTORY_NETWORKS: DirectoryNetwork[] = ['mainnet', 'sepolia']

type Env = Record<string, string | undefined>

/**
 * The resolver DB a network's directory reads: its own `RESOLVER_MONGODB_URI_<chainId>`, else the
 * primary `RESOLVER_MONGODB_URI` where the primary is that network's DB (mainnet on production,
 * Sepolia on development and preview). Undefined hides the network.
 */
export function directoryDbUri(network: DirectoryNetwork, env: Env = process.env): string | undefined {
  const own = env[`RESOLVER_MONGODB_URI_${AGENT_FILE_NETWORKS[network]}`]?.trim()
  if (own) {
    return own
  }
  const primary = (env.RESOLVER_MONGODB_URI || env.DATABASE_URI)?.trim()
  const production = env.VERCEL_ENV === 'production'
  return primary && (network === 'mainnet') === production ? primary : undefined
}

export function availableDirectoryNetworks(env: Env = process.env): DirectoryNetwork[] {
  return DIRECTORY_NETWORKS.filter((network) => directoryDbUri(network, env))
}
