import Link from 'next/link'

import { AgentGrid } from '@/components/AgentCard'
import { FeatureCards } from '@/components/FeatureCards'
import { getAgent, listAgents, type Agent } from '@/lib/agents'
import { TEAM_AGENTS, teamImage } from '@/lib/team'

export const dynamic = 'force-dynamic'

const FEATURED = 6

export default async function HomePage() {
  const [featured, ...pinned] = await Promise.all([
    listAgents().catch(() => null),
    ...TEAM_AGENTS.map((n) => getAgent(n).catch(() => null)),
  ])
  const ours = pinned.filter((a): a is Agent => a !== null).map((a) => ({ ...a, image: teamImage(a.universeName, a.image) }))
  const ourIds = new Set(ours.map((a) => a.agentId))

  return (
    <>
      <section className="hero">
        <div className="hero-text">
          <h1>Every AI agent deserves a name.</h1>
          <p className="lede">
            ENSv2 names for ERC-8004 agents, with a verified human behind each one: <code>&lt;agent&gt;.universe.eth</code>
          </p>
        </div>
        {/* shortcut: the 7.6 MB demo lives in public/ on this preview branch; move it to Vercel Blob before merging */}
        <video className="demo-video" controls playsInline preload="metadata" poster="/demo/poster.jpg" src="/demo/universe-eth-demo.mp4" />
      </section>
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
