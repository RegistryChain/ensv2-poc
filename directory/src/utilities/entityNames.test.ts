import { describe, expect, it } from 'vitest'

import { mapDirectoryRow } from './directory/rows'
import { englishFirstName } from './entityNames'

// As GLEIF publishes OGQ (LEI 988400W8HU02QA43Y689).
const OGQ = {
  entityid: 'ogq-corporation.kr.entity.id',
  name: '오지큐 주식회사',
  entity__name__lang: 'ko',
  entity__other__names: [{ name: 'OGQ Corporation', type: 'ALTERNATIVE_LANGUAGE_LEGAL_NAME', lang: 'en' }],
  registrar: 'kr',
}

describe('englishFirstName', () => {
  it('shows the English legal name first and the native one under it', () => {
    expect(englishFirstName(OGQ)).toEqual({ name: 'OGQ Corporation', native: '오지큐 주식회사', nativeLang: 'ko' })
  })

  it('falls back to the ASCII transliteration for a non-Latin name', () => {
    const jp = { name: '株式会社テスト', entity__name__lang: 'ja', entity__other__names: [{ name: 'Kabushiki Kaisha Tesuto', type: 'AUTO_ASCII_TRANSLITERATED_LEGAL_NAME' }] }
    expect(englishFirstName(jp)).toMatchObject({ name: 'Kabushiki Kaisha Tesuto', native: '株式会社テスト' })
  })

  it('keeps English and Latin names as they are', () => {
    expect(englishFirstName({ name: 'Apple Operations', entity__name__lang: 'en' })).toEqual({ name: 'Apple Operations', native: '', nativeLang: '' })
    // A German name has no transliteration to fall back to.
    const de = { name: 'Tonnara Verwaltungs GmbH', entity__name__lang: 'de', entity__other__names: [{ name: 'Tonnara GmbH', type: 'AUTO_ASCII_TRANSLITERATED_LEGAL_NAME' }] }
    expect(englishFirstName(de).native).toBe('')
    expect(englishFirstName({ name: '오지큐', entity__name__lang: 'ko' }).native).toBe('')
  })

  it('names directory rows English first', () => {
    expect(mapDirectoryRow(OGQ)).toMatchObject({ name: 'OGQ Corporation', nativeName: '오지큐 주식회사' })
    expect(mapDirectoryRow({ name: 'Harbor Labs', registrar: 'public' })).not.toHaveProperty('nativeName')
  })
})
