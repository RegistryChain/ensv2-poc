import { describe, expect, it } from 'vitest'

import { attestationArg, availability, GRACE, suggestedLabel, termSeconds, usdc, validRentLabel } from './rent'

const ME = '0x1111111111111111111111111111111111111111'
const OTHER = '0x2222222222222222222222222222222222222222'

describe('rent helpers', () => {
  it('suggests a label from the agent name only when it fits the registrar rule', () => {
    expect(suggestedLabel('Luna Trader')).toBe('luna-trader')
    expect(suggestedLabel('Bob')).toBe('')
    expect(validRentLabel('luna-trader')).toBe(true)
    expect(validRentLabel('-luna')).toBe(false)
  })

  it('reads availability like the registrar: free, taken while live, grace for others', () => {
    const now = 1_000_000
    expect(availability(0n, '0x0000000000000000000000000000000000000000', ME, now)).toBe('free')
    expect(availability(BigInt(now + 1), ME, ME, now)).toBe('taken')
    expect(availability(BigInt(now - 1), ME, OTHER, now)).toBe('grace')
    expect(availability(BigInt(now - 1), ME, ME.toUpperCase().replace('0X', '0x'), now)).toBe('free')
    expect(availability(BigInt(now - GRACE - 1), ME, OTHER, now)).toBe('free')
  })

  it('sells terms that end before universe.eth itself expires', () => {
    const now = 1_000_000
    const day = 24 * 60 * 60
    const parent = BigInt(now + 200 * day)
    expect(termSeconds('whole', parent, now)).toBe(200 * day - 3600)
    expect(termSeconds('min', parent, now)).toBe(28 * day)
    expect(termSeconds('whole', BigInt(now + 28 * day), now)).toBeNull()
    expect(termSeconds('min', BigInt(now + 28 * day + 3600), now)).toBe(28 * day)
  })

  it('formats USDC and turns the gateway attestation into claim arguments', () => {
    expect(usdc(8_000_000n)).toBe('8')
    expect(usdc(613_698n)).toBe('0.6137')
    expect(usdc(57_500n)).toBe('0.0575')
    expect(usdc(7_671n)).toBe('0.0077')
    expect(attestationArg({ agentId: '7', agentChainId: 1, claimer: ME, nonce: '99', deadline: 5, signature: '0x01' })).toEqual({
      agentId: 7n,
      agentChainId: 1n,
      claimer: ME,
      nonce: 99n,
      deadline: 5n,
      signature: '0x01',
    })
  })
})
