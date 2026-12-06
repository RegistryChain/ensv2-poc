/** "Owner verified · zkPassport" when the agent's owner wallet passed zkPassport (no personal data behind it). */
export function KycBadge({ ownerKyc }: { ownerKyc: string }) {
  return ownerKyc === 'zkpassport' ? (
    <span className="pill pill-verified" title="The owner wallet passed a zkPassport proof; no personal data is kept">
      Owner verified · zkPassport
    </span>
  ) : null
}
