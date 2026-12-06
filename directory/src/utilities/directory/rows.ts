import { ipfsGatewayUrl } from '@root/lib/agent-image/ipfs'
import { chainIdOf } from '@utilities/chains'
import { englishFirstName } from '@utilities/entityNames'

import { normalizeElf, normalizeRegistrar } from './facetDoc'
import {
  type DirectoryKind,
  IMPORTED_AGENT_REGISTRAR,
  kindOfRegistrar,
  KIND_FORMS,
  statusLabel,
  tidyLabel,
} from './labels'

type ElfName = (code: unknown) => string

/** demo-ui's `KycParties` (lib/claims/kycSignal): a record's party count and its KYC-verified wallets. */
export type KycParties = { total: number; wallets: string[] }

/** One table row: public fields only (no emails, internal ids or KYC links). */
export type DirectoryRow = {
  id: string
  /** English first (see entityNames); `nativeName` is the legal name in its own language when it differs. */
  name: string
  nativeName?: string
  kind: DirectoryKind
  form: string
  jur: string
  status: string
  formed: string
  lei: string
  /** Avatar image (https, IPFS via gateway, or a small data: image), or '' for initials / flag. */
  image: string
  /** Agents: the chain of the ERC-8004 registration (1 when the record does not say). DAOs: their main chain. */
  chainId?: number
  /** How many of the record's parties (an agent's owner, a Super Entity's members) are KYC-verified; absent when none. */
  kyc?: { total: number; verified: number }
}

/** The fields the list pipeline projects; `mapDirectoryRow` reads nothing else. */
export const DIRECTORY_ROW_FIELDS = [
  'name',
  'company__name',
  'entity__name__lang',
  'entity__other__names',
  'entityid',
  'registrar',
  'birthdate',
  'entityStatus',
  'legalentity__lei',
  'legalentity__lei__status',
  'legalentity__lei__elf',
  'legalentity__type',
  'legalentity__type__other',
  'company__entity__code',
  'avatar',
  'image',
  'erc8004__snapshot.metadata.image',
  'erc8004__snapshot.registrationFile.image',
  'erc8004__chainId',
  'dao__chainId',
]

const text = (value: unknown) => (typeof value === 'string' && value.trim().toUpperCase() !== 'NULL' ? value.trim() : '')

/** `birthdate` as YYYY-MM-DD, from an ISO string or a Date. */
export function formedDay(value: unknown): string {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10)
  }
  const day = text(value).slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : ''
}

/** Status column: legal → LEI status, Super Entity → approval status, agent → Active. */
function statusOf(kind: DirectoryKind, record: Record<string, unknown>): string {
  if (kind === 'agent') {
    return 'Active'
  }
  return statusLabel(kind === 'legal' ? record.legalentity__lei__status : record.entityStatus)
}

function formOf(kind: DirectoryKind, record: Record<string, unknown>, elfName: ElfName): string {
  if (kind === 'agent') {
    // Agents formed on Entity.ID: the "Agent Entity" badge says it all.
    return record.registrar === IMPORTED_AGENT_REGISTRAR ? KIND_FORMS.erc8004 : ''
  }
  const named = tidyLabel(text(record.legalentity__type__other) || text(record.legalentity__type) || text(record.company__entity__code))
  if (kind === 'super') {
    return named
  }
  // The official ELF name before the stored type: imports store codes only or wrong generic names.
  const elf = normalizeElf(record.legalentity__lei__elf)
  const other = elf === '8888' || elf === 'EIDF-D888' ? tidyLabel(text(record.legalentity__type__other)) : ''
  // A DAO form nobody names reads as its code; an ELF code keeps its prefix.
  return other || elfName(elf) || named || (elf ? (elf.length === 4 ? `ELF ${elf}` : elf) : '')
}

// Inline data: images bloat every page of 25 rows; larger ones fall back to initials.
const MAX_DATA_IMAGE = 20_000

/** The first usable image among `avatar`, `image` (string or list) and the agent card's image. */
export function rowImage(record: Record<string, unknown>): string {
  const snapshot = (record.erc8004__snapshot ?? {}) as Record<string, Record<string, unknown> | undefined>
  const candidates = [record.avatar, record.image, snapshot.metadata?.image, snapshot.registrationFile?.image].flat()
  for (const candidate of candidates) {
    const url = ipfsGatewayUrl(text(candidate))
    if (url.startsWith('https://') || (url.startsWith('data:image/') && url.length <= MAX_DATA_IMAGE)) {
      return url
    }
  }
  return ''
}

/** English first, with the native legal name when it differs. */
function namesOf(record: Record<string, unknown>, id: string): { name: string; nativeName?: string } {
  const legal = text(record.company__name) || text(record.name)
  const shown = englishFirstName(record, legal)
  return { name: shown.name || id || 'Unnamed', ...(shown.native ? { nativeName: shown.native } : {}) }
}

/** `elfName` names ELF codes from the GLEIF code list; `kyc` comes from `kycVerifiedParties` (getDirectoryResults passes both). */
export function mapDirectoryRow(
  record: Record<string, unknown>,
  elfName: ElfName = () => '',
  kyc?: KycParties,
): DirectoryRow {
  const kind = kindOfRegistrar(record.registrar)
  const id = text(record.entityid).toLowerCase()
  return {
    id,
    ...namesOf(record, id),
    kind,
    form: formOf(kind, record, elfName),
    jur: normalizeRegistrar(record.registrar),
    status: statusOf(kind, record),
    formed: formedDay(record.birthdate),
    lei: text(record.legalentity__lei).toUpperCase(),
    image: rowImage(record),
    // Number (importer) or numeric string (records written through Entity.ID); older agent
    // records predate the field and are Ethereum.
    ...(kind === 'agent' ? { chainId: chainIdOf(record.erc8004__chainId) ?? 1 } : {}),
    ...(kind === 'dao' && chainIdOf(record.dao__chainId) ? { chainId: chainIdOf(record.dao__chainId)! } : {}),
    ...(kyc?.wallets.length ? { kyc: { total: kyc.total, verified: kyc.wallets.length } } : {}),
  }
}
