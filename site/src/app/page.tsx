import Link from 'next/link'

import { AgentGrid } from '@/components/AgentCard'
import { FeatureCards } from '@/components/FeatureCards'
import { listAgents } from '@/lib/agents'

export const dynamic = 'force-dynamic'

const FEATURED = 6

export default async function HomePage() {
  const featured = await listAgents().catch(() => null)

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
        <AgentGrid agents={featured.agents.slice(0, FEATURED)} />
      )}
    </>
  )
}
