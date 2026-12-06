import type { Metadata } from 'next'
import Link from 'next/link'
import React from 'react'

import { WalletButton, WalletProvider } from '@/wallet'

import './globals.css'

export const metadata: Metadata = {
  title: 'Agents on universe.eth',
  description: 'Every ERC-8004 agent on Ethereum has a name under universe.eth. Log in with your wallet and see yours.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProvider>
          <header>
            <Link className="logo" href="/">
              <span>universe</span>.eth
            </Link>
            <nav>
              <Link href="/">Agents</Link>
              <Link href="/mine">Your agents</Link>
              <Link href="/new">Create agent</Link>
            </nav>
            <WalletButton />
          </header>
          <main>{children}</main>
        </WalletProvider>
      </body>
    </html>
  )
}
