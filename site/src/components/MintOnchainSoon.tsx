import Link from 'next/link'

/** "Mint on chain" next to Claim, disabled until the transferable registrar is live (PR #46). */
export function MintOnchainSoon() {
  return (
    <>
      {' '}
      <button className="btn btn-ghost" disabled title="Coming soon" type="button">
        Mint on chain · coming soon
      </button>
      <br />
      <small>
        Claim: our resolver serves the records, so every update is free and gasless. Mint on chain: full control of the
        name, its resolver and its transfer. <Link href="/trust#names">Compare</Link>
      </small>
    </>
  )
}
