'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { ScorePill } from '@/components/ScorePill'
import { useWallet } from '@/wallet'

/**
 * For the logged-in owner of an agent without a fresh score: ask the gateway to fetch the wallet's Human Passport
 * score. Only the score and the day are kept.
 */
export function FetchScore({ owner }: { owner: string }) {
  const { address } = useWallet()
  const router = useRouter()
  const [score, setScore] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<null | string>(null)
  if (score) {
    return <ScorePill score={score} />
  }
  if (!address || !owner || address.toLowerCase() !== owner.toLowerCase()) {
    return null
  }
  const fetchScore = async () => {
    setBusy(true)
    setError(null)
    const res = await fetch('/api/reputation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet: address }),
    }).catch(() => null)
    const body = (await res?.json().catch(() => null)) as null | { message?: string; ownerReputationGitcoin?: string }
    setBusy(false)
    if (!res?.ok || !body?.ownerReputationGitcoin) {
      setError(body?.message ?? 'The universe.eth gateway could not fetch the score.')
      return
    }
    setScore(body.ownerReputationGitcoin)
    // Re-render the page from the gateway, so the score sits with the other badges as every visitor sees it.
    router.refresh()
  }
  return (
    <div className="verify-owner">
      <button className="btn" disabled={busy} onClick={fetchScore} type="button">
        {busy ? 'Fetching…' : 'Show my Human Passport score'}
      </button>
      {error && <small className="verify-error">{error}</small>}
    </div>
  )
}
