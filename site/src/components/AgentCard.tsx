import Link from 'next/link'

import { chainLabel } from '@/lib/chains'
import type { Agent } from '@/lib/entityid'

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?'

export function AgentCard({ agent }: { agent: Agent }) {
  return (
    <Link className="card" href={`/agent/${agent.universeName}`}>
      <div className="avatar">
        {/* eslint-disable-next-line @next/next/no-img-element -- agent images come from any host */}
        {agent.image ? <img alt="" loading="lazy" src={agent.image} /> : <span>{initials(agent.name)}</span>}
      </div>
      <div className="card-body">
        <strong>{agent.name}</strong>
        <code>{agent.universeName}</code>
        <small>
          {agent.chainId ? `${chainLabel(agent.chainId)} · #${agent.agentId ?? '?'}` : 'Entity.ID agent'}
        </small>
      </div>
    </Link>
  )
}

export function AgentGrid({ agents }: { agents: Agent[] }) {
  return (
    <div className="grid">
      {agents.map((agent) => (
        <AgentCard agent={agent} key={agent.entityId} />
      ))}
    </div>
  )
}
