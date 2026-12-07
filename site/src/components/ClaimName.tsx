'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import {
  createPublicClient,
  createWalletClient,
  custom,
  erc20Abi,
  http,
  labelhash,
  parseEventLogs,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { mainnet } from 'viem/chains'

import {
  attestationFresh,
  canClaim,
  claimability,
  claimAbi,
  claimErrorText,
  CLAIM_TERMS,
  day,
  nameState,
  refusalText,
  registrarRevert,
  RPC_URL,
  subregistryOwnerAbi,
  usdcShortfall,
  type NameState,
} from '@/lib/claim'
import { RentName } from '@/app/new/RentName'
import { UNIVERSE_PARENT } from '@/lib/names'
import { attestationArg, REGISTRAR, registrarAbi, subregistryAbi, usdc, USDC, type Attestation } from '@/lib/rent'
import { short, useWallet } from '@/wallet'
import { MintOnchainSoon } from './MintOnchainSoon'

type Step =
  | { kind: 'idle' }
  | { kind: 'busy'; note: string }
  | { kind: 'error'; message: string }
  | { kind: 'done'; until: number; hash: Hex }

const reader = () => createPublicClient({ chain: mainnet, transport: http(RPC_URL) }) as PublicClient
const now = () => Math.floor(Date.now() / 1000)

/** The name's owner, expiry and last holder: the subregistry for the first two, the registrar for the last. */
async function readName(client: PublicClient, registrar: Address, label: string, viewer: string): Promise<NameState> {
  const hash = labelhash(label)
  const registry = await client.readContract({ address: registrar, abi: registrarAbi, functionName: 'registry' })
  const [expiry, owner, lastHolder] = await Promise.all([
    client.readContract({ address: registry, abi: subregistryAbi, functionName: 'getExpiry', args: [BigInt(hash)] }),
    client.readContract({ address: registry, abi: subregistryOwnerAbi, functionName: 'getOwner', args: [BigInt(hash)] }),
    client.readContract({ address: registrar, abi: registrarAbi, functionName: 'lastHolder', args: [hash] }),
  ])
  return nameState({ expiry, owner, lastHolder }, viewer, now())
}

/** The gateway's attestation for `{ label, claimer }`; its refusal in words otherwise. */
async function attest(label: string, claimer: Address): Promise<Attestation> {
  const res = await fetch('/api/attest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label, claimer }),
  })
  const body = (await res.json().catch(() => ({}))) as { attestation?: Attestation; message?: unknown }
  if (!res.ok || !body.attestation) throw new Error(refusalText(res.status, body.message))
  return body.attestation
}

/**
 * Claim `<slug>.universe.eth` for the logged-in owner of an agent on Ethereum: attestation from the gateway, exact
 * USDC approval, `claim` on UniverseRegistrar. Shows who holds the name and until when. `compact` (on /mine) shows
 * the state and links to the agent page for the claim itself.
 */
