import Link from 'next/link'

import { AgentGrid } from '@/components/AgentCard'
import { FeatureCards } from '@/components/FeatureCards'
import { getAgent, listAgents, type Agent } from '@/lib/agents'

export const dynamic = 'force-dynamic'

const FEATURED = 6
/** The team's own agents lead the featured row; without an image of their own they show the universe.eth logo. */
const PINNED = ['ethglobal.universe.eth', 'ensv2-agentid.universe.eth']
const LOGO = '/universe-logo.png'

export default async function HomePage() {
  const [featured, ...pinned] = await Promise.all([
    listAgents().catch(() => null),
    ...PINNED.map((n) => getAgent(n).catch(() => null)),
  ])
  const ours = pinned.filter((a): a is Agent => a !== null).map((a) => ({ ...a, image: a.image || LOGO }))
  const ourIds = new Set(ours.map((a) => a.agentId))

  return (
    <>
      <h1>Give your agent a name, a verified owner, and a reputation.</h1>
      <p className="lede">
        ERC-8004 agents on Ethereum, each one a real <code>universe.eth</code> name.
      </p>
      <FeatureCards />
      <div className="section-head">
        <h2>Featured agents</h2>
        <Link href="/agents">Browse all agents →</Link>
      </div>
      {!featured ? (
        <p className="notice">The agent list is not answering right now. Try again in a moment.</p>
      ) : (
        <AgentGrid agents={[...ours, ...featured.agents.filter((a) => !ourIds.has(a.agentId))].slice(0, FEATURED)} />
      )}
    </>
  )
}
