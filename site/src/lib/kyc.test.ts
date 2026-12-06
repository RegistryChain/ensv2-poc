import { describe, expect, it } from 'vitest'

import { zkPassportRequest } from './kyc'

describe('zkPassportRequest', () => {
  const account = '0x52908400098527886e0f7030069857d2e4169ee7'
  const request = zkPassportRequest(account, { domain: 'ensv2-poc.vercel.app', domains: ['ensv2-poc.vercel.app'], scope: 'universe.eth', devMode: true })

  it('carries a query (the button refuses a request without one) that discloses nothing', () => {
    expect(request.query).toEqual({})
  })

  it('binds the wallet and uses the gateway settings', () => {
    expect(request.bind).toEqual({ account })
    expect(request.service).toEqual({ domain: 'ensv2-poc.vercel.app', scope: 'universe.eth', devMode: true, uniqueIdentifierType: 'non-salted' })
  })
})
