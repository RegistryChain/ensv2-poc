'use client'

import { useEffect, useState } from 'react'

import { VerifyOwner } from '@/app/agent/[id]/VerifyOwner'
import { AgentGrid } from '@/components/AgentCard'
import { ClaimName } from '@/components/ClaimName'
import { KycBadge } from '@/components/KycBadge'
import type { Agent, AgentPage, KycSettings } from '@/lib/agents'
import { short, useWallet } from '@/wallet'

export default function YourAgentsPage() {
  const { address, connect, error } = useWallet()
  const [result, setResult] = useState<AgentPage | 'error' | null>(null)
  const [kyc, setKyc] = useState<KycSettings | null>(null)
  const [pending, setPending] = useState<Set<null | string>>(new Set())

  useEffect(() => {
    fetch('/api/kyc')
      .then(async (r) => (r.ok ? ((await r.json()) as KycSettings) : null))
      .catch(() => null)
      .then(setKyc)
  }, [])

  useEffect(() => {
    setResult(null)
    setPending(new Set())
    if (!address) {
      return
    }
    let live = true
    const owned = fetch(`/api/owned?owner=${address}`)
      .then(async (r): Promise<AgentPage | 'error'> => (r.ok ? ((await r.json()) as AgentPage) : 'error'))
      .catch((): 'error' => 'error')
    // Fresh mints read from the chain, so a new agent shows at once, before the index's next sync.
    const recent = fetch(`/api/recent?owner=${address}`)
      .then(async (r) => (r.ok ? ((await r.json()) as { agents: Agent[] }).agents : []))
      .catch((): Agent[] => [])
    void Promise.all([owned, recent]).then(([o, fresh]) => {
      if (!live) return
      if (o === 'error') return setResult(fresh.length ? { agents: fresh, page: 0 } : 'error')
      const known = new Set(o.agents.map((a) => a.agentId))
      setPending(new Set(fresh.filter((a) => !known.has(a.agentId)).map((a) => a.agentId)))
      setResult({ ...o, agents: [...fresh.filter((a) => !known.has(a.agentId)), ...o.agents] })
    })
    return () => {
      live = false
    }
  }, [address])

  return (
    <>
      <h1>Your agents</h1>
      <p className="lede">
        {address ? `Agents owned by ${short(address)}.` : 'Log in with your wallet to see the agents it owns.'}
      </p>
      {/* KYC belongs to the owner wallet, not an agent, so the owner can verify here even before an agent is indexed. */}
      {address &&
        kyc &&
        (result !== null && result !== 'error' && result.agents.some((a) => a.ownerKyc) ? (
          <p className="notice">
            <KycBadge ownerKyc="zkpassport" /> This wallet's owner is verified.
          </p>
        ) : (
          <div className="notice">
            <p>Prove a real person owns this wallet (zkPassport: nothing personal is shared, only a receipt).</p>
            <VerifyOwner owner={address} settings={kyc} />
          </div>
        ))}
      {!address ? (
        <p className="notice">
          <button className="btn" onClick={() => void connect()} type="button">
            Log in with wallet
          </button>
          {error && <span> {error}</span>}
        </p>
      ) : result === null ? (
        <p className="notice">Looking up your agents…</p>
      ) : result === 'error' ? (
        <p className="notice">The agent list is not answering right now. Try again in a moment.</p>
      ) : result.agents.length === 0 ? (
        <p className="notice">This wallet owns no agent yet.</p>
      ) : (
        <>
          {pending.size > 0 && (
            <p className="notice">
              Just registered: {pending.size === 1 ? 'one agent is' : `${pending.size} agents are`} read straight from the chain. Its{' '}
              <code>.universe.eth</code> name starts resolving after the next index sync (about 15 minutes).
            </p>
          )}
          <AgentGrid agents={result.agents} below={(agent) => <ClaimName agent={agent} compact />} />
        </>
      )}
    </>
  )
}
