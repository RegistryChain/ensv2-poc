/**
 * English first: the name to show and, when it differs, the native legal name to show under it.
 *
 * GLEIF records keep the legal name in its own language (`name`, `entity__name__lang`) and list
 * other names in `entity__other__names` ({ name, type, lang }). The English name is GLEIF's
 * ALTERNATIVE_LANGUAGE_LEGAL_NAME in English; a non-Latin legal name without one falls back to
 * GLEIF's ASCII transliteration (preferred, then automatic).
 */
export type EnglishFirstName = { name: string; native: string; nativeLang: string }

const TRANSLITERATIONS = ['PREFERRED_ASCII_TRANSLITERATED_LEGAL_NAME', 'AUTO_ASCII_TRANSLITERATED_LEGAL_NAME']
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{S}\p{Zs}]*$/u

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

type OtherName = { name: string; type: string; lang: string }

function otherNamesOf(record: Record<string, unknown>): OtherName[] {
  const list = Array.isArray(record.entity__other__names) ? record.entity__other__names : []
  return list
    .filter((o): o is Record<string, unknown> => Boolean(o) && typeof o === 'object')
    .map((o) => ({ name: text(o.name), type: text(o.type).toUpperCase(), lang: text(o.lang).toLowerCase() }))
    .filter((o) => o.name)
}

export function englishFirstName(record: Record<string, unknown>, legalName = text(record.name)): EnglishFirstName {
  const lang = text(record.entity__name__lang).toLowerCase()
  const same = { name: legalName, native: '', nativeLang: '' }
  if (!legalName || lang === 'en' || lang.startsWith('en-')) {
    return same
  }
  const others = otherNamesOf(record)
  const english = others.find((o) => o.type === 'ALTERNATIVE_LANGUAGE_LEGAL_NAME' && (o.lang === 'en' || o.lang.startsWith('en-')))
  const ascii = LATIN.test(legalName) ? undefined : TRANSLITERATIONS.map((t) => others.find((o) => o.type === t)).find(Boolean)
  const pick = english ?? ascii
  return pick && pick.name.toLowerCase() !== legalName.toLowerCase() ? { name: pick.name, native: legalName, nativeLang: lang } : same
}
