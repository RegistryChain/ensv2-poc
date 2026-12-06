'use client'

import { useWallet } from '@root/providers/Wallet'
import React from 'react'

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`

export function WalletButton() {
  const { address, available, connect, disconnect } = useWallet()
  if (!available) {
    return (
      <a className="wallet-button" href="https://ethereum.org/wallets/find-wallet/" rel="noreferrer" target="_blank">
        Get a wallet
      </a>
    )
  }
  return address ? (
    <button className="wallet-button" data-connected onClick={disconnect} title="Disconnect" type="button">
      {shortAddress(address)}
    </button>
  ) : (
    <button className="wallet-button" onClick={() => void connect()} type="button">
      Connect wallet
    </button>
  )
}
