import { describe, expect, it } from 'vitest'

import { lastId } from './registered'

describe('lastId', () => {
  it.each([0, 1, 2, 3, 1024, 1025, 56867])('finds %i', async (n) => {
    expect(await lastId(async (id) => id >= 1n && id <= BigInt(n))).toBe(BigInt(n))
  })
})
