'use client'

import { useEffect, useState } from 'react'

import { AgentGrid } from '@/components/AgentCard'
import type { AgentPage } from '@/lib/entityid'
import { short, useWallet } from '@/wallet'

export default function YourAgentsPage() {
  const { address, connect, error } = useWallet()
  const [result, setResult] = useState<AgentPage | 'error' | null>(null)

  useEffect(() => {
    setResult(null)
    if (!address) {
      return
    }
    let live = true
    fetch(`/api/owned?owner=${address}`)
      .then(async (r): Promise<AgentPage | 'error'> => (r.ok ? ((await r.json()) as AgentPage) : 'error'))
      .catch((): 'error' => 'error')
      .then((r) => live && setResult(r))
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
        <AgentGrid agents={result.agents} />
      )}
    </>
  )
}
