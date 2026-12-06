import Link from 'next/link'
import type { ReactNode } from 'react'

import { chainLabel } from '@/lib/chains'
import type { Agent } from '@/lib/agents'
import { Avatar } from './Avatar'
import { EnsLink } from './EnsLink'
import { KycBadge } from './KycBadge'
import { ScorePill } from './ScorePill'
import { HpPill, HumanCheck } from './HumanMarks'

export function AgentCard({ agent }: { agent: Agent }) {
  return (
    <div className="card agent-card">
      <Link aria-label={agent.name} className="card-cover" href={`/agent/${agent.universeName}`} />
      <EnsLink compact name={agent.universeName} />
      <div className="card-head">
        <Avatar image={agent.image} name={agent.name} />
        <div className="card-title">
          <span className="name-row">
            <strong>{agent.name}</strong>
            <HumanCheck ownerKyc={agent.ownerKyc} />
            <HpPill score={agent.ownerReputationGitcoin} />
          </span>
          <code>{agent.universeName}</code>
        </div>
      </div>
      {agent.description && <p className="card-desc">{agent.description}</p>}
      <div className="card-foot">
        <small className="chain">
          {agent.chainId ? `${chainLabel(agent.chainId)} · #${agent.agentId ?? '?'}` : 'Agent'}
        </small>
        <KycBadge ownerKyc={agent.ownerKyc} />
        <ScorePill score={agent.ownerReputationGitcoin} />
      </div>
    </div>
  )
}

/** `below` adds something under each card, outside its link (the Claim line on /mine). */
export function AgentGrid({ agents, below }: { agents: Agent[]; below?: (agent: Agent) => ReactNode }) {
  return (
    <div className="grid">
      {agents.map((agent) =>
        below ? (
          <div className="card-stack" key={agent.universeName}>
            <AgentCard agent={agent} />
            {below(agent)}
          </div>
        ) : (
          <AgentCard agent={agent} key={agent.universeName} />
        ),
      )}
    </div>
  )
}
