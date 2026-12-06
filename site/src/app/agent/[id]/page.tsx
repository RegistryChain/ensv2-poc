import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'

import { Avatar } from '@/components/Avatar'
import { ClaimName } from '@/components/ClaimName'
import { KycBadge } from '@/components/KycBadge'
import { HpPill, HumanCheck } from '@/components/HumanMarks'
import { ScorePill } from '@/components/ScorePill'
import { teamImage } from '@/lib/team'
import { chainLabel } from '@/lib/chains'
import { ensRecords, getAgent, getKycSettings, gitcoinScoreOn } from '@/lib/agents'
import { universeName } from '@/lib/names'
import { FetchScore } from './FetchScore'
import { OwnerBadge } from './OwnerBadge'
import { VerifyOwner } from './VerifyOwner'

export const dynamic = 'force-dynamic'

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const name = universeName(decodeURIComponent((await params).id))
  const [agent, kyc, gitcoin] = await Promise.all([
    name ? getAgent(name).catch(() => null) : null,
    getKycSettings(),
    gitcoinScoreOn(),
  ])
  if (!agent) {
    notFound()
  }
  const rows: [string, string][] = [
    ['Name', agent.universeName],
    ['Owner', agent.owner],
    ['Chain', agent.chainId ? chainLabel(agent.chainId) : ''],
    ['ERC-8004 agent ID', agent.agentId ?? ''],
  ]
  return (
    <>
      <p>
        <Link href="/">← All agents</Link>
      </p>
      <div className="profile-head">
        <Avatar image={teamImage(agent.universeName, agent.image)} name={agent.name} size={88} />
        <h1>{agent.name}</h1>
        <HumanCheck ownerKyc={agent.ownerKyc} />
        <HpPill score={agent.ownerReputationGitcoin} />
        <a aria-label="Open in ENS app" href={`https://app.ens.domains/${agent.universeName}`} rel="noopener" target="_blank" title="Open in ENS app">
          <svg aria-hidden="true" fill="none" height="20" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width="20">
            <path d="M14 3h7v7M10 14 21 3M18 14v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6" />
          </svg>
        </a>
      </div>
      <p className="lede">
        <code>{agent.universeName}</code> <OwnerBadge owner={agent.owner} /> <KycBadge ownerKyc={agent.ownerKyc} />{' '}
        <ScorePill score={agent.ownerReputationGitcoin} />
      </p>
      {!agent.ownerKyc && kyc && <VerifyOwner owner={agent.owner} settings={kyc} />}
      {!agent.ownerReputationGitcoin && gitcoin && <FetchScore owner={agent.owner} />}
      <ClaimName agent={{ universeName: agent.universeName, owner: agent.owner, chainId: agent.chainId, agentId: agent.agentId }} />
      {agent.description && <p>{agent.description}</p>}
      <dl className="record">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt>{k}</dt>
              <dd>
                <code>{v}</code>
              </dd>
            </div>
          ))}
      </dl>
      <details>
        <summary>Raw ENS records</summary>
        <Suspense fallback={<p>Reading records…</p>}>
          <RawEns agentId={agent.agentId} name={agent.universeName} />
        </Suspense>
      </details>
    </>
  )
}

/** Streams in after the page: the read goes through CCIP-Read and can take seconds. */
async function RawEns({ name, agentId }: { name: string; agentId: null | string }) {
  const records = await ensRecords(name, agentId)
  return records ? <pre>{JSON.stringify(records, null, 2)}</pre> : <p>Records unavailable right now.</p>
}
