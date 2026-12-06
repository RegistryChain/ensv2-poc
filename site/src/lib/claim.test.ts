import { BaseError, ContractFunctionRevertedError, encodeErrorResult, UserRejectedRequestError } from 'viem'
import { describe, expect, it } from 'vitest'

import {
  attestationFresh,
  canClaim,
  claimability,
  claimErrorText,
  claimLabel,
  CLAIM_TERMS,
  day,
  nameState,
  refusalText,
  registrarErrorsAbi,
  registrarRevert,
  usdcShortfall,
} from './claim'
import { GRACE } from './rent'

const ME = '0x1111111111111111111111111111111111111111'
const OTHER = '0x2222222222222222222222222222222222222222'
const ZERO = '0x0000000000000000000000000000000000000000'
const agent = { universeName: 'minara-ai-6888.universe.eth', owner: ME, chainId: 1 }

describe('claimability', () => {
  it('shows nothing to anyone but the owner, case-insensitively', () => {
    expect(claimability(agent, null)).toEqual({ kind: 'hidden' })
    expect(claimability(agent, OTHER)).toEqual({ kind: 'hidden' })
    expect(claimability({ ...agent, owner: ME.toUpperCase().replace('0X', '0x') }, ME)).toEqual({
      kind: 'claimable',
      label: 'minara-ai-6888',
    })
  })

  it('tells the owner of an agent on another chain why there is no button', () => {
    expect(claimability({ ...agent, chainId: 8453 }, ME)).toEqual({
      kind: 'note',
      text: 'Not claimable yet: this agent lives on Base.',
    })
  })

  it('does not offer a name the registrar would refuse', () => {
    expect(claimability({ ...agent, universeName: 'acme.universe.eth' }, ME).kind).toBe('note')
  })

  it('claims the agent’s own slug under universe.eth', () => {
    expect(claimLabel('acme-ops.universe.eth')).toBe('acme-ops')
  })
})

describe('nameState', () => {
  const now = 1_000_000

  it('reads free, yours and held while live', () => {
    expect(nameState({ expiry: 0n, owner: ZERO, lastHolder: ZERO }, ME, now)).toEqual({ kind: 'free' })
    expect(nameState({ expiry: BigInt(now + 10), owner: ME, lastHolder: ME }, ME, now)).toEqual({ kind: 'yours', until: now + 10 })
    expect(nameState({ expiry: BigInt(now + 10), owner: OTHER, lastHolder: OTHER }, ME, now)).toEqual({
      kind: 'held',
      holder: OTHER,
      until: now + 10,
    })
  })

  it('gives the last holder Claim during grace, and everyone else the grace end', () => {
    const lapsed = { expiry: BigInt(now - 10), owner: ZERO, lastHolder: ME }
    expect(nameState(lapsed, ME, now)).toEqual({ kind: 'regain', graceEnds: now - 10 + GRACE })
    expect(nameState(lapsed, OTHER, now)).toEqual({ kind: 'grace', graceEnds: now - 10 + GRACE })
    expect(nameState({ ...lapsed, expiry: BigInt(now - GRACE - 1) }, OTHER, now)).toEqual({ kind: 'free' })
  })

  it('only free and regain can claim', () => {
    expect(canClaim({ kind: 'free' })).toBe(true)
    expect(canClaim({ kind: 'regain', graceEnds: 1 })).toBe(true)
    expect(canClaim({ kind: 'yours', until: 1 })).toBe(false)
    expect(canClaim({ kind: 'grace', graceEnds: 1 })).toBe(false)
  })
})

describe('claim steps', () => {
  it('offers 28 days to 10 years, one year first', () => {
    expect(CLAIM_TERMS[0]!.seconds).toBe(365 * 86400)
    expect(Math.min(...CLAIM_TERMS.map((t) => t.seconds))).toBe(28 * 86400)
    expect(Math.max(...CLAIM_TERMS.map((t) => t.seconds))).toBe(3650 * 86400)
  })

  it('asks for a new attestation in the last minute before its deadline', () => {
    expect(attestationFresh(1000, 900)).toBe(true)
    expect(attestationFresh(1000, 950)).toBe(false)
    expect(attestationFresh(1000, 1001)).toBe(false)
  })

  it('names the USDC shortfall', () => {
    expect(usdcShortfall(8_000_000n, 8_000_000n)).toBeNull()
    expect(usdcShortfall(0n, 8_000_000n)).toBe('You need 8 USDC on Ethereum; this wallet holds 0.')
  })

  it('shows the gateway’s own words, with a fallback per status', () => {
    expect(refusalText(403, '0xdead does not own the agent behind acme-ops.universe.eth')).toBe(
      '0xdead does not own the agent behind acme-ops.universe.eth',
    )
    expect(refusalText(409, undefined)).toBe('This name belongs to an agent on another chain.')
    expect(refusalText(503, '')).toMatch(/cannot sign claims/)
  })

  it('reads a registrar revert by name, and a wallet cancel as a cancel', () => {
    const data = encodeErrorResult({ abi: registrarErrorsAbi, errorName: 'NameNotAvailable', args: ['acme-ops'] })
    const revert = new BaseError('reverted', {
      cause: new ContractFunctionRevertedError({ abi: registrarErrorsAbi, data, functionName: 'claim' }),
    })
    expect(registrarRevert(revert)).toBe('NameNotAvailable')
    expect(claimErrorText(revert)).toBe('This name is taken: someone already holds it.')

    const paused = new ContractFunctionRevertedError({
      abi: registrarErrorsAbi,
      data: encodeErrorResult({ abi: registrarErrorsAbi, errorName: 'EnforcedPause' }),
      functionName: 'claim',
    })
    expect(claimErrorText(paused)).toBe('Claims are paused right now.')

    expect(claimErrorText(new UserRejectedRequestError(new Error('no')))).toBe('Cancelled in your wallet.')
    expect(registrarRevert(new Error('other'))).toBeNull()
  })

  it('formats a unix date as a day', () => {
    expect(day(1_796_515_200)).toBe('2026-12-06')
  })
})
