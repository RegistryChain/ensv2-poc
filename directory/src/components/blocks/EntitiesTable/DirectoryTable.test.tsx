import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { DirectoryRow } from '@utilities/directory/rows'

vi.mock('./index.module.scss', () => ({ default: {} }))
vi.mock('next/link', () => ({ default: ({ children }: { children: unknown }) => children }))

import { DirectoryTable, kycLabel } from './DirectoryTable'

const base: DirectoryRow = { id: 'acme.public.entity.id', name: 'Acme', kind: 'super', form: '', jur: 'public', status: 'Approved', formed: '', lei: '', image: '' }

describe('kycLabel', () => {
  it('says how many parties are KYC-verified, never who', () => {
    expect(kycLabel({ ...base, kind: 'agent', kyc: { total: 1, verified: 1 } })).toBe('Owner KYC-verified')
    expect(kycLabel({ ...base, kyc: { total: 3, verified: 2 } })).toBe('2 of 3 members KYC-verified')
    expect(kycLabel({ ...base, kyc: { total: 2, verified: 2 } })).toBe('All members KYC-verified')
    expect(kycLabel({ ...base, kyc: { total: 1, verified: 1 } })).toBe('Member KYC-verified')
  })

  it('appears in the Status cell only for a row with a verified party', () => {
    const html = (rows: DirectoryRow[]) => renderToStaticMarkup(<DirectoryTable onSort={() => {}} rows={rows} sort="recent" />)
    expect(html([{ ...base, kyc: { total: 2, verified: 1 } }])).toContain('1 of 2 members KYC-verified')
    expect(html([base])).not.toContain('KYC')
  })
})
