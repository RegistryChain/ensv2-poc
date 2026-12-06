import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from 'viem'

import { chainLabel } from './chains'
import { UNIVERSE_PARENT } from './names'
import { GRACE, registrarAbi, usdc, validRentLabel } from './rent'

/**
 * Claim `<slug>.universe.eth` from the agent page (EID-817): the agent's owner rents the agent's own name through
 * `UniverseRegistrar.claim`, with an attestation from the gateway's label-only path (`{ label, claimer }`).
 * Only agents on the registrar's chain are attested, so only those show the button.
 */
export const CLAIM_CHAIN_ID = 1

const DAY = 24 * 60 * 60
const YEAR = 365 * DAY

/** 28 days to 10 years, the registrar's bounds; one year first. */
export const CLAIM_TERMS = [
  { label: '1 year', seconds: YEAR },
  { label: '28 days', seconds: 28 * DAY },
  { label: '2 years', seconds: 2 * YEAR },
  { label: '5 years', seconds: 5 * YEAR },
  { label: '10 years', seconds: 10 * YEAR },
]

/** Fetch a new attestation when less than this is left before its deadline. */
export const ATTESTATION_MARGIN = 60

/** The registrar's errors, so a revert reads by name. */
export const registrarErrorsAbi = [
  { type: 'error', name: 'InvalidLabel', inputs: [{ name: 'label', type: 'string' }] },
  { type: 'error', name: 'InvalidDuration', inputs: [{ name: 'duration', type: 'uint64' }] },
  { type: 'error', name: 'AttestationExpired', inputs: [{ name: 'deadline', type: 'uint64' }] },
  { type: 'error', name: 'WrongClaimer', inputs: [{ name: 'claimer', type: 'address' }] },
  { type: 'error', name: 'NonceUsed', inputs: [{ name: 'nonce', type: 'uint256' }] },
  { type: 'error', name: 'UnknownSigner', inputs: [{ name: 'signer', type: 'address' }] },
  {
    type: 'error',
    name: 'NotAgentOwner',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'owner', type: 'address' },
    ],
  },
  { type: 'error', name: 'NameNotAvailable', inputs: [{ name: 'label', type: 'string' }] },
  {
    type: 'error',
    name: 'InGracePeriod',
    inputs: [
      { name: 'label', type: 'string' },
      { name: 'lastHolder', type: 'address' },
    ],
  },
  { type: 'error', name: 'EnforcedPause', inputs: [] },
] as const

export const claimedEventAbi = [
  {
    type: 'event',
    name: 'Claimed',
    inputs: [
      { name: 'labelhash', type: 'bytes32', indexed: true },
      { name: 'label', type: 'string', indexed: false },
      { name: 'owner', type: 'address', indexed: true },
      { name: 'agentId', type: 'uint256', indexed: true },
      { name: 'agentChainId', type: 'uint256', indexed: false },
      { name: 'expires', type: 'uint64', indexed: false },
      { name: 'paid', type: 'uint256', indexed: false },
    ],
  },
] as const

export const claimAbi = [...registrarAbi, ...registrarErrorsAbi, ...claimedEventAbi] as const

/** Reads go to this RPC when set (a mainnet fork for rehearsal), else viem's public mainnet RPC. Public, no secret. */
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL?.trim() || undefined

export const subregistryOwnerAbi = [
  {
    type: 'function',
    name: 'getOwner',
    stateMutability: 'view',
    inputs: [{ name: 'anyId', type: 'uint256' }],
    outputs: [{ type: 'address' }],
  },
] as const

/** `acme-ops.universe.eth` → `acme-ops`. */
export const claimLabel = (universeName: string) => universeName.slice(0, -UNIVERSE_PARENT.length - 1)

/** What the logged-in wallet sees for an agent: nothing, a note, or the claim. */
export type Claimability = { kind: 'hidden' } | { kind: 'note'; text: string } | { kind: 'claimable'; label: string }

