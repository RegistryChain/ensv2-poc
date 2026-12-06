/** Shown next to every agent's name: a verified-human check (blue when the owner passed zkPassport, outlined when not)
 * and the owner's passport score ("HP –" when there is none yet). */
const ROSETTE = '50.0,0.0 58.4,7.8 69.1,3.8 73.9,14.2 85.4,14.6 85.8,26.1 96.2,30.9 92.2,41.6 100.0,50.0 92.2,58.4 96.2,69.1 85.8,73.9 85.4,85.4 73.9,85.8 69.1,96.2 58.4,92.2 50.0,100.0 41.6,92.2 30.9,96.2 26.1,85.8 14.6,85.4 14.2,73.9 3.8,69.1 7.8,58.4 0.0,50.0 7.8,41.6 3.8,30.9 14.2,26.1 14.6,14.6 26.1,14.2 30.9,3.8 41.6,7.8'

export function HumanCheck({ ownerKyc }: { ownerKyc: string }) {
  const ok = ownerKyc === 'zkpassport'
  return (
    <svg
      className={ok ? 'hcheck hcheck-on' : 'hcheck'}
      viewBox="0 0 100 100"
      role="img"
      aria-label={ok ? 'Verified human behind this agent' : 'No verified human yet'}
    >
      <title>{ok ? 'Verified human behind this agent (zkPassport)' : 'No verified human yet'}</title>
      <polygon points={ROSETTE} />
      <path d="M30 52 L44 65 L71 37" />
    </svg>
  )
}

export function HpPill({ score }: { score: string }) {
  return (
    <span className={score ? 'hp hp-on' : 'hp'} title={score ? "Owner's passport score" : 'No passport score yet'}>
      HP {score || '–'}
    </span>
  )
}
