import { isAddress, type Address, type Hex } from 'viem'

import { label } from './register'

/**
 * Rent `<label>.universe.eth` as a real ENSv2 name through `UniverseRegistrar.claim` (docs/registrar.md, decision
 * 0044): the agent's owner picks the label, the gateway signs an attestation, the wallet approves the rent in USDC
 * and claims. Off until `NEXT_PUBLIC_UNIVERSE_REGISTRAR` holds the deployed registrar.
 */
const configured = process.env.NEXT_PUBLIC_UNIVERSE_REGISTRAR?.trim() ?? ''
export const REGISTRAR: Address | null = isAddress(configured) ? configured : null

export const USDC: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'

export const GRACE = 28 * 24 * 60 * 60
const MIN_TERM = 28 * 24 * 60 * 60
/** Left between the price read and the claim landing, so the term still ends before universe.eth does. */
const MARGIN = 60 * 60

/**
 * universe.eth is not renewed for the hackathon (Kutaibah, EID-806, 2026-12-06) and lapses on 2027-07-04, so a
 * name rented under it is sold only until then: the whole remaining period (the default), or the 28-day minimum.
 */
export type Term = 'whole' | 'min'

/** Seconds to rent for, ending before `parentExpiry`; null when less than 28 days remain. */
export function termSeconds(term: Term, parentExpiry: bigint, now: number): number | null {
  const whole = Number(parentExpiry) - now - MARGIN
  if (whole < MIN_TERM) return null
  return term === 'whole' ? whole : MIN_TERM
}

const attestationType = {
  type: 'tuple',
  components: [
    { name: 'agentId', type: 'uint256' },
    { name: 'agentChainId', type: 'uint256' },
    { name: 'claimer', type: 'address' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint64' },
    { name: 'signature', type: 'bytes' },
  ],
} as const

export const registrarAbi = [
  {
    type: 'function',
    name: 'claim',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'label', type: 'string' }, { name: 'duration', type: 'uint64' }, { name: 'att', ...attestationType }],
    outputs: [{ name: 'expires', type: 'uint64' }],
  },
  {
    type: 'function',
    name: 'price',
    stateMutability: 'view',
    inputs: [{ name: 'duration', type: 'uint64' }],
    outputs: [{ type: 'uint256' }],
  },
  { type: 'function', name: 'registry', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  {
    type: 'function',
    name: 'lastHolder',
    stateMutability: 'view',
    inputs: [{ name: 'labelhash', type: 'bytes32' }],
    outputs: [{ type: 'address' }],
  },
] as const

export const subregistryAbi = [
  {
    type: 'function',
    name: 'getParent',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: 'parent', type: 'address' }, { name: 'label', type: 'string' }],
  },
  {
    type: 'function',
    name: 'getExpiry',
    stateMutability: 'view',
    inputs: [{ name: 'anyId', type: 'uint256' }],
    outputs: [{ type: 'uint64' }],
  },
] as const

/** The registrar's label rule: `[a-z0-9-]`, 5 to 63 characters, no hyphen at either end. */
export const validRentLabel = (value: string) => /^[a-z0-9]([a-z0-9-]{3,61})[a-z0-9]$/.test(value)

/** A first suggestion from the agent's name, when it already fits the rule. */
export function suggestedLabel(name: string): string {
  const value = label(name).slice(0, 63).replace(/-+$/g, '')
  return validRentLabel(value) ? value : ''
}

/** Whether the label can be rented now by `claimer`, from the subregistry expiry and the registrar's last holder. */
export function availability(expiry: bigint, lastHolder: string, claimer: string, now: number): 'free' | 'grace' | 'taken' {
  if (expiry === 0n) return 'free'
  if (BigInt(now) < expiry) return 'taken'
  if (BigInt(now) < expiry + BigInt(GRACE) && lastHolder.toLowerCase() !== claimer.toLowerCase()) return 'grace'
  return 'free'
}

/** USDC units (6 decimals) as `8`, `16.5`, or `0.0575` below one USDC so a price in cents never shows as `0`. */
export const usdc = (units: bigint) =>
  (Number(units) / 1e6).toLocaleString('en-US', { maximumFractionDigits: units < 1_000_000n ? 4 : 2 })

export type Attestation = {
  agentId: string
  agentChainId: number
  claimer: Address
  nonce: string
  deadline: number
  signature: Hex
}

/** The attestation as `claim` takes it. */
export const attestationArg = (a: Attestation) => ({
  agentId: BigInt(a.agentId),
  agentChainId: BigInt(a.agentChainId),
  claimer: a.claimer,
  nonce: BigInt(a.nonce),
  deadline: BigInt(a.deadline),
  signature: a.signature,
})
