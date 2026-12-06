import { chainIdOf } from '@utilities/chains'

import {
  type DirectoryKind,
  IMPORTED_AGENT_REGISTRAR,
  jurisdictionLabel,
  kindOfRegistrar,
  KIND_FORMS,
  tidyLabel,
} from './labels'

/**
 * Nightly facet counts of one network's directory, stored as the single doc `{_id: 'v1'}` of the
 * `directoryfacets` collection in that network's resolver DB (written by /api/cron/directory-facets).
 */
export type DirectoryFacets = {
  computedAt: string
  total: number
  /** `dao` is absent from docs written before DAOs were listed. */
  types: Record<Exclude<DirectoryKind, 'dao'>, number> & { dao?: number }
  /** Registrar (lower-case) → records, most first. */
  registrar: { v: string; n: number }[]
  /** ELF code, or `agent` / `super` → records, most first, with a readable name. */
  form: { v: string; label: string; n: number }[]
  /** Agent chain id (decimal string) → agents, most first; agents without one count as Ethereum. */
  chain: { v: string; n: number }[]
  /** Record ids (`_id` hex) of the unfiltered first pages' daily mix (see pickFeatured), 25 a page in page order; [] shows the newest records. */
  featured?: string[]
}

export const FACETS_COLLECTION = 'directoryfacets'
export const FACETS_DOC_ID = 'v1'

/** One row of the registrar × ELF × hidden × chain pass. */
export type RegistrarFormGroup = { _id: { r?: unknown; f?: unknown; h?: unknown; c?: unknown }; n: number }
/** One row of the ELF × legal-form-name pass. */
export type FormNameGroup = { _id: { f?: unknown; t?: unknown }; n: number }

/** `AI` / `ai` → `ai`; '' / "NULL" / not a string → ''. */
export function normalizeRegistrar(value: unknown): string {
  const key = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return key === 'null' ? '' : key
}

/** An ELF code, or an Entity.ID DAO form (`EIDF-` plus 4); nothing looser, so values such as `BR-LTDA` stay out of the counts. */
export const FORM_CODE = /^(?:[A-Z0-9]{4}|EIDF-[A-Z0-9]{4})$/

/** An ELF code ("8888") or DAO form ("EIDF-DG04"), or '' for none / the literal "NULL". */
export function normalizeElf(value: unknown): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return FORM_CODE.test(code) && code !== 'NULL' ? code : ''
}

/** ELF codes whose records carry many different form names. */
const ELF_NAMES: Record<string, string> = { '8888': 'Other legal form', '9999': 'Legal form not stated' }

const add = (map: Map<string, number>, key: string, n: number) => map.set(key, (map.get(key) ?? 0) + n)

const sorted = (map: Map<string, number>) =>
  [...map].map(([v, n]) => ({ v, n })).sort((a, b) => b.n - a.n || a.v.localeCompare(b.v))

/**
 * The facet doc from the two aggregation passes. Hidden agents (`v3k__hidden: true`) are left out
 * as the page leaves them out; records without a registrar count in the total and as Super Entities.
 * An ELF code is named by the form name most of its records carry (case-folded), plus the
 * jurisdiction most of them are in, since codes are per country ("Limited liability company · US-DE").
 */
export function facetsFromGroups(
  groups: RegistrarFormGroup[],
  names: FormNameGroup[],
  computedAt: Date,
  elfName: (code: unknown) => string = () => '',
): DirectoryFacets {
  let total = 0
  const types: Record<DirectoryKind, number> = { agent: 0, dao: 0, legal: 0, super: 0 }
  const registrar = new Map<string, number>()
  const form = new Map<string, number>()
  const chain = new Map<string, number>()
  const codeRegistrar = new Map<string, Map<string, number>>()

  for (const { _id, n } of groups) {
    const r = normalizeRegistrar(_id.r)
    const kind = kindOfRegistrar(r)
    if (kind === 'agent' && _id.h === true) {
      continue
    }
    total += n
    types[kind] += n
    if (r) {
      add(registrar, r, n)
    }
    if (kind === 'agent') {
      add(chain, String(chainIdOf(_id.c) ?? 1), n)
    }
    const code = normalizeElf(_id.f)
    // Agents never carry an ELF code: an `ai` record with one is an Anguilla company from GLEIF.
    const coded = Boolean(code) && kind !== 'super'
    if (coded) {
      add(form, code, n)
      add(codeRegistrar.get(code) ?? codeRegistrar.set(code, new Map()).get(code)!, r, n)
    }
    // A DAO counts under its form and under "DAO".
    if ((!coded || kind === 'dao') && kind !== 'legal') {
      add(form, kind === 'agent' && _id.r === IMPORTED_AGENT_REGISTRAR ? 'erc8004' : kind, n)
    }
  }

  // Per code: name (lower-case key) → [records, the first spelling seen].
  const nameVotes = new Map<string, Map<string, [number, string]>>()
  for (const { _id, n } of names) {
    const code = normalizeElf(_id.f)
    const name = typeof _id.t === 'string' ? tidyLabel(_id.t) : ''
    if (!code || !name || name.toUpperCase() === 'NULL') {
      continue
    }
    const votes = nameVotes.get(code) ?? nameVotes.set(code, new Map()).get(code)!
    const key = name.toLowerCase()
    const [count = 0, spelling = name] = votes.get(key) ?? []
    votes.set(key, [count + n, spelling])
  }
  const top = <T,>(entries: [string, T][], score: (t: T) => number) =>
    entries.sort((a, b) => score(b[1]) - score(a[1]))[0]

  const labelOf = (v: string): string => {
    if (v in KIND_FORMS) {
      return KIND_FORMS[v as keyof typeof KIND_FORMS]
    }
    const name =
      ELF_NAMES[v] ?? (elfName(v) || top([...(nameVotes.get(v) ?? [])], ([n]) => n)?.[1][1]) ?? (v.length === 4 ? `ELF ${v}` : v)
    const where = top([...(codeRegistrar.get(v) ?? [])], (n) => n)?.[0]
    return where && !ELF_NAMES[v] && !jurisdictionLabel(where).open ? `${name} · ${where.toUpperCase()}` : name
  }

  return {
    computedAt: computedAt.toISOString(),
    total,
    types,
    registrar: sorted(registrar),
    form: sorted(form).map((row) => ({ ...row, label: labelOf(row.v) })),
    chain: sorted(chain),
  }
}

