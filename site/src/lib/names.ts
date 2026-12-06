/** The parent every agent name lives under (Kutaibah, EID-805: `<slug>.universe.eth`). */
export const UNIVERSE_PARENT = 'universe.eth'

/**
 * The agent's universe.eth name: the slug of its Entity.ID name under `universe.eth`
 * (`acme.ai.entity.id` → `acme.universe.eth`), as the gateway resolves it. Null for anything that is not an agent.
 */
export function universeName(entityId: string): null | string {
  const match = /^([a-z0-9-]+)\.ai\.entity\.id$/.exec(entityId.trim().toLowerCase())
  return match ? `${match[1]}.${UNIVERSE_PARENT}` : null
}

/** The reverse: `acme.universe.eth` (or `acme.ai.entity.id`, or a bare `acme`) → `acme.ai.entity.id`. */
export function entityIdOf(name: string): null | string {
  const value = name.trim().toLowerCase()
  const label = value.endsWith(`.${UNIVERSE_PARENT}`)
    ? value.slice(0, -UNIVERSE_PARENT.length - 1)
    : value.endsWith('.ai.entity.id')
      ? value.slice(0, -'.ai.entity.id'.length)
      : value
  return /^[a-z0-9-]+$/.test(label) ? `${label}.ai.entity.id` : null
}
