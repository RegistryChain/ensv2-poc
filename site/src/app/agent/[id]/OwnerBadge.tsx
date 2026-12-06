'use client'

import { useWallet } from '@/wallet'

/** "You own this" when the logged-in wallet is the agent's owner. */
export function OwnerBadge({ owner }: { owner: string }) {
  const { address } = useWallet()
  return address && owner && address.toLowerCase() === owner.toLowerCase() ? (
    <span className="pill">You own this agent</span>
  ) : null
}
