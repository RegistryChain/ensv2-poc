'use client'

import Link from 'next/link'
import { type ReactNode, useEffect, useState } from 'react'

import type { Agent, AgentPage } from '@/lib/agents'
import { REGISTRAR } from '@/lib/rent'
import { useWallet } from '@/wallet'

type Cta = { href: string; label: string; connect?: boolean } | null

type Feature = { title: ReactNode; body: ReactNode; cta: Cta }

export type FeatureState = {
  /** The logged-in wallet, null when none is. */
  address: null | string
  /** The first agent that wallet owns, once known. */
  ownAgent: Agent | null
  /** Whether the universe.eth registrar is configured, so names can be rented. */
  registrar: boolean
}

/**
 * The homepage's four capabilities, in Sam's order. Create goes to /new. Claim goes to /mine, which lists the wallet's
 * agents with a Claim link each. KYC and the Human Passport score are owner-gated on the agent page, so they go to
 * /mine until a wallet is in, then to that wallet's own agent.
 */
export function features({ address, ownAgent, registrar }: FeatureState): Feature[] {
  const ownerPage = ownAgent ? `/agent/${ownAgent.universeName}` : '/mine'
  const gated = (label: string): Cta => (address ? { href: ownerPage, label } : { href: '/mine', label: 'Connect wallet', connect: true })
  return [
    {
      title: (
        <>
          Claim your <code>universe.eth</code> name
        </>
      ),
      body: (
        <>
          A real ENSv2 name for your agent: <code>&lt;name&gt;.universe.eth</code>, rented yearly at the ENS standard price.
        </>
      ),
      cta: registrar ? { href: '/mine', label: 'Claim a name' } : null,
    },
    {
      title: 'Register an ERC-8004 agent',
      body: 'One signature on Ethereum. It gets its universe.eth name on its own.',
      cta: { href: '/new', label: 'Create an agent' },
    },
    {
      title: 'KYA with zkPassport',
      body: 'Know Your Agent: prove a real human owns it. Only a receipt is public.',
      cta: gated(ownAgent?.ownerKyc ? 'See your badge' : 'Verify the owner'),
    },
    {
      title: 'Human Passport score',
      body: "The owner's Gitcoin Human Passport score, shown on the agent's card.",
      cta: gated(ownAgent?.ownerReputationGitcoin ? 'See your score' : 'Show my score'),
    },
  ]
}

export function FeatureCardsView({ onConnect, ...state }: FeatureState & { onConnect?(): void }) {
  return (
    <div className="features">
      {features(state).map((f, i) => (
        <div className="card feature-card" key={i}>
          <span className="feature-num">{String(i + 1).padStart(2, '0')}</span>
          <h3>{f.title}</h3>
          <p className="card-desc">{f.body}</p>
          <div className="card-foot">
            {f.cta ? (
              <Link className={f.cta.connect ? 'btn btn-ghost' : 'btn'} href={f.cta.href} onClick={f.cta.connect ? onConnect : undefined}>
                {f.cta.label}
              </Link>
            ) : (
              <span className="pill">Coming soon</span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/** The four cards for the logged-in wallet: looks up the agents it owns to deep-link KYC and reputation. */
export function FeatureCards() {
  const { address, connect } = useWallet()
  const [ownAgent, setOwnAgent] = useState<Agent | null>(null)

  useEffect(() => {
    setOwnAgent(null)
    if (!address) {
      return
    }
    let live = true
    fetch(`/api/owned?owner=${address}`)
      .then(async (r) => (r.ok ? ((await r.json()) as AgentPage).agents[0] ?? null : null))
      .catch(() => null)
      .then((agent) => live && setOwnAgent(agent))
    return () => {
      live = false
    }
  }, [address])

  return <FeatureCardsView address={address} onConnect={() => void connect()} ownAgent={ownAgent} registrar={REGISTRAR !== null} />
}
