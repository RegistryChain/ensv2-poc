import { jurisdictionLabel, KIND_LABELS } from '@utilities/directory/labels'
import { getDirectoryRecord } from '@utilities/directory/getDirectoryResults'
import { chainName } from '@utilities/chains'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import React from 'react'

export const dynamic = 'force-dynamic'

/**
 * A short public record. demo-ui's full record page (RecordV2) is not copied yet; the claim
 * into <name>.universe.eth and ZK KYC land on this page next.
 */
export default async function EntityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const record = await getDirectoryRecord(decodeURIComponent(id))
  if (!record) {
    notFound()
  }
  const { network, owner, row } = record
  const fields: [string, string][] = [
    ['Entity ID', row.id],
    ['Kind', KIND_LABELS[row.kind]],
    ['Form', row.form],
    ['Jurisdiction', jurisdictionLabel(row.jur).name],
    ['Chain', row.chainId ? chainName(row.chainId) : ''],
    ['Status', row.status],
    ['Formed', row.formed],
    ['LEI', row.lei],
    ['Owner', owner],
    ['Network', network],
  ]
  return (
    <article className="record">
      <p>
        <Link href="/">← All entities</Link>
      </p>
      <h1>{row.name}</h1>
      {row.nativeName && <p>{row.nativeName}</p>}
      <dl>
        {fields
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <React.Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </React.Fragment>
          ))}
      </dl>
    </article>
  )
}
