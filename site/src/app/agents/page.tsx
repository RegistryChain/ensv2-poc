import Link from 'next/link'

import { AgentGrid } from '@/components/AgentCard'
import { countAgents, listAgents, PAGE_SIZE } from '@/lib/agents'
import { registeredOnEthereum } from '@/lib/registered'

export const dynamic = 'force-dynamic'

type Search = Promise<{ q?: string; page?: string }>

export default async function AgentsPage({ searchParams }: { searchParams: Search }) {
  const { q = '', page: rawPage } = await searchParams
  const page = Math.max(0, Math.min(Number.parseInt(rawPage ?? '0', 10) || 0, 400))
  const [result, served, withPicture, registered] = await Promise.all([
    listAgents(q.trim(), page).catch(() => null),
    countAgents(),
    countAgents(true),
    registeredOnEthereum().catch(() => null),
  ])
  // the gateway's own total when it gives one, else the registry's count on chain
  const total = served ?? registered
  const href = (p: number) => `/agents?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`

  return (
    <>
      <h1>Every agent already has a name.</h1>
      <p className="lede">
        ERC-8004 agents on Ethereum, each with <code>&lt;agent&gt;.universe.eth</code>. Log in with the wallet that
        owns an agent to see yours.
      </p>
      {(total !== null || withPicture !== null) && (
        <p className="totals">
          {total !== null && (
            <>
              <strong>{total >= 1000 ? `${(Math.floor(total / 1000) * 1000).toLocaleString('en-US')}+` : total}</strong> agents on universe.eth
            </>
          )}
          {total !== null && withPicture !== null && ' · '}
          {withPicture !== null && (
            <>
              <strong>{withPicture.toLocaleString('en-US')}</strong> with a profile picture
            </>
          )}
          {' · '}
          <span className="chain-tag">Ethereum mainnet</span>
        </p>
      )}
      <form action="/agents" className="search">
        <input defaultValue={q} name="q" placeholder="Search agents by name or ID" type="search" />
        <button className="btn" type="submit">
          Search
        </button>
      </form>
      {!result ? (
        <p className="notice">The agent list is not answering right now. Try again in a moment.</p>
      ) : result.agents.length === 0 ? (
        <p className="notice">No agent matches “{q}”.</p>
      ) : (
        <>
          {!q && <p className="hint">Showing agents with a profile picture. Search to find any agent by name or ID.</p>}
          <AgentGrid agents={result.agents} />
          <div className="pager">
            {page > 0 ? <Link href={href(page - 1)}>← Previous</Link> : <span />}
            <span>Page {page + 1}</span>
            {result.agents.length === PAGE_SIZE ? <Link href={href(page + 1)}>Next →</Link> : <span />}
          </div>
        </>
      )}
    </>
  )
}
