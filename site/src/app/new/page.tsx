'use client'

import Link from 'next/link'
import React, { useEffect, useState } from 'react'
import { createPublicClient, createWalletClient, custom, http, type Hex } from 'viem'
import { mainnet } from 'viem/chains'

import type { AgentPage } from '@/lib/agents'
import {
  agentUri,
  emptyForm,
  expectedUniverseName,
  formError,
  IDENTITY_REGISTRY,
  identityRegistryAbi,
  mintedAgentId,
  registrationFile,
  TRUSTS,
  type AgentForm,
} from '@/lib/register'
import { short, useWallet } from '@/wallet'

import { RentName } from './RentName'

const STEPS = ['Basics', 'Services', 'Capabilities', 'Profile', 'Review'] as const

/** A sent mint, kept across reloads so a closed tab resumes waiting and never sends a second one. */
const PENDING = 'universe.create'
type Sent = { hash: Hex; owner: string; name: string; agentId?: string; form?: AgentForm; linked?: Hex }

type Status =
  | { kind: 'idle' }
  | { kind: 'busy'; note: string }
  | { kind: 'error'; message: string }

/**
 * Create an ERC-8004 agent on Ethereum mainnet, /form-ai's steps adapted: Basics, Services, Capabilities,
 * Profile, Review. The wallet signs one `register(agentURI)`; the file travels on chain as a data URI. The agent
 * index then gives it `<name>-<agentId>.universe.eth`, which this page waits for before calling it live.
 */
