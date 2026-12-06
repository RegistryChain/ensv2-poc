import Link from 'next/link'

import { AgentGrid } from '@/components/AgentCard'
import { listAgents, PAGE_SIZE } from '@/lib/entityid'

export const dynamic = 'force-dynamic'

type Search = Promise<{ q?: string; page?: string }>

export default async function AgentsPage({ searchParams }: { searchParams: Search }) {
  const { q = '', page: rawPage } = await searchParams
  const page = Math.max(0, Math.min(Number.parseInt(rawPage ?? '0', 10) || 0, 400))
  const result = await listAgents(q.trim(), page).catch(() => null)
  const href = (p: number) => `/?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`

  return (
    <>
      <h1>Every agent already has a name.</h1>
      <p className="lede">
        ERC-8004 agents from every chain, each with <code>&lt;agent&gt;.ai.universe.eth</code>. Log in with the
        wallet that owns an agent to see yours.
      </p>
      <form action="/" className="search">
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
          <AgentGrid agents={result.agents} />
          <div className="pager">
            {page > 0 ? <Link href={href(page - 1)}>← Newer</Link> : <span />}
            <span>
              Page {page + 1}
              {result.total ? ` · ${result.total.toLocaleString('en-US')}${q ? '+' : ''} agents` : ''}
            </span>
            {result.agents.length === PAGE_SIZE ? <Link href={href(page + 1)}>Older →</Link> : <span />}
          </div>
        </>
      )}
    </>
  )
}
