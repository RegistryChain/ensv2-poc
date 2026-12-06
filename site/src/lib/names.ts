/** The parent every agent name lives under (Kutaibah, EID-805: `<slug>.universe.eth`). */
export const UNIVERSE_PARENT = 'universe.eth'

/** `acme.universe.eth` (or a bare `acme`) as the agent's name, `acme.universe.eth`; null for anything else. */
export function universeName(name: string): null | string {
  const value = name.trim().toLowerCase()
  const label = value.endsWith(`.${UNIVERSE_PARENT}`) ? value.slice(0, -UNIVERSE_PARENT.length - 1) : value
  return /^[a-z0-9-]+$/.test(label) ? `${label}.${UNIVERSE_PARENT}` : null
}