export function ClaimName({
  agent,
  compact = false,
}: {
  agent: { universeName: string; owner: string; chainId: null | number; agentId?: null | string }
  compact?: boolean
}) {
  const { address, provider } = useWallet()
  const can = claimability(agent, address)
  const label = can.kind === 'claimable' ? can.label : null
  const name = label ? `${label}.${UNIVERSE_PARENT}` : agent.universeName
  const [state, setState] = useState<NameState | 'loading' | 'error'>('loading')
  const [term, setTerm] = useState(CLAIM_TERMS[0]!.seconds)
  const [price, setPrice] = useState<bigint | null>(null)
  const [step, setStep] = useState<Step>({ kind: 'idle' })

  useEffect(() => {
    if (!REGISTRAR || !label || !address) return
    let live = true
    setState('loading')
    readName(reader(), REGISTRAR, label, address)
      .then((s) => live && setState(s))
      .catch(() => live && setState('error'))
    return () => {
      live = false
    }
  }, [label, address])

  useEffect(() => {
    if (!REGISTRAR || !label || compact) return
    let live = true
    setPrice(null)
    reader()
      .readContract({ address: REGISTRAR, abi: registrarAbi, functionName: 'price', args: [BigInt(term)] })
      .then((p) => live && setPrice(p))
      .catch(() => live && setPrice(null))
    return () => {
      live = false
    }
  }, [label, term, compact])

  if (can.kind === 'hidden') return null
  if (can.kind === 'note') return <p className="notice claim-note">{can.text}</p>
  if (!REGISTRAR) return <p className="notice claim-note">Claiming {name} opens here soon.</p>
  // The owner picks any free <label>.universe.eth for this agent, its own name suggested (owner's call, 2026-12-06).
  if (!compact && agent.agentId && label) return <RentName agentId={agent.agentId} agentName={label} owner={agent.owner} />

  async function claim() {
    if (!REGISTRAR || !provider || !address || !label || price === null) return
    const registrar = REGISTRAR
    const account = address as Address
    const client = reader()
    const wallet = createWalletClient({ account, chain: mainnet, transport: custom(provider) })
    const say = (note: string) => setStep({ kind: 'busy', note })
    try {
      // 1. Ethereum, or stop.
      if ((await wallet.getChainId()) !== mainnet.id) {
        say('Switch your wallet to Ethereum…')
        try {
          await wallet.switchChain({ id: mainnet.id })
        } catch {
          setStep({ kind: 'error', message: 'Your wallet stayed on another network. Switch it to Ethereum to claim.' })
          return
        }
      }

      // 2. The gateway vouches that this wallet owns the agent behind the name.
      say('Asking universe.eth to sign your claim…')
      let att = await attest(label, account)

      // 3. Enough USDC, and an allowance for exactly the price.
      say('Checking your USDC…')
      const [balance, allowance] = await Promise.all([
        client.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [account] }),
        client.readContract({ address: USDC, abi: erc20Abi, functionName: 'allowance', args: [account, registrar] }),
      ])
      const shortfall = usdcShortfall(balance, price)
      if (shortfall) {
        setStep({ kind: 'error', message: shortfall })
        return
      }
      if (allowance < price) {
        say(`Approve ${usdc(price)} USDC in your wallet (this exact amount, once)…`)
        const approve = await wallet.writeContract({ address: USDC, abi: erc20Abi, functionName: 'approve', args: [registrar, price] })
        say('Waiting for the approval to confirm…')
        const receipt = await client.waitForTransactionReceipt({ hash: approve })
        if (receipt.status !== 'success') throw new Error('The USDC approval failed on chain.')
      }

      // 4. The claim, with a fresh attestation when the old one is about to lapse (a used nonce is refused on chain).
      if (!attestationFresh(att.deadline, now())) {
        say('That took a while; asking universe.eth for a fresh signature…')
        att = await attest(label, account)
      }
      const args = [label, BigInt(term), attestationArg(att)] as const
      try {
        await client.simulateContract({ account, address: registrar, abi: claimAbi, functionName: 'claim', args })
      } catch (err) {
        // Stop on the registrar's own refusals; anything else (a node a block behind) is left to the wallet.
        if (registrarRevert(err)) throw err
      }
      say(`Confirm the claim of ${name} in your wallet…`)
      const hash = await wallet.writeContract({ address: registrar, abi: claimAbi, functionName: 'claim', args })
      say('Waiting for Ethereum to confirm the claim…')
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('The claim failed on chain. No USDC was taken.')

      // 5. Done: the expiry from the Claimed event, then the name as the chain now holds it.
      const [claimed] = parseEventLogs({ abi: claimAbi, logs: receipt.logs, eventName: 'Claimed' })
      const until = claimed ? Number(claimed.args.expires) : now() + term
      setStep({ kind: 'done', until, hash })
      setState({ kind: 'yours', until })
      readName(client, registrar, label, account)
        .then((s) => s.kind === 'yours' && setState(s))
        .catch(() => {})
    } catch (err) {
      setStep({ kind: 'error', message: claimErrorText(err) })
    }
  }

  if (step.kind === 'done') {
    return (
      <p className="notice claim-note">
        Claimed. <strong>{name}</strong> is yours until {day(step.until)}.{' '}
        <a href={`https://etherscan.io/tx/${step.hash}`} rel="noreferrer" target="_blank">
          View on Etherscan
        </a>
      </p>
    )
  }
  if (state === 'loading') return <p className="notice claim-note">Reading {name} on Ethereum…</p>
  if (state === 'error') return <p className="notice claim-note">Could not read {name} on Ethereum right now.</p>
  if (state.kind === 'yours') return <p className="notice claim-note">Yours until {day(state.until)}.</p>
  if (state.kind === 'held') {
    return (
      <p className="notice claim-note">
        Held by <code>{short(state.holder)}</code> until {day(state.until)}.
      </p>
    )
  }
  if (state.kind === 'grace') return <p className="notice claim-note">In grace until {day(state.graceEnds)}.</p>

  // Free, or expired within grace and this wallet was its last holder.
  const lapsed = state.kind === 'regain' ? ` It lapsed; it stays yours to take back until ${day(state.graceEnds)}.` : ''
  if (compact) {
    return (
      <p className="claim-note">
        <Link className="btn" href={`/agent/${agent.universeName}#claim`}>
          Claim {name}
        </Link>
      </p>
    )
  }
  const busy = step.kind === 'busy'
  return (
    <section className="rent" id="claim">
      <h2>Claim {name}</h2>
      <p className="lede">
        Make it a real ENSv2 name this wallet holds, rented in USDC, with a 28-day grace.{lapsed}
      </p>
      <div className="form">
        <label className="field">
          <span>Term</span>
          <select disabled={busy} onChange={(e) => setTerm(Number(e.target.value))} value={term}>
            {CLAIM_TERMS.map((t) => (
              <option key={t.seconds} value={t.seconds}>
                {t.label}
              </option>
            ))}
          </select>
          <small>{price === null ? 'Reading the price…' : `${usdc(price)} USDC, plus the Ethereum network fee.`}</small>
        </label>
      </div>
      {busy && <p className="notice">{step.note}</p>}
      {step.kind === 'error' && <p className="notice error">{step.message}</p>}
      <p>
        <button className="btn" disabled={busy || price === null || !canClaim(state)} onClick={() => void claim()} type="button">
          Claim {name}
        </button>
        <MintOnchainSoon />
      </p>
    </section>
  )
}
