import { describe, expect, it } from 'vitest'

import { ownerVariants } from './resolverDb'

describe('ownerVariants', () => {
  it('matches a wallet as given, lower case and checksummed', () => {
    const lower = '0x52908400098527886e0f7030069857d2e4169ee7'
    expect(ownerVariants(lower).sort()).toEqual([lower, '0x52908400098527886E0F7030069857D2E4169EE7'].sort())
  })

  it('keeps a non-address as given and lower-cased only', () => {
    expect(ownerVariants('Not-A-Wallet')).toEqual(['Not-A-Wallet', 'not-a-wallet'])
  })
})