export default function CreateAgentPage() {
  const { address, provider, connect } = useWallet()
  const [form, setForm] = useState<AgentForm>(emptyForm)
  const [step, setStep] = useState(0)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [sent, setSent] = useState<Sent | null>(null)

  const set = <K extends keyof AgentForm>(key: K, value: AgentForm[K]) => setForm((f) => ({ ...f, [key]: value }))
  const error = formError(form)

  useEffect(() => {
    const saved = localStorage.getItem(PENDING)
    if (saved) {
      setSent(JSON.parse(saved) as Sent)
    }
  }, [])

  const keep = (next: Sent | null) => {
    setSent(next)
    if (next) {
      localStorage.setItem(PENDING, JSON.stringify(next))
    } else {
      localStorage.removeItem(PENDING)
    }
  }

  // Wait for the receipt of a sent mint (also after a reload), then read the new agentId from it.
  useEffect(() => {
    if (!sent || sent.agentId) {
      return
    }
    let live = true
    setStatus({ kind: 'busy', note: 'Waiting for Ethereum to confirm the transaction…' })
    // The wallet may not be back yet after a reload; a public RPC reads the receipt just as well.
    const client = createPublicClient({ chain: mainnet, transport: provider ? custom(provider) : http() })
    client
      .waitForTransactionReceipt({ hash: sent.hash })
      .then((receipt) => {
        if (receipt.status !== 'success') {
          throw new Error('The transaction failed on chain. Nothing was created; you can try again.')
        }
        return mintedAgentId(receipt.logs, sent.owner)
      })
      .then((agentId) => {
        if (live) {
          keep({ ...sent, agentId: agentId.toString() })
          setStatus({ kind: 'idle' })
        }
      })
      .catch((err: unknown) => {
        if (live) {
          setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      })
    return () => {
      live = false
    }
  }, [sent, provider])

  async function create() {
    if (!address || !provider) {
      await connect()
      return
    }
    if (error) {
      setStatus({ kind: 'error', message: error })
      return
    }
    try {
      setStatus({ kind: 'busy', note: 'Switching your wallet to Ethereum…' })
      const wallet = createWalletClient({ account: address as Hex, chain: mainnet, transport: custom(provider) })
      if ((await wallet.getChainId()) !== mainnet.id) {
        await wallet.switchChain({ id: mainnet.id })
      }
      setStatus({ kind: 'busy', note: 'Confirm the transaction in your wallet…' })
      const hash = await wallet.writeContract({
        address: IDENTITY_REGISTRY,
        abi: identityRegistryAbi,
        functionName: 'register',
        args: [agentUri(registrationFile(form))],
      })
      keep({ hash, owner: address, name: form.name.trim(), form })
    } catch (err) {
      const message = err instanceof Error ? (err as { shortMessage?: string }).shortMessage ?? err.message : String(err)
      setStatus({ kind: 'error', message })
    }
  }

  if (sent) {
    return (
      <Created
        onLinked={(linked) => keep({ ...sent, linked })}
        onRetry={() => keep({ ...sent })}
        onReset={() => (keep(null), setForm(emptyForm), setStep(0), setStatus({ kind: 'idle' }))}
        sent={sent}
        status={status}
      />
    )
  }

  return (
    <>
      <h1>Create an agent</h1>
      <p className="lede">
        Register a new ERC-8004 agent on Ethereum. It gets its name under <code>universe.eth</code> as soon as it is
        indexed.
      </p>
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li className={i === step ? 'on' : ''} key={s}>
            <button onClick={() => setStep(i)} type="button">
              {i + 1}. {s}
            </button>
          </li>
        ))}
      </ol>

      <div className="form">
        {step === 0 && (
          <>
            <Field hint="Shown everywhere the agent is listed. It also makes its name." label="Name" required>
              <input maxLength={80} onChange={(e) => set('name', e.target.value)} placeholder="My AI Agent" value={form.name} />
            </Field>
            <Field label="Description">
              <textarea
                onChange={(e) => set('description', e.target.value)}
                placeholder="In a sentence or two, what does your agent do?"
                rows={3}
                value={form.description}
              />
            </Field>
            <Field hint="An https:// link to a square image." label="Image">
              <input onChange={(e) => set('image', e.target.value)} placeholder="https://…/avatar.png" value={form.image} />
            </Field>
          </>
        )}

        {step === 1 && (
          <>
            <Field label="MCP endpoint">
              <input onChange={(e) => set('mcp', e.target.value)} placeholder="https://my-agent.example/mcp" value={form.mcp} />
            </Field>
            <Field hint="Comma-separated." label="MCP tools">
              <input onChange={(e) => set('mcpTools', e.target.value)} placeholder="analyze_data, generate_report" value={form.mcpTools} />
            </Field>
            <Field label="A2A endpoint">
              <input onChange={(e) => set('a2a', e.target.value)} placeholder="https://my-agent.example/.well-known/agent-card.json" value={form.a2a} />
            </Field>
            <Field hint="Comma-separated." label="A2A skills">
              <input onChange={(e) => set('a2aSkills', e.target.value)} placeholder="research, summarise" value={form.a2aSkills} />
            </Field>
          </>
        )}

        {step === 2 && (
          <>
            <fieldset>
              <legend>Trust models</legend>
              {TRUSTS.map((t) => (
                <label className="check" key={t.type}>
                  <input
                    checked={form.trusts.includes(t.type)}
                    onChange={(e) =>
                      set('trusts', e.target.checked ? [...form.trusts, t.type] : form.trusts.filter((x) => x !== t.type))
                    }
                    type="checkbox"
                  />
                  <span>
                    <strong>{t.label}</strong> <small>{t.hint}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <label className="check">
              <input checked={form.x402} onChange={(e) => set('x402', e.target.checked)} type="checkbox" />
              <span>
                <strong>Accepts x402 payments</strong> <small>Clients can pay the agent per request over HTTP.</small>
              </span>
            </label>
          </>
        )}

        {step === 3 && (
          <>
            <Field label="Website">
              <input onChange={(e) => set('website', e.target.value)} placeholder="https://my-agent.example" value={form.website} />
            </Field>
            <Field hint="Public: anyone can read it." label="Email">
              <input onChange={(e) => set('email', e.target.value)} placeholder="hello@my-agent.example" value={form.email} />
            </Field>
            <Field label="X">
              <input onChange={(e) => set('x', e.target.value)} placeholder="@my_agent" value={form.x} />
            </Field>
            <Field label="GitHub">
              <input onChange={(e) => set('github', e.target.value)} placeholder="my-agent" value={form.github} />
            </Field>
          </>
        )}

        {step === 4 && (
          <>
            <dl className="record">
              <dt>Name</dt>
              <dd>{form.name.trim() || 'Not set'}</dd>
              <dt>universe.eth name</dt>
              <dd>
                <code>{expectedUniverseName(form.name, '<agentId>')}</code>
              </dd>
              <dt>Network</dt>
              <dd>Ethereum</dd>
              <dt>Owner</dt>
              <dd>{address ? <code>{address}</code> : 'The wallet you log in with'}</dd>
            </dl>
            <details>
              <summary>Registration file</summary>
              <pre>{JSON.stringify(registrationFile(form), null, 2)}</pre>
            </details>
            <p className="notice">
              One transaction from your wallet. You pay the Ethereum network fee. The file is stored on chain, so
              everything in it is public and permanent.
            </p>
          </>
        )}
      </div>

      {status.kind === 'error' && <p className="notice error">{status.message}</p>}
      {status.kind === 'busy' && <p className="notice">{status.note}</p>}

      <div className="pager">
        {step > 0 ? (
          <button className="btn btn-ghost" onClick={() => setStep(step - 1)} type="button">
            Back
          </button>
        ) : (
          <span />
        )}
        {step < STEPS.length - 1 ? (
          <button className="btn" onClick={() => setStep(step + 1)} type="button">
            Next
          </button>
        ) : (
          <button className="btn" disabled={status.kind === 'busy' || (!!address && !!error)} onClick={() => void create()} type="button">
            {address ? 'Create agent' : 'Log in with wallet'}
          </button>
        )}
      </div>
      {step === STEPS.length - 1 && error && <p className="notice error">{error}</p>}
    </>
  )
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>
        {label}
        {required ? ' *' : ''}
      </span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

/** After the mint: the transaction, the agentId, and the universe.eth name once the index serves it. */
function Created({
  sent,
  status,
  onRetry,
  onReset,
  onLinked,
}: {
  sent: Sent
  status: Status
  onRetry(): void
  onReset(): void
  onLinked(hash: Hex): void
}) {
  const [live, setLive] = useState<null | string>(null)
  const { address, provider, connect } = useWallet()
  const [linking, setLinking] = useState<Status>({ kind: 'idle' })

  // ENSIP-25's other half: the agent's own record names its ENS name. Same file, re-sent with setAgentURI.
  async function link() {
    if (!address || !provider) {
      await connect()
      return
    }
    if (!sent.form || !sent.agentId || !live) {
      return
    }
    try {
      setLinking({ kind: 'busy', note: 'Confirm the transaction in your wallet…' })
      const wallet = createWalletClient({ account: address as Hex, chain: mainnet, transport: custom(provider) })
      if ((await wallet.getChainId()) !== mainnet.id) {
        await wallet.switchChain({ id: mainnet.id })
      }
      const hash = await wallet.writeContract({
        address: IDENTITY_REGISTRY,
        abi: identityRegistryAbi,
        functionName: 'setAgentURI',
        args: [BigInt(sent.agentId), agentUri(registrationFile(sent.form, { name: live, agentId: sent.agentId }))],
      })
      onLinked(hash)
      setLinking({ kind: 'idle' })
    } catch (err) {
      const message = err instanceof Error ? (err as { shortMessage?: string }).shortMessage ?? err.message : String(err)
      setLinking({ kind: 'error', message })
    }
  }

  // The index picks new Ethereum agents up every 10 minutes; ask the gateway until it lists this one.
  useEffect(() => {
    if (!sent.agentId) {
      return
    }
    let stop = false
    const check = async () => {
      const r = await fetch(`/api/owned?owner=${sent.owner}`).catch(() => null)
      const page = r?.ok ? ((await r.json()) as AgentPage) : null
      const found = page?.agents.find((a) => a.chainId === mainnet.id && a.agentId === sent.agentId)
      if (found && !stop) {
        setLive(found.universeName)
      }
      return Boolean(found)
    }
    let timer: number | undefined
    const loop = async () => {
      if (!stop && !(await check())) {
        timer = window.setTimeout(loop, 20_000)
      }
    }
    void loop()
    return () => {
      stop = true
      window.clearTimeout(timer)
    }
  }, [sent])

  const tx = `https://etherscan.io/tx/${sent.hash}`
  return (
    <>
      <h1>{sent.agentId ? `${sent.name} is on Ethereum` : `Creating ${sent.name}`}</h1>
      <dl className="record">
        <dt>Transaction</dt>
        <dd>
          <a href={tx} rel="noreferrer" target="_blank">
            {short(sent.hash)}
          </a>
        </dd>
        <dt>ERC-8004 agent ID</dt>
        <dd>{sent.agentId ?? 'waiting for confirmation'}</dd>
        {sent.agentId && (
          <>
            <dt>universe.eth name</dt>
            <dd>
              <code>{live ?? expectedUniverseName(sent.name, sent.agentId)}</code>
            </dd>
          </>
        )}
      </dl>
      {status.kind === 'busy' && <p className="notice">{status.note}</p>}
      {status.kind === 'error' && <p className="notice error">{status.message}</p>}
      {sent.agentId &&
        (live ? (
          <p className="notice">
            The name resolves now. <Link href={`/agent/${live}`}>Open the agent</Link>
          </p>
        ) : (
          <p className="notice">
            Indexing. New Ethereum agents are picked up every 10 minutes, then the name resolves anywhere ENS works.
            You can leave this page; the agent shows under <Link href="/mine">Your agents</Link>.
          </p>
        ))}
      {sent.agentId && live && sent.form && (
        <div className="notice">
          {sent.linked ? (
            <p>
              Agent record now lists <code>{live}</code>.{' '}
              <a href={`https://etherscan.io/tx/${sent.linked}`} rel="noreferrer" target="_blank">
                {short(sent.linked)}
              </a>
            </p>
          ) : (
            <p>
              <button className="btn" disabled={linking.kind === 'busy'} onClick={() => void link()} type="button">
                Link this ENS name in the agent record
              </button>{' '}
              <small>One more transaction: the ERC-8004 record gets the same file plus its ENS name.</small>
            </p>
          )}
          {linking.kind === 'busy' && <p>{linking.note}</p>}
        </div>
      )}
      {linking.kind === 'error' && <p className="notice error">{linking.message}</p>}
      {sent.agentId && <RentName agentId={sent.agentId} agentName={sent.name} owner={sent.owner} />}
      {status.kind === 'error' && !sent.agentId && (
        <p>
          {/* Check the same transaction again first: starting over while it is still pending would mint twice. */}
          <button className="btn" onClick={onRetry} type="button">
            Check again
          </button>{' '}
          <button className="btn btn-ghost" onClick={onReset} type="button">
            Start over
          </button>
        </p>
      )}
      {sent.agentId && (
        <p>
          <button className="btn btn-ghost" onClick={onReset} type="button">
            Create another agent
          </button>
        </p>
      )}
    </>
  )
}