/** A stored doc as the page reads it; anything malformed reads as missing (counts hidden). */
export function facetsFromDoc(doc: unknown): DirectoryFacets | null {
  if (!doc || typeof doc !== 'object') {
    return null
  }
  const d = doc as Record<string, unknown>
  const types = d.types as Record<string, unknown> | undefined
  if (
    typeof d.total !== 'number' ||
    !types ||
    !Array.isArray(d.registrar) ||
    !Array.isArray(d.form) ||
    !(['agent', 'legal', 'super'] as const).every((k) => typeof types[k] === 'number')
  ) {
    return null
  }
  const rows = (value: unknown[]) =>
    value.filter(
      (row): row is { v: string; n: number; label?: unknown } =>
        Boolean(row) && typeof (row as { v?: unknown }).v === 'string' && typeof (row as { n?: unknown }).n === 'number',
    )
  const computedAt = d.computedAt instanceof Date ? d.computedAt.toISOString() : typeof d.computedAt === 'string' ? d.computedAt : ''
  return {
    computedAt,
    total: d.total,
    types: {
      agent: types.agent as number,
      legal: types.legal as number,
      super: types.super as number,
      ...(typeof types.dao === 'number' ? { dao: types.dao } : {}),
    },
    registrar: rows(d.registrar).map(({ v, n }) => ({ v, n })),
    form: rows(d.form).map(({ v, n, label }) => ({ v, n, label: typeof label === 'string' ? label : v })),
    // Added with the chain filter; a doc from before it still reads (no chain counts until the next run).
    chain: Array.isArray(d.chain) ? rows(d.chain).map(({ v, n }) => ({ v, n })) : [],
    featured: Array.isArray(d.featured) ? d.featured.filter((id): id is string => typeof id === 'string') : [],
  }
}

/** `n` items of `pool` starting at day `day`'s offset, wrapping, so each day shows the next ones. */
export function rotate<T>(pool: T[], n: number, day: number): T[] {
  const take = Math.min(n, pool.length)
  return Array.from({ length: take }, (_, i) => pool[(day * take + i) % pool.length])
}

/** The slices interleaved (first of each, then second of each…), duplicates dropped. */
export function interleave(slices: string[][]): string[] {
  const out: string[] = []
  for (let i = 0; i < Math.max(0, ...slices.map((s) => s.length)); i++) {
    for (const slice of slices) {
      if (i < slice.length && !out.includes(slice[i])) {
        out.push(slice[i])
      }
    }
  }
  return out
}

/**
 * Full pages of `size`: each kind's picks dealt across the pages in turn (so a short pool spreads
 * evenly), the rest of each page filled from `fill`, then interleaved. Stops at the first page it
 * cannot fill, so page N of the stored list is always rows N*size to N*size+size.
 */
export function featuredPages(lead: string[], kinds: string[][], fill: string[], pages: number, size: number): string[] {
  const dealt = (ids: string[], p: number) => ids.filter((_, i) => i % pages === p)
  const out: string[] = []
  let next = 0
  for (let p = 0; p < pages; p++) {
    const own = kinds.map((ids) => dealt(ids, p))
    const lead_ = dealt(lead, p)
    const need = size - lead_.length - own.reduce((n, ids) => n + ids.length, 0)
    const page = interleave([lead_, fill.slice(next, (next += Math.max(0, need))), ...own]).slice(0, size)
    if (page.length < size) {
      break
    }
    out.push(...page)
  }
  return out
}
