/** The parent every agent name lives under (Sam, EID-805: `<agent>.ai.universe.eth`). */
export const UNIVERSE_PARENT = 'ai.universe.eth'

/**
 * The agent's universe.eth name: its Entity.ID name with `entity.id` swapped for `universe.eth`
 * (`acme.ai.entity.id` → `acme.ai.universe.eth`). Null for anything that is not an agent name.
 */
export function universeName(entityId: string): null | string {
  const match = /^([a-z0-9-]+)\.ai\.entity\.id$/.exec(entityId.trim().toLowerCase())
  return match ? `${match[1]}.${UNIVERSE_PARENT}` : null
}

/** The reverse: `acme.ai.universe.eth` (or a bare `acme`) → `acme.ai.entity.id`, the API's id. */
export function entityIdOf(name: string): null | string {
  const value = name.trim().toLowerCase()
  const label = value.endsWith(`.${UNIVERSE_PARENT}`)
    ? value.slice(0, -UNIVERSE_PARENT.length - 1)
    : value.endsWith('.ai.entity.id')
      ? value.slice(0, -'.ai.entity.id'.length)
      : value
  return /^[a-z0-9-]+$/.test(label) ? `${label}.ai.entity.id` : null
}
