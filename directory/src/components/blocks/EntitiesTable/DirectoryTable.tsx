import { initialsOf } from '@components/EntityDetails/EntityRecord/initials'
import { chainById } from '@utilities/chains'
import { agentJurisdictionLabel, jurisdictionLabel, KIND_LABELS } from '@utilities/directory/labels'
import type { DirectorySort } from '@utilities/directory/query'
import type { DirectoryRow } from '@utilities/directory/rows'
import Link from 'next/link'
import React, { useState } from 'react'

import classes from './index.module.scss'

const DOT_GREEN = /^(?:Active|Approved|Issued)/
const DOT_AMBER = /^(?:Pending|Proposed|Lapsed)/

/** Chains with a logo in public/images/chains (web3icons, MIT); GOAT, SKALE Base, Billions, Shape and testnets show ⟠. */
const CHAIN_ICONS = new Set(
  'ethereum base bsc arbitrum optimism polygon celo gnosis avalanche linea scroll mantle taiko metis monad soneium xlayer megaeth injective robinhood arc lukso tempo'.split(' '),
)

/** A registrar as a flag and a name; an agent row names its chain, with its logo, instead of the shared `ai` registry. */
export const Jurisdiction: React.FC<{ code: string; chainId?: number }> = ({ code, chainId }) => {
  const { flag, name } = chainId ? agentJurisdictionLabel(chainId) : jurisdictionLabel(code)
  const slug = chainId ? chainById(chainId)?.slug : undefined
  return (
    <>
      {slug && CHAIN_ICONS.has(slug) ? (
        <img alt="" className={classes.flag} height={15} src={`/images/chains/${slug}.svg`} width={15} />
      ) : (
        <span aria-hidden className={classes.flag}>
          {flag}
        </span>
      )}
      {name}
    </>
  )
}

/** "Owner KYC-verified" for an agent; for a Super Entity, how many of its members are. Never who. */
export function kycLabel(row: DirectoryRow): string {
  const { total = 0, verified = 0 } = row.kyc ?? {}
  if (row.kind === 'agent') {
    return 'Owner KYC-verified'
  }
  if (verified < total) {
    return `${verified} of ${total} members KYC-verified`
  }
  return total === 1 ? 'Member KYC-verified' : 'All members KYC-verified'
}

/** The record's image; else the country flag for a legal entity; else initials. */
const RowAvatar: React.FC<{ row: DirectoryRow }> = ({ row }) => {
  const [broken, setBroken] = useState(false)
  if (row.image && !broken) {
    return (
      <img
        alt=""
        className={`${classes.ava} ${classes.avaImg}`}
        loading="lazy"
        onError={() => setBroken(true)}
        referrerPolicy="no-referrer"
        src={row.image}
      />
    )
  }
  const place = row.kind === 'legal' && row.jur ? jurisdictionLabel(row.jur) : null
  if (place && !place.open && place.flag !== '◇') {
    return (
      <span aria-hidden className={`${classes.ava} ${classes.avaFlag}`}>
        {place.flag}
      </span>
    )
  }
  return (
    <span aria-hidden className={`${classes.ava} ${row.kind === 'agent' ? classes.avaAgent : ''}`}>
      {initialsOf(row.name)}
    </span>
  )
}

/** A column header that sorts by `asc`/`desc` and flips between them; with `reset`, the third click goes back to it. */
const SortTh: React.FC<{
  asc: DirectorySort
  desc: DirectorySort
  first: DirectorySort
  reset?: DirectorySort
  sort: DirectorySort
  onSort: (sort: DirectorySort) => void
  className?: string
  children: React.ReactNode
}> = ({ asc, desc, first, reset, sort, onSort, className, children }) => {
  const dir = sort === asc ? 'ascending' : sort === desc ? 'descending' : 'none'
  const next =
    dir === 'none' ? first : reset && sort !== first ? reset : dir === 'ascending' ? desc : asc
  return (
    <th aria-sort={dir} className={className}>
      <button className={classes.sortBtn} onClick={() => onSort(next)} type="button">
        {children}
        <span aria-hidden className={classes.sortIcon}>
          {dir === 'ascending' ? '↑' : dir === 'descending' ? '↓' : '↕'}
        </span>
      </button>
    </th>
  )
}

export const DirectoryTable: React.FC<{
  rows: DirectoryRow[]
  sort: DirectorySort
  onSort: (sort: DirectorySort) => void
}> = ({ rows, sort, onSort }) => (
  <div className={classes.tbl}>
    <table className={classes.table}>
      <thead>
        <tr>
          <SortTh asc="az" desc="za" first="az" onSort={onSort} sort={sort}>
            Entity
          </SortTh>
          <th>Type · form</th>
          <th>Jurisdiction / registry</th>
          <th>Status</th>
          <SortTh
            asc="old"
            className={`${classes.right} ${classes.hideSm}`}
            desc="new"
            first="new"
            onSort={onSort}
            reset="recent"
            sort={sort}
          >
            Formed
          </SortTh>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td className={classes.empty} colSpan={5}>
              No records match these filters.
            </td>
          </tr>
        ) : (
          rows.map((row, i) => {
            const href = row.id ? `/entity/${encodeURIComponent(row.id)}` : undefined
            // "Agent Entity" is for agents formed on Entity.ID; an imported agent's badge reads "Agent 8004".
            const badge = row.kind === 'agent' && row.form ? row.form : KIND_LABELS[row.kind]
            const dot = DOT_GREEN.test(row.status)
              ? classes.dotOk
              : DOT_AMBER.test(row.status)
                ? classes.dotWarn
                : ''
            return (
              <tr className={href ? classes.rowLink : undefined} key={`${i}:${row.id}`}>

                <td>
                  <div className={classes.nm}>
                    <RowAvatar row={row} />
                    <div className={classes.nmText}>
                      {href ? (
                        <Link className={classes.nmName} href={href}>
                          {row.name}
                        </Link>
                      ) : (
                        <b className={classes.nmName}>{row.name}</b>
                      )}
                      {row.nativeName && <span className={classes.nmNative}>{row.nativeName}</span>}
                      {row.id && <span className={classes.mono}>{row.id}</span>}
                    </div>
                  </div>
                </td>
                <td>
                  <span className={`${classes.badge} ${classes[`kind_${row.kind}`]}`}>
                    {badge}
                  </span>
                  {/* The badge already says "Super Entity" when that is the only form we know. */}
                  {row.form && row.form !== badge && <div className={classes.form}>{row.form}</div>}
                </td>
                <td className={classes.nowrap}>
                  {row.jur ? <Jurisdiction chainId={row.chainId} code={row.jur} /> : '—'}
                </td>
                <td className={classes.status}>
                  {row.status ? (
                    <>
                      <span aria-hidden className={`${classes.dot} ${dot}`} />
                      {row.status}
                    </>
                  ) : (
                    '—'
                  )}
                  {row.kyc && (
                    <div className={classes.kyc}>
                      <span aria-hidden>✓ </span>
                      {kycLabel(row)}
                    </div>
                  )}
                </td>
                <td className={`${classes.right} ${classes.mono} ${classes.hideSm}`}>
                  {row.formed || '—'}
                </td>
              </tr>
            )
          })
        )}
      </tbody>
    </table>
  </div>
)
