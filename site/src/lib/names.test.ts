import { describe, expect, it } from 'vitest'

import { entityIdOf, universeName } from './names'

describe('universeName', () => {
  it('swaps entity.id for universe.eth', () => {
    expect(universeName('agent-base-46256.ai.entity.id')).toBe('agent-base-46256.ai.universe.eth')
    expect(universeName(' Luna.AI.entity.id ')).toBe('luna.ai.universe.eth')
  })

  it('refuses names that are not agents', () => {
    expect(universeName('acme.public.entity.id')).toBeNull()
    expect(universeName('x.y.ai.entity.id')).toBeNull()
    expect(universeName('')).toBeNull()
  })
})

describe('entityIdOf', () => {
  it('reads a universe name, an entity.id name or a bare label', () => {
    expect(entityIdOf('luna.ai.universe.eth')).toBe('luna.ai.entity.id')
    expect(entityIdOf('luna.ai.entity.id')).toBe('luna.ai.entity.id')
    expect(entityIdOf('luna')).toBe('luna.ai.entity.id')
  })

  it('rejects anything else', () => {
    expect(entityIdOf('../etc')).toBeNull()
    expect(entityIdOf('a.b.universe.eth')).toBeNull()
  })
})
