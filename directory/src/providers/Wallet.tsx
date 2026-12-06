'use client'

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'

type Eip1193 = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
  on?(event: 'accountsChanged', listener: (accounts: string[]) => void): void
  removeListener?(event: 'accountsChanged', listener: (accounts: string[]) => void): void
}

type WalletState = {
  /** The connected account, or null. */
  address: null | string
  /** False when the browser has no injected wallet (MetaMask, Rabby, Coinbase Wallet…). */
  available: boolean
  connect(): Promise<void>
  disconnect(): void
  error: null | string
}

const WalletContext = createContext<WalletState | null>(null)

const injected = (): Eip1193 | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { ethereum?: Eip1193 }).ethereum

/**
 * A plain injected-wallet connection (EIP-1193), no sign-in provider: the address is enough to
 * read public records. shortcut: no signed login (SIWE); add one before any write (claim, KYC).
 */
export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<null | string>(null)
  const [available, setAvailable] = useState(true)
  const [error, setError] = useState<null | string>(null)

  useEffect(() => {
    const eth = injected()
    setAvailable(Boolean(eth))
    if (!eth) {
      return
    }
    const onAccounts = (accounts: string[]) => setAddress(accounts[0] ?? null)
    // Already authorised accounts reconnect silently; eth_accounts never prompts.
    eth.request({ method: 'eth_accounts' }).then((a) => onAccounts(a as string[]), () => {})
    eth.on?.('accountsChanged', onAccounts)
    return () => eth.removeListener?.('accountsChanged', onAccounts)
  }, [])

  const connect = useCallback(async () => {
    const eth = injected()
    if (!eth) {
      setAvailable(false)
      return
    }
    setError(null)
    try {
      const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[]
      setAddress(accounts[0] ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The wallet refused the connection.')
    }
  }, [])

  const disconnect = useCallback(() => setAddress(null), [])

  return (
    <WalletContext.Provider value={{ address, available, connect, disconnect, error }}>
      {children}
    </WalletContext.Provider>
  )
}

export function useWallet(): WalletState {
  const wallet = useContext(WalletContext)
  if (!wallet) {
    throw new Error('useWallet needs a WalletProvider')
  }
  return wallet
}
