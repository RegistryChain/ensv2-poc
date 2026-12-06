import { WalletButton } from '@components/Wallet/WalletButton'
import { WalletProvider } from '@root/providers/Wallet'
import type { Metadata } from 'next'
import Link from 'next/link'
import React from 'react'

import { inter, robotoMono } from './fonts'

import './colors.scss'
import './globals.css'

export const metadata: Metadata = {
  title: 'Directory | ENSv2 POC',
  robots: { index: false },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html className={`${inter.variable} ${robotoMono.variable}`} lang="en">
      <body>
        <WalletProvider>
          <header className="site-header">
            <Link className="brand" href="/">
              Directory
            </Link>
            <nav>
              <Link href="/">All entities</Link>
              <Link href="/my-agents">My agents</Link>
            </nav>
            <WalletButton />
          </header>
          <main className="site-main">{children}</main>
        </WalletProvider>
      </body>
    </html>
  )
}
