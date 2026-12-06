import Link from 'next/link'
import { notFound } from 'next/navigation'

import { KycBadge } from '@/components/KycBadge'
import { chainLabel } from '@/lib/chains'
import { getAgent, getKycSettings } from '@/lib/agents'
import { universeName } from '@/lib/names'
import { OwnerBadge } from './OwnerBadge'
import { VerifyOwner } from './VerifyOwner'

export const dynamic = 'force-dynamic'

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const name = universeName(decodeURIComponent((await params).id))
  const [agent, kyc] = await Promise.all([name ? getAgent(name).catch(() => null) : null, getKycSettings()])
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
      <h1>{agent.name}</h1>
      <p className="lede">
        <code>{agent.universeName}</code> <OwnerBadge owner={agent.owner} /> <KycBadge ownerKyc={agent.ownerKyc} />
      </p>
      {!agent.ownerKyc && kyc && <VerifyOwner owner={agent.owner} settings={kyc} />}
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
      <p className="notice">
        Claim: the owner wallet will turn this name into its own ENSv2 name. Until then it resolves through the
        universe.eth gateway.
      </p>
    </>
  )
}
