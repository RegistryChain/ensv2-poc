import { describe, expect, it } from 'vitest'

import { availableDirectoryNetworks, directoryDbUri } from './network'

describe('directoryDbUri', () => {
  it('prefers the network’s own URI', () => {
    const env = { RESOLVER_MONGODB_URI: 'p', RESOLVER_MONGODB_URI_1: 'm', VERCEL_ENV: 'preview' }
    expect(directoryDbUri('mainnet', env)).toBe('m')
  })

  it('reads the primary as mainnet on production and Sepolia elsewhere', () => {
    expect(availableDirectoryNetworks({ RESOLVER_MONGODB_URI: 'p', VERCEL_ENV: 'production' })).toEqual(['mainnet'])
    expect(availableDirectoryNetworks({ RESOLVER_MONGODB_URI: 'p', VERCEL_ENV: 'preview' })).toEqual(['sepolia'])
  })

  it('hides a network without a DB (preview today: Sepolia only)', () => {
    const env = { RESOLVER_MONGODB_URI: 'p', RESOLVER_MONGODB_URI_11155111: 's', VERCEL_ENV: 'preview' }
    expect(availableDirectoryNetworks(env)).toEqual(['sepolia'])
    expect(availableDirectoryNetworks({ ...env, RESOLVER_MONGODB_URI_1: 'm' })).toEqual(['mainnet', 'sepolia'])
  })
})
