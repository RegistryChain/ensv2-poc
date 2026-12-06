/**
 * Networks a hosted agent URI names with `?network=`, by chain id.
 *
 * Every hosted agent URI is served by the production deployment
 * (`*.ai.entity.id`), and one slug can exist on each network's registry, so
 * the URI says which network's record it means: mainnet agents keep
 * `https://<slug>.ai.entity.id/agent.json`, Sepolia agents carry
 * `?network=sepolia`. A network's own resolver DB is
 * `RESOLVER_MONGODB_URI_<chainId>` (the dashboard's
 * `REGISTRYCHAIN_MONGODB_URI_<chainId>` naming); mainnet may also read the
 * primary `RESOLVER_MONGODB_URI` (see `agentFileNetworkDbUri` in resolverDb.ts).
 */
export const AGENT_FILE_NETWORKS = { mainnet: 1, sepolia: 11155111 } as const

export type AgentFileNetwork = keyof typeof AGENT_FILE_NETWORKS

/** Exact, case-sensitive names only; prototype keys such as `toString` are not networks. */
export function isAgentFileNetwork(value: string): value is AgentFileNetwork {
  return Object.prototype.hasOwnProperty.call(AGENT_FILE_NETWORKS, value)
}
