'use client'

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

import { coinbaseConnector, type Connector, discoverInjected, type Provider, walletConnectConnector } from './connectors'

type Wallet = {
  address: null | string
  /** The logged-in wallet's EIP-1193 provider, to send transactions with. */
  provider: null | Provider
  error: null | string
  /** Opens the wallet picker. */
  connect(): Promise<void>
  disconnect(): void
}

const Ctx = createContext<Wallet | null>(null)

const LAST = 'universe.wallet'

/**
 * Login with a wallet (EIP-1193): a browser extension, Coinbase Smart Wallet or a mobile wallet over WalletConnect.
 * The address is enough to list what it owns, since ownership is public; the claim asks the wallet to sign.
 */
export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<null | string>(null)
  const [provider, setProvider] = useState<null | Provider>(null)
  const [error, setError] = useState<null | string>(null)
  const [picking, setPicking] = useState(false)
  const [injected, setInjected] = useState<Connector[]>([])
  const active = useRef<{ provider: Provider; off: () => void } | null>(null)

  useEffect(() => discoverInjected(setInjected), [])

  const all = useCallback(
    () => [...injected, coinbaseConnector, ...(walletConnectConnector ? [walletConnectConnector] : [])],
    [injected],
  )

  /** Use `provider` from now on; `ask` prompts the user, otherwise only an existing session is picked up. */
  const attach = useCallback(async (connector: Connector, ask: boolean) => {
    const provider = await connector.provider()
    const accounts = (await provider.request({ method: ask ? 'eth_requestAccounts' : 'eth_accounts' })) as string[]
    if (!accounts[0]) {
      return false
    }
    active.current?.off()
    const onAccounts = (list: string[]) => setAddress(list[0] ?? null)
    const onDisconnect = () => setAddress(null)
    provider.on?.('accountsChanged', onAccounts as (...args: never[]) => void)
    provider.on?.('disconnect', onDisconnect)
    active.current = {
      provider,
      off: () => {
        provider.removeListener?.('accountsChanged', onAccounts as (...args: never[]) => void)
        provider.removeListener?.('disconnect', onDisconnect)
      },
    }
    setAddress(accounts[0])
    setProvider(provider)
    localStorage.setItem(LAST, connector.id)
    return true
  }, [])

  // Pick the last wallet back up after a reload, without a prompt.
  const restored = useRef(false)
  useEffect(() => {
    const last = localStorage.getItem(LAST)
    const connector = last ? all().find((c) => c.id === last) : undefined
    if (restored.current || !connector) {
      return
    }
    restored.current = true
    attach(connector, false).catch(() => {})
  }, [all, attach])

  const pick = useCallback(
    async (connector: Connector) => {
      setError(null)
      setPicking(false)
      try {
        await attach(connector, true)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'The wallet did not connect.')
      }
    },
    [attach],
  )

  const connect = useCallback(async () => {
    setError(null)
    setPicking(true)
  }, [])

  const disconnect = useCallback(() => {
    const current = active.current
    active.current = null
    current?.off()
    void Promise.resolve(current?.provider.disconnect?.()).catch(() => {})
    localStorage.removeItem(LAST)
    setAddress(null)
    setProvider(null)
  }, [])

  return (
    <Ctx.Provider value={{ address, provider, error, connect, disconnect }}>
      {children}
      {picking && <WalletPicker connectors={all()} onClose={() => setPicking(false)} onPick={(c) => void pick(c)} />}
    </Ctx.Provider>
  )
}

function WalletPicker({
  connectors,
  onPick,
  onClose,
}: {
  connectors: Connector[]
  onPick(c: Connector): void
  onClose(): void
}) {
  const hasInjected = connectors.some((c) => c.id.startsWith('injected:'))
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div aria-label="Log in with a wallet" aria-modal className="modal" onClick={(e) => e.stopPropagation()} role="dialog">
        <div className="modal-head">
          <strong>Log in with a wallet</strong>
          <button aria-label="Close" className="btn btn-ghost" onClick={onClose} type="button">
            ×
          </button>
        </div>
        <ul className="wallets">
          {connectors.map((c) => (
            <li key={c.id}>
              <button onClick={() => onPick(c)} type="button">
                {/* eslint-disable-next-line @next/next/no-img-element -- wallets announce their icon as a data URI */}
                {c.icon ? <img alt="" src={c.icon} /> : <span className="wallet-dot" />}
                <span>
                  <strong>{c.name}</strong>
                  <small>{c.hint}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!hasInjected && (
          <p className="modal-foot">
            No browser wallet found.{' '}
            <a href="https://ethereum.org/wallets/find-wallet/" rel="noreferrer" target="_blank">
              Get one
            </a>{' '}
            or use another option above.
          </p>
        )}
      </div>
    </div>
  )
}

export function useWallet(): Wallet {
  const wallet = useContext(Ctx)
  if (!wallet) {
    throw new Error('useWallet outside WalletProvider')
  }
  return wallet
}

export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`

export function WalletButton() {
  const { address, connect, disconnect } = useWallet()
  return address ? (
    <button className="btn btn-ghost" onClick={disconnect} title="Log out" type="button">
      {short(address)}
    </button>
  ) : (
    <button className="btn" onClick={() => void connect()} type="button">
      Log in with wallet
    </button>
  )
}
