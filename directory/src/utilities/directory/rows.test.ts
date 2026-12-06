import { describe, expect, it } from 'vitest'

import { formedDay, mapDirectoryRow, rowImage } from './rows'

describe('mapDirectoryRow', () => {
  it('maps a legal entity: LEI status, legal form, ISO date', () => {
    expect(
      mapDirectoryRow({
        birthdate: '2008-04-11T00:00:00Z',
        entityid: 'European-Equity-Fund.ie.entity.id',
        legalentity__lei: '635400abcdefghijkl12',
        legalentity__lei__elf: '8888',
        legalentity__lei__status: 'PENDING_TRANSFER',
        legalentity__type: 'SUB-FUND',
        name: 'EUROPEAN EQUITY FUND',
        registrar: 'ie',
      }),
    ).toEqual({
      form: 'Sub-fund',
      formed: '2008-04-11',
      id: 'european-equity-fund.ie.entity.id',
      jur: 'ie',
      kind: 'legal',
      lei: '635400ABCDEFGHIJKL12',
      image: '',
      name: 'EUROPEAN EQUITY FUND',
      status: 'Pending transfer',
    })
  })

  it('maps a Super Entity to its approval status and an agent to Active', () => {
    const se = mapDirectoryRow({ entityStatus: 'PENDING APPROVAL', name: 'Harbor Labs', registrar: 'public', birthdate: new Date('2026-10-02T12:00:00Z') })
    expect(se).toMatchObject({ kind: 'super', status: 'Pending approval', formed: '2026-10-02' })
    expect(mapDirectoryRow({ name: 'Agent 1', registrar: 'AI' })).toMatchObject({ kind: 'agent', status: 'Active', jur: 'ai', form: 'Agent 8004' })
    expect(mapDirectoryRow({ name: 'Agent 2', registrar: 'ai' })).toMatchObject({ kind: 'agent', form: '' })
  })

  it('maps a DAO to its chain, the name of its form and its status; companies read as before', () => {
    const names: Record<string, string> = { 'EIDF-DG04': 'Token vote, timelock (Governor Bravo)', 'EIDF-D888': 'Other DAO form' }
    const name = (code: unknown) => names[String(code)] ?? ''
    const dao = mapDirectoryRow({ name: 'Uniswap', registrar: 'dao', dao__chainId: 1, legalentity__lei__elf: 'EIDF-DG04', entityStatus: 'Active' }, name)
    expect(dao).toMatchObject({ kind: 'dao', jur: 'dao', chainId: 1, form: 'Token vote, timelock (Governor Bravo)', status: 'Active' })
    expect(mapDirectoryRow({ name: 'X', registrar: 'dao', legalentity__lei__elf: 'EIDF-D888', legalentity__type__other: 'Offchain vote, executed through an Aragon OSx DAO' }, name).form).toBe('Offchain vote, executed through an Aragon OSx DAO')
    expect(mapDirectoryRow({ name: 'Y', registrar: 'dao', legalentity__lei__elf: 'EIDF-D888' }, name).form).toBe('Other DAO form')
    expect(mapDirectoryRow({ name: 'Z', registrar: 'dao', legalentity__lei__elf: 'EIDF-ZZZZ' }, name).form).toBe('EIDF-ZZZZ')
    expect(mapDirectoryRow({ name: 'W', registrar: 'dao' }, name).form).toBe('')
    expect('chainId' in mapDirectoryRow({ name: 'No chain', registrar: 'dao' })).toBe(false)
    // A company: an unknown ELF code keeps its prefix, and a value that is not a code is not read as one.
    expect(mapDirectoryRow({ name: 'C', registrar: 'us-de', legalentity__lei__elf: 'ZZZZ' }, name).form).toBe('ELF ZZZZ')
    expect(mapDirectoryRow({ name: 'B', registrar: 'br', legalentity__lei__elf: 'BR-LTDA', legalentity__type: 'Sociedade Limitada' }, name).form).toBe('Sociedade Limitada')
  })

  it('carries an agent’s chain, from a number or a string id, Ethereum when absent, never on other kinds', () => {
    expect(mapDirectoryRow({ name: 'Base agent', registrar: 'AI', erc8004__chainId: 8453 }).chainId).toBe(8453)
    expect(mapDirectoryRow({ name: 'Form agent', registrar: 'ai', erc8004__chainId: '1' }).chainId).toBe(1)
    expect(mapDirectoryRow({ name: 'Old agent', registrar: 'AI' }).chainId).toBe(1)
    expect('chainId' in mapDirectoryRow({ name: 'Harbor Labs', registrar: 'public', erc8004__chainId: 8453 })).toBe(false)
  })

  it('never carries emails, ids or anything outside its fields', () => {
    const row = mapDirectoryRow({ _id: 'x', name: 'A', partners: [{ email: 'a@b.c' }], registrar: 'public' })
    expect(JSON.stringify(row)).not.toMatch(/a@b\.c|"_id"/)
  })

  it('treats the literal "NULL" as missing', () => {
    expect(mapDirectoryRow({ name: 'B', registrar: 'us-de', legalentity__lei__status: 'NULL', legalentity__type: 'NULL' })).toMatchObject({ status: '', form: '' })
    expect(formedDay('NULL')).toBe('')
  })
})

describe('rowImage', () => {
  it('prefers avatar, maps IPFS to a gateway and skips large data: images', () => {
    expect(rowImage({ avatar: 'https://a.example/x.png', image: 'https://b.example/y.png' })).toBe('https://a.example/x.png')
    expect(rowImage({ image: ['ipfs://Qm1'] })).toBe('https://ipfs.filebase.io/ipfs/Qm1')
    expect(rowImage({ erc8004__snapshot: { metadata: { image: 'https://c.example/z.png' } } })).toBe('https://c.example/z.png')
    expect(rowImage({ avatar: `data:image/png;base64,${'a'.repeat(30_000)}` })).toBe('')
    expect(rowImage({ avatar: 'http://insecure.example/x.png' })).toBe('')
  })
})

describe('mapDirectoryRow KYC', () => {
  const agent = { entityid: 'bot.ai.entity.id', registrar: 'AI', name: 'Bot' }

  it('carries how many parties are KYC-verified, never which wallets', () => {
    const row = mapDirectoryRow(agent, () => '', { total: 1, wallets: ['0x1111111111111111111111111111111111111111'] })
    expect(row.kyc).toEqual({ total: 1, verified: 1 })
    expect(JSON.stringify(row)).not.toContain('0x1111')
  })

  it('shows nothing when no party is verified', () => {
    expect(mapDirectoryRow(agent, () => '', { total: 1, wallets: [] }).kyc).toBeUndefined()
    expect(mapDirectoryRow(agent).kyc).toBeUndefined()
  })
})