export function claimability(
  agent: { universeName: string; owner: string; chainId: null | number },
  viewer: null | string,
): Claimability {
  if (!viewer || !agent.owner || viewer.toLowerCase() !== agent.owner.toLowerCase()) return { kind: 'hidden' }
  if (agent.chainId !== CLAIM_CHAIN_ID) {
    return { kind: 'note', text: `Not claimable yet: this agent lives on ${agent.chainId ? chainLabel(agent.chainId) : 'another chain'}.` }
  }
  const label = claimLabel(agent.universeName)
  if (!validRentLabel(label)) {
    return { kind: 'note', text: 'Not claimable: the registrar takes names of 5 to 63 of a-z, 0-9 and -.' }
  }
  return { kind: 'claimable', label }
}

/** The name as the chain holds it, seen by `viewer`. Dates are unix seconds. */
export type NameState =
  | { kind: 'free' }
  | { kind: 'yours'; until: number }
  | { kind: 'held'; holder: string; until: number }
  /** Expired, within grace, and `viewer` is the last holder: Claim shows again. */
  | { kind: 'regain'; graceEnds: number }
  | { kind: 'grace'; graceEnds: number }

export function nameState(
  chain: { expiry: bigint; owner: string; lastHolder: string },
  viewer: string,
  now: number,
): NameState {
  const expiry = Number(chain.expiry)
  if (expiry === 0) return { kind: 'free' }
  const me = viewer.toLowerCase()
  if (now < expiry) {
    const holder = /^0x0{40}$/i.test(chain.owner) ? chain.lastHolder : chain.owner
    return holder.toLowerCase() === me ? { kind: 'yours', until: expiry } : { kind: 'held', holder, until: expiry }
  }
  if (now < expiry + GRACE) {
    return chain.lastHolder.toLowerCase() === me ? { kind: 'regain', graceEnds: expiry + GRACE } : { kind: 'grace', graceEnds: expiry + GRACE }
  }
  return { kind: 'free' }
}

export const canClaim = (state: NameState) => state.kind === 'free' || state.kind === 'regain'

/** Unix seconds as `2027-12-06`. */
export const day = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10)

/** Whether an attestation still has time to be sent. */
export const attestationFresh = (deadline: number, now: number) => deadline - ATTESTATION_MARGIN > now

/** "You need 8 USDC on Ethereum", or null when the balance covers the price. */
export const usdcShortfall = (balance: bigint, price: bigint) =>
  balance >= price ? null : `You need ${usdc(price)} USDC on Ethereum; this wallet holds ${usdc(balance)}.`

/** The gateway's own words for a refusal; a fallback when it gave none. */
export function refusalText(status: number, message: unknown): string {
  if (typeof message === 'string' && message.trim()) return message.trim()
  if (status === 403) return 'This wallet does not own the agent behind this name.'
  if (status === 404) return 'No agent has this name.'
  if (status === 409) return 'This name belongs to an agent on another chain.'
  if (status === 503 || status === 502) return 'The universe.eth gateway cannot sign claims right now. Try again later.'
  return 'universe.eth refused the claim.'
}

const REVERTS: Record<string, string> = {
  NameNotAvailable: 'This name is taken: someone already holds it.',
  InGracePeriod: 'This name just expired; only its last holder can take it during the 28-day grace.',
  AttestationExpired: 'The approval from universe.eth expired before the claim was sent. Try again.',
  NonceUsed: 'This approval from universe.eth was already used. Try again.',
  NotAgentOwner: 'This wallet is not the agent’s owner on chain.',
  WrongClaimer: 'The approval from universe.eth was made for another wallet.',
  UnknownSigner: 'The registrar does not trust the universe.eth signer yet. Claims open once it does.',
  EnforcedPause: 'Claims are paused right now.',
  InvalidLabel: 'The registrar does not take this name.',
  InvalidDuration: 'Pick a term between 28 days and 10 years.',
}

/** The registrar's error name when `err` is one of its reverts, else null. */
export function registrarRevert(err: unknown): null | string {
  if (!(err instanceof BaseError)) return null
  const revert = err.walk((e) => e instanceof ContractFunctionRevertedError)
  const name = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined
  return name && REVERTS[name] ? name : null
}

/** A wallet or contract error in plain words: the registrar's error by name, a cancel, or viem's short message. */
export function claimErrorText(err: unknown): string {
  const name = registrarRevert(err)
  if (name) return REVERTS[name]!
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return 'Cancelled in your wallet.'
    return err.shortMessage
  }
  return err instanceof Error ? err.message : String(err)
}
