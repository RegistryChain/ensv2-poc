'use client'

import { VerifyWithZKPassport } from '@zkpassport/ui/react-button'
import { useState } from 'react'

import { KycBadge } from '@/components/KycBadge'
import type { KycSettings } from '@/lib/agents'
import { useWallet } from '@/wallet'

/**
 * For the logged-in owner of an agent without the label: verify with zkPassport. The proof discloses nothing; it
 * only binds the wallet. The gateway verifies it again and records the wallet, then the badge shows.
 */
export function VerifyOwner({ owner, settings }: { owner: string; settings: KycSettings }) {
  const { address } = useWallet()
  const [verified, setVerified] = useState(false)
  const [error, setError] = useState<null | string>(null)
  if (verified) {
    return <KycBadge ownerKyc="zkpassport" />
  }
  if (!address || !owner || address.toLowerCase() !== owner.toLowerCase()) {
    return null
  }
  const account = address as `0x${string}`
  return (
    <div className="verify-owner">
      <VerifyWithZKPassport
        bind={{ account }}
        onError={(err) => setError(err.cancelled ? null : err.message)}
        onSuccess={async ({ proofs, result }) => {
          setError(null)
          const res = await fetch('/api/kyc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ wallet: account, proofs, queryResult: result }),
          }).catch(() => null)
          if (!res?.ok) {
            const body = (await res?.json().catch(() => null)) as null | { message?: string }
            setError(body?.message ?? 'The universe.eth gateway did not accept the proof.')
            return false
          }
          setVerified(true)
          return true
        }}
        purpose="Show that the owner of this agent is a verified person. Nothing about you is shared."
        service={{ ...settings, uniqueIdentifierType: 'non-salted' }}
      />
      {error && <small className="verify-error">{error}</small>}
    </div>
  )
}
