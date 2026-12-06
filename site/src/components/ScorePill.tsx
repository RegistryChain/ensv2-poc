/** The owner wallet's Human Passport (formerly Gitcoin Passport) score, when the gateway serves a fresh one. */
export function ScorePill({ score }: { score: string }) {
  return score ? (
    <span className="pill pill-score" title="The owner wallet's Human Passport (formerly Gitcoin Passport) score">
      Human Passport · {score}
    </span>
  ) : null
}
