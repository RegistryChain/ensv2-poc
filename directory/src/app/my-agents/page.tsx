'use client'

import { DirectoryTable } from '@components/blocks/EntitiesTable/DirectoryTable'
import { DirectoryUnavailable } from '@components/blocks/EntitiesTable/DirectoryUnavailable'
import classes from '@components/blocks/EntitiesTable/index.module.scss'
import { shortAddress } from '@components/Wallet/WalletButton'
import { useWallet } from '@root/providers/Wallet'
import type { DirectoryResults } from '@utilities/directory/getDirectoryResults'
import React, { useEffect, useState } from 'react'

import { robotoMono } from '../fonts'
import { loadOwnedAgents } from '../directory/actions'

export default function MyAgentsPage() {
  const { address, connect, error } = useWallet()
  const [result, setResult] = useState<DirectoryResults | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    setResult(null)
    if (!address) {
      return
    }
    let live = true
    loadOwnedAgents(address)
      .catch((): DirectoryResults => ({ status: 'unavailable' }))
      .then((r) => live && setResult(r))
    return () => {
      live = false
    }
  }, [address, reload])

  return (
    <div className={classes.directory}>
      <div className={`${classes.root} ${robotoMono.variable}`} data-color-theme="entity-blue">
        <section className={classes.hero}>
          <h1 className={classes.title}>My agents</h1>
          <p className={classes.lede}>
            {address
              ? `Agents owned by ${shortAddress(address)} on the Open Registry.`
              : 'Connect your wallet to see the agents it owns.'}
          </p>
        </section>
        {!address ? (
          <p className="notice">
            <button className="wallet-button" onClick={() => void connect()} type="button">
              Connect wallet
            </button>
            {error && <span> {error}</span>}
          </p>
        ) : !result ? (
          <div className={classes.loading}>Loading your agents…</div>
        ) : result.status === 'unavailable' ? (
          <DirectoryUnavailable onRetry={() => setReload((r) => r + 1)} />
        ) : result.rows.length === 0 ? (
          <p className="notice">This wallet owns no agent on the registry yet.</p>
        ) : (
          <DirectoryTable onSort={() => {}} rows={result.rows} sort="recent" />
        )}
      </div>
    </div>
  )
}
