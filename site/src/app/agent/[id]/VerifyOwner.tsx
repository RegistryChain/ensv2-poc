'use client'

import { VerifyWithZKPassport } from '@zkpassport/ui/react-button'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { KycBadge } from '@/components/KycBadge'
import type { KycSettings } from '@/lib/agents'
import { zkPassportRequest } from '@/lib/kyc'
import { useWallet } from '@/wallet'

/**
 * For the logged-in owner of an agent without the label: verify with zkPassport. The proof discloses nothing; it
 * only binds the wallet. The gateway verifies it again and records the wallet, then the badge shows.
 */
export function VerifyOwner({ owner, settings }: { owner: string; settings: KycSettings }) {
  const { address } = useWallet()
  const router = useRouter()
  const [verified, setVerified] = useState(false)
  const [error, setError] = useState<null | string>(null)
  if (verified) {
    return <KycBadge ownerKyc="zkpassport" />
  }
  if (!address || !owner || address.toLowerCase() !== owner.toLowerCase()) {
    return null
  }
  // zkPassport runs on the site's own domains (ensv2-poc and universe-eth); on any other host (a preview) send the
  // owner to the same page on the main one instead of showing an "origin not allowed" error.
  const host = typeof window === 'undefined' ? settings.domain : window.location.host
  if (!settings.domains.includes(host)) {
    return (
      <div className="verify-owner">
        <a className="btn" href={`https://${settings.domain}${window.location.pathname}`}>
          Verify with zkPassport ↗
        </a>
        <small className="hint">Verification runs on {settings.domain}; the badge then shows on both sites.</small>
      </div>
    )
  }
  const account = address as `0x${string}`
  return (
    <div className="verify-owner">
      <VerifyWithZKPassport
        {...zkPassportRequest(account, { ...settings, domain: host })}
        onError={(err) => setError(err.cancelled ? null : err.message)}
        onSuccess={async ({ proofs, result }) => {
          setError(null)
          const res = await fetch('/api/kyc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ wallet: account, proofs, queryResult: result, domain: host }),
          }).catch(() => null)
          if (!res?.ok) {
            const body = (await res?.json().catch(() => null)) as null | { message?: string }
            setError(body?.message ?? 'The universe.eth gateway did not accept the proof.')
            return false
          }
          setVerified(true)
          router.refresh()
          return true
        }}
      />
      {error && <small className="verify-error">{error}</small>}
    </div>
  )
}
