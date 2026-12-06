import type { Metadata } from 'next'
import { JetBrains_Mono, Space_Grotesk } from 'next/font/google'
import Link from 'next/link'
import React from 'react'

import { Logo } from '@/components/Logo'
import { WalletButton, WalletProvider } from '@/wallet'

import './globals.css'

const heading = Space_Grotesk({ subsets: ['latin'], variable: '--font-heading' })
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' })

export const metadata: Metadata = {
  title: 'Agents on universe.eth',
  description: 'Every ERC-8004 agent on Ethereum has a name under universe.eth. Log in with your wallet and see yours.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html className={`${heading.variable} ${mono.variable}`} lang="en">
      <body>
        <WalletProvider>
          <header>
            <Link aria-label="universe.eth home" className="logo" href="/">
              <Logo />
              <span>
                universe<em>.eth</em>
              </span>
            </Link>
            <nav>
              <Link href="/agents">Agents</Link>
              <Link href="/mine">Your agents</Link>
              <Link href="/new">Create agent</Link>
              <Link href="/trust">Trust</Link>
            </nav>
            <WalletButton />
          </header>
          <main>{children}</main>
        </WalletProvider>
      </body>
    </html>
  )
}
