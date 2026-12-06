'use client'

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'

type Provider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
  on?(event: string, listener: (accounts: string[]) => void): void
  removeListener?(event: string, listener: (accounts: string[]) => void): void
}

type Wallet = {
  address: null | string
  hasWallet: boolean
  error: null | string
  connect(): Promise<void>
  disconnect(): void
}

const Ctx = createContext<Wallet | null>(null)

const provider = () => (typeof window === 'undefined' ? undefined : (window as { ethereum?: Provider }).ethereum)

/**
 * Login with the browser wallet (EIP-1193: MetaMask, Rabby, Coinbase Wallet...). The address is
 * enough to list what it owns, since ownership is public; the claim asks the wallet to sign a transaction.
 */
export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<null | string>(null)
  const [hasWallet, setHasWallet] = useState(true)
  const [error, setError] = useState<null | string>(null)

  useEffect(() => {
    const eth = provider()
    setHasWallet(Boolean(eth))
    if (!eth) {
      return
    }
    const onAccounts = (accounts: string[]) => setAddress(accounts[0] ?? null)
    eth.request({ method: 'eth_accounts' }).then((a) => onAccounts(a as string[]), () => {})
    eth.on?.('accountsChanged', onAccounts)
    return () => eth.removeListener?.('accountsChanged', onAccounts)
  }, [])

  const connect = useCallback(async () => {
    const eth = provider()
    if (!eth) {
      setHasWallet(false)
      return
    }
    setError(null)
    try {
      setAddress(((await eth.request({ method: 'eth_requestAccounts' })) as string[])[0] ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The wallet did not connect.')
    }
  }, [])

  const disconnect = useCallback(() => setAddress(null), [])

  return <Ctx.Provider value={{ address, hasWallet, error, connect, disconnect }}>{children}</Ctx.Provider>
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
  const { address, hasWallet, connect, disconnect } = useWallet()
  if (!hasWallet) {
    return (
      <a className="btn" href="https://ethereum.org/wallets/find-wallet/" rel="noreferrer" target="_blank">
        Get a wallet
      </a>
    )
  }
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
