import { describe, expect, it } from 'vitest'

import { universeName } from './names'

describe('universeName', () => {
  it('reads a universe name or a bare label', () => {
    expect(universeName('agent-6888.universe.eth')).toBe('agent-6888.universe.eth')
    expect(universeName(' Luna.Universe.ETH ')).toBe('luna.universe.eth')
    expect(universeName('luna')).toBe('luna.universe.eth')
  })

  it('rejects anything else', () => {
    expect(universeName('../etc')).toBeNull()
    expect(universeName('a.b.universe.eth')).toBeNull()
    expect(universeName('luna.ai.universe.eth')).toBeNull()
    expect(universeName('')).toBeNull()
  })
})
