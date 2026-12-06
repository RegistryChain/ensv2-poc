import { stateOptions } from '@components/CMSForm/fields/Select/states'
import { chainName } from '@utilities/chains'

/** Legal entity (a national registry), Super Entity (formed on Entity.ID), Agent Entity (`ai`) or DAO (`dao`). */
export type DirectoryKind = 'agent' | 'dao' | 'legal' | 'super'

export const AGENT_REGISTRARS = ['AI', 'ai']
/** 8004-sync writes the agents it imports as `AI`; agents formed on Entity.ID are `ai` (as are Anguilla's GLEIF companies). */
export const IMPORTED_AGENT_REGISTRAR = 'AI'
/** DAOs imported from their governance spaces (Snapshot first). */
export const DAO_REGISTRARS = ['dao', 'DAO']
/** Entity.ID's own registries; `null` and '' (a handful of records without one) count as Super Entities too. */
export const SUPER_REGISTRARS = ['public', 'PUBLIC', 'testnet', 'TESTNET', 'root', 'ROOT', '']

export const KIND_LABELS: Record<DirectoryKind, string> = {
  agent: 'Agent Entity',
  dao: 'DAO',
  legal: 'Legal entity',
  super: 'Super Entity',
}

export function kindOfRegistrar(registrar: unknown): DirectoryKind {
  if (typeof registrar !== 'string') {
    return 'super'
  }
  const key = registrar.trim().toLowerCase()
  if (key === 'ai') {
    return 'agent'
  }
  if (key === 'dao') {
    return 'dao'
  }
  return SUPER_REGISTRARS.includes(key) ? 'super' : 'legal'
}

/** The registries that are not countries, listed first in the Jurisdiction filter. */
const OPEN_REGISTRIES: Record<string, { icon: string; name: string }> = {
  // Agents live on many chains; a row names its chain (agentJurisdictionLabel). Not in the filter, which lists the chains.
  ai: { icon: '⟠', name: 'ERC-8004 agents' },
  // A DAO row names its main chain, as an agent row does.
  dao: { icon: '⬡', name: 'DAOs' },
  public: { icon: '◎', name: 'Open Registry' },
  testnet: { icon: '◌', name: 'Testnet registry' },
  // Shown on rows only; HIDDEN_JURISDICTIONS keeps it out of the filter.
  root: { icon: '◎', name: 'Open Registry' },
}

/** Registries the Jurisdiction filter never lists (owner decision 2026-10-30). */
export const HIDDEN_JURISDICTIONS = new Set(['', 'root'])

const US_STATES = new Map(stateOptions.map((s) => [s.value.toLowerCase(), s.label]))
const CA_PROVINCES = new Map(
  Object.entries({
    ab: 'Alberta',
    bc: 'British Columbia',
    mb: 'Manitoba',
    nb: 'New Brunswick',
    nl: 'Newfoundland and Labrador',
    ns: 'Nova Scotia',
    nt: 'Northwest Territories',
    nu: 'Nunavut',
    on: 'Ontario',
    pe: 'Prince Edward Island',
    qc: 'Quebec',
    sk: 'Saskatchewan',
    yt: 'Yukon',
  }),
)

let regionNames: Intl.DisplayNames | null = null

function countryName(cc: string): string {
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' })
    const name = regionNames.of(cc.toUpperCase())
    return name && name.toUpperCase() !== cc.toUpperCase() ? name : ''
  } catch {
    return ''
  }
}

const flagOf = (cc: string) =>
  String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)))

export type JurisdictionLabel = { flag: string; name: string; open: boolean }

/** An agent's registry is its chain: "Base", "Ethereum" (⟠ when the chain has no logo). */
export function agentJurisdictionLabel(chainId: number): JurisdictionLabel {
  return { flag: '⟠', name: chainName(chainId), open: true }
}

/** `us-de` → 🇺🇸 "Delaware, United States"; `ai` → ⟠ "ERC-8004 agents"; unknown codes show in capitals. */
export function jurisdictionLabel(code: string): JurisdictionLabel {
  const key = code.trim().toLowerCase()
  const open = OPEN_REGISTRIES[key]
  if (open) {
    return { flag: open.icon, name: open.name, open: true }
  }
  const [cc = '', sub = ''] = key.split('-')
  const country = /^[a-z]{2}$/.test(cc) ? countryName(cc) : ''
  if (!country) {
    return { flag: '◇', name: key.toUpperCase() || 'Unknown', open: kindOfRegistrar(key) === 'super' }
  }
  const region = !sub
    ? ''
    : ((cc === 'us' ? US_STATES.get(sub) : cc === 'ca' ? CA_PROVINCES.get(sub) : undefined) ?? sub.toUpperCase())
  return { flag: flagOf(cc), name: region ? `${region}, ${country}` : country, open: false }
}

/** "PRIVATE LIMITED COMPANY" → "Private limited company"; mixed-case text and acronyms (LLC, GmbH) stay. */
// Company-type acronyms keep their usual casing: "Llc" / "LLC" → "LLC".
const fixAcronyms = (text: string) =>
  text.replace(/\b(?:llc|llp|lp|dao|plc|gmbh|bv|nv)\b/gi, (m) => (m.toLowerCase() === 'gmbh' ? 'GmbH' : m.toUpperCase()))

export function tidyLabel(raw: string): string {
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!text || text !== text.toUpperCase() || !/[A-Z]/.test(text)) {
    return fixAcronyms(text)
  }
  const lower = text.toLowerCase()
  return fixAcronyms(lower.charAt(0).toUpperCase() + lower.slice(1))
}

/** "ISSUED" → "Issued", "PENDING_TRANSFER" / "PENDING APPROVAL" → "Pending transfer" / "Pending approval". */
export function statusLabel(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim() || raw.trim().toUpperCase() === 'NULL') {
    return ''
  }
  const text = raw.trim().replace(/_/g, ' ').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Legal form filter values beside ELF codes: `agent` is formed on Entity.ID, `erc8004` imported from a chain. */
export const KIND_FORMS: Record<'agent' | 'dao' | 'erc8004' | 'super', string> = {
  agent: 'Agent Entity',
  dao: 'DAO',
  erc8004: 'Agent 8004',
  super: 'Super Entity',
}

export const DIRECTORY_TITLE = 'Universal Directory of Entities'
/** The one directory; record pages on every host link back to it. */
export const DIRECTORY_URL = 'https://entity.id/directory'
export const DIRECTORY_DESCRIPTION = 'Helping agents, people and institutions trust the entities they engage with.'
