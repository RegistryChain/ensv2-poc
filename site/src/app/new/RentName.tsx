'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { createPublicClient, createWalletClient, custom, erc20Abi, http, labelhash, type Hex } from 'viem'
import { mainnet } from 'viem/chains'

import {
  attestationArg,
  availability,
  REGISTRAR,
  registrarAbi,
  subregistryAbi,
  suggestedLabel,
  termSeconds,
  usdc,
  USDC,
  validRentLabel,
  type Attestation,
  type Term,
} from '@/lib/rent'
import { useWallet } from '@/wallet'
import { MintOnchainSoon } from '@/components/MintOnchainSoon'

type State =
  | { kind: 'idle' }
  | { kind: 'busy'; note: string }
  | { kind: 'error'; message: string }
  | { kind: 'done'; name: string; expires: Date; hash: Hex }

const errorText = (err: unknown) =>
  err instanceof Error ? ((err as { shortMessage?: string }).shortMessage ?? err.message) : String(err)

/**
 * After the mint: rent a clean `<label>.universe.eth` for the new agent through UniverseRegistrar, at the
 * registrar's price. Renders nothing until the registrar is configured.
 */
export function RentName({ agentId, agentName, owner }: { agentId: string; agentName: string; owner: string }) {
  const { address, provider } = useWallet()
  const [label, setLabel] = useState(() => suggestedLabel(agentName))
  const [term, setTerm] = useState<Term>('whole')
  // universe.eth's own expiry, read once with the time it was read at: terms end before it.
  const [parent, setParent] = useState<{ expiry: bigint; readAt: number } | null>(null)
  const [price, setPrice] = useState<bigint | null>(null)
  const [free, setFree] = useState<'checking' | 'free' | 'grace' | 'taken' | null | { reserved: string }>(null)
  const [state, setState] = useState<State>({ kind: 'idle' })

  const reader = () => createPublicClient({ chain: mainnet, transport: provider ? custom(provider) : http() })

  const seconds = parent ? termSeconds(term, parent.expiry, parent.readAt) : null

  useEffect(() => {
    if (!REGISTRAR) return
    let live = true
    const client = reader()
    client
      .readContract({ address: REGISTRAR, abi: registrarAbi, functionName: 'registry' })
      .then((registry) => client.readContract({ address: registry, abi: subregistryAbi, functionName: 'getParent' }))
      .then(([registry, name]) =>
        client.readContract({ address: registry, abi: subregistryAbi, functionName: 'getExpiry', args: [BigInt(labelhash(name))] }),
      )
      .then((expiry) => live && setParent({ expiry, readAt: Math.floor(Date.now() / 1000) }))
      .catch(() => live && setParent(null))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the reader only changes with the provider
  }, [provider])

  useEffect(() => {
    if (!REGISTRAR || seconds === null) return
    let live = true
    reader()
      .readContract({ address: REGISTRAR, abi: registrarAbi, functionName: 'price', args: [BigInt(seconds)] })
      .then((p) => live && setPrice(p))
      .catch(() => live && setPrice(null))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the reader only changes with the provider
  }, [seconds, provider])

  // Is the label free? Read from the subregistry, half a second after typing stops.
  useEffect(() => {
    if (!REGISTRAR || !validRentLabel(label)) {
      setFree(null)
      return
    }
    let live = true
    setFree('checking')
    const timer = window.setTimeout(async () => {
      try {
        // Brands, DAOs and protected names are refused by the gateway; say so before the chain is read.
        const res = (await (await fetch(`/api/reserved/${label}`)).json().catch(() => ({}))) as { reserved?: null | string; message?: null | string }
        if (res.reserved && res.message) {
          if (live) setFree({ reserved: res.message })
          return
        }
        const client = reader()
        const hash = labelhash(label)
        const [registry, holder] = await Promise.all([
          client.readContract({ address: REGISTRAR!, abi: registrarAbi, functionName: 'registry' }),
          client.readContract({ address: REGISTRAR!, abi: registrarAbi, functionName: 'lastHolder', args: [hash] }),
        ])
        const expiry = await client.readContract({ address: registry, abi: subregistryAbi, functionName: 'getExpiry', args: [BigInt(hash)] })
        if (live) setFree(availability(expiry, holder, owner, Math.floor(Date.now() / 1000)))
      } catch {
        if (live) setFree(null)
      }
    }, 500)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the reader only changes with the provider
  }, [label, owner, provider])

  if (!REGISTRAR) return null

  const isOwner = !!address && address.toLowerCase() === owner.toLowerCase()

  async function rent() {
    if (!REGISTRAR || !provider || !address || price === null || !parent) return
    // Recomputed now, so the term still ends before universe.eth; it is never longer than the priced one.
    const duration = termSeconds(term, parent.expiry, Math.floor(Date.now() / 1000))
    if (duration === null) return
    try {
      setState({ kind: 'busy', note: 'Asking universe.eth to approve the name…' })
      const res = await fetch('/api/attest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label, agentId, claimer: address }),
      })
      const body = (await res.json()) as { attestation?: Attestation; message?: string }
      if (!res.ok || !body.attestation) throw new Error(body.message ?? `The name was refused (${res.status}).`)

      const wallet = createWalletClient({ account: address as Hex, chain: mainnet, transport: custom(provider) })
      const client = reader()
      if ((await wallet.getChainId()) !== mainnet.id) await wallet.switchChain({ id: mainnet.id })

      const allowance = await client.readContract({ address: USDC, abi: erc20Abi, functionName: 'allowance', args: [address as Hex, REGISTRAR] })
      if (allowance < price) {
        setState({ kind: 'busy', note: `Approve ${usdc(price)} USDC in your wallet…` })
        const approve = await wallet.writeContract({ address: USDC, abi: erc20Abi, functionName: 'approve', args: [REGISTRAR, price] })
        setState({ kind: 'busy', note: 'Waiting for the approval to confirm…' })
        await client.waitForTransactionReceipt({ hash: approve })
      }

      setState({ kind: 'busy', note: `Confirm the rent of ${label}.universe.eth in your wallet…` })
      const hash = await wallet.writeContract({
        address: REGISTRAR,
        abi: registrarAbi,
        functionName: 'claim',
        args: [label, BigInt(duration), attestationArg(body.attestation)],
      })
      setState({ kind: 'busy', note: 'Waiting for Ethereum to confirm the rent…' })
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('The rent failed on chain. No USDC was taken.')
      setState({ kind: 'done', name: `${label}.universe.eth`, expires: new Date(Date.now() + duration * 1000), hash })
    } catch (err) {
      setState({ kind: 'error', message: errorText(err) })
    }
  }

  if (state.kind === 'done') {
    return (
      <section className="rent">
        <h2>{state.name} is yours</h2>
        <p className="notice">
          Rented until {state.expires.toISOString().slice(0, 10)}, renewable.{' '}
          <a href={`https://etherscan.io/tx/${state.hash}`} rel="noreferrer" target="_blank">
            Transaction
          </a>
          {' · '}
          <a href={`https://app.ens.domains/${state.name}`} rel="noreferrer" target="_blank">
            Open in the ENS app
          </a>
        </p>
      </section>
    )
  }

  const busy = state.kind === 'busy'
  const ready = isOwner && validRentLabel(label) && free === 'free' && seconds !== null && price !== null && !busy
  const until = parent ? new Date(Number(parent.expiry) * 1000).toISOString().slice(0, 10) : null
  return (
    <section className="rent" id="claim">
      <h2>Claim a universe.eth name</h2>
      <p className="lede">
        Make it a real ENSv2 name you hold: <code>{validRentLabel(label) ? label : 'your-name'}.universe.eth</code>,
        paid in USDC, renewable, with a 28-day grace.
      </p>
      <div className="form">
        <label className="field">
          <span>Name</span>
          <input
            maxLength={63}
            onChange={(e) => setLabel(e.target.value.trim().toLowerCase())}
            placeholder="my-agent"
            value={label}
          />
          <small>
            {!label
              ? '5 to 63 of a-z, 0-9 and -.'
              : !validRentLabel(label)
                ? '5 to 63 of a-z, 0-9 and -, with no hyphen at either end.'
                : typeof free === 'object' && free
                  ? <>{free.reserved}. <Link href="/trust#reserved">Why?</Link></>
                  : free === 'checking'
                  ? 'Checking…'
                  : free === 'free'
                    ? 'Available.'
                    : free === 'grace'
                      ? 'Just expired; only its last holder can take it for 28 days.'
                      : free === 'taken'
                        ? 'Taken.'
                        : 'Could not check right now.'}
          </small>
        </label>
        <label className="field">
          <span>Term</span>
          <select onChange={(e) => setTerm(e.target.value as Term)} value={term}>
            <option value="whole">{until ? `Until ${until}` : 'Until universe.eth expires'}</option>
            <option value="min">28 days</option>
          </select>
          <small>
            {parent && seconds === null
              ? 'universe.eth expires in less than 28 days; names can no longer be rented.'
              : price === null
                ? 'Reading the price…'
                : `${usdc(price)} USDC, plus the Ethereum network fee. Names end with universe.eth on ${until}.`}
          </small>
        </label>
      </div>
      {state.kind === 'busy' && <p className="notice">{state.note}</p>}
      {state.kind === 'error' && <p className="notice error">{state.message}</p>}
      {!isOwner && <p className="notice">Log in with the wallet that owns this agent to claim its name.</p>}
      <p>
        <button className="btn" disabled={!ready} onClick={() => void rent()} type="button">
          {price === null ? 'Claim' : `Claim for ${usdc(price)} USDC`}
        </button>
        <MintOnchainSoon />
      </p>
    </section>
  )
}
