import { z } from 'zod'

import { clampPage, isEntityIdQuery, isLeiQuery } from '@utilities/buildEntitiesListQuery'

export const DIRECTORY_MAX_LIMIT = 40

const sortFieldSchema = z.enum(['relevance', 'birthdate', 'name'])
const sortDirSchema = z.enum(['asc', 'desc'])
const categorySchema = z.enum(['any', 'ai', 'public', 'corporate', 'civil'])

export type DirectorySortField = z.infer<typeof sortFieldSchema>
export type DirectorySortDir = z.infer<typeof sortDirSchema>
export type DirectoryCategory = z.infer<typeof categorySchema>

export type DirectoryParams = {
  q: string
  page: number
  limit: number
  sortField: DirectorySortField
  sortDir: DirectorySortDir
  registrar: string
  category: DirectoryCategory
}

export type DirectoryDefaults = Partial<
  Pick<DirectoryParams, 'category' | 'limit' | 'registrar' | 'sortDir' | 'sortField'>
>

type SearchParamInput = URLSearchParams | Record<string, string | string[] | undefined>

function readParam(input: SearchParamInput, key: string): string | undefined {
  if (input instanceof URLSearchParams) {
    const v = input.get(key)
    return v === null ? undefined : v
  }
  const raw = input[key]
  if (raw === undefined) {
    return undefined
  }
  return Array.isArray(raw) ? raw[0] : raw
}

function parseIntParam(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') {
    return fallback
  }
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) ? n : fallback
}

function clampLimit(raw: number, fallback: number): number {
  const n = Number.isFinite(raw) ? raw : fallback
  return Math.min(Math.max(Math.floor(n), 1), DIRECTORY_MAX_LIMIT)
}

const rawParamsSchema = z.object({
  category: categorySchema.catch('any'),
  limit: z.number().int().min(1).max(DIRECTORY_MAX_LIMIT),
  page: z.number().int().min(0),
  q: z.string(),
  registrar: z.string().min(1).catch('any'),
  sortDir: sortDirSchema.catch('desc'),
  sortField: sortFieldSchema.catch('birthdate'),
})

export function effectiveSearchQuery(q: string): string {
  const trimmed = q.trim()
  if (!trimmed) {
    return ''
  }
  if (trimmed.length >= 2) {
    return trimmed
  }
  if (isLeiQuery(trimmed) || isEntityIdQuery(trimmed)) {
    return trimmed
  }
  return ''
}

export function isLegacyCategoryRegistrar(registrar: string): boolean {
  const key = registrar.trim().toLowerCase()
  return key === 'ai' || key === 'public'
}

function registrarForCorporateOrCivilFetch(registrar: string): string {
  const trimmed = registrar.trim() || 'any'
  return isLegacyCategoryRegistrar(trimmed) ? 'any' : trimmed
}

/** Map URL category + registrar into fetchEntitiesListDirect registrar/category. */
export function resolveDirectoryFetchParams(params: DirectoryParams): {
  category?: string
  nameSubstring: string
  registrar: string
} {
  const nameSubstring = effectiveSearchQuery(params.q)
  let registrar = params.registrar.trim() || 'any'
  let category: string | undefined

  switch (params.category) {
    case 'ai':
      registrar = 'ai'
      break
    case 'public':
      registrar = 'public'
      break
    case 'corporate':
      category = 'corporate'
      registrar = registrarForCorporateOrCivilFetch(registrar)
      break
    case 'civil':
      category = 'civil'
      registrar = registrarForCorporateOrCivilFetch(registrar)
      break
    default:
      break
  }

  return { category, nameSubstring, registrar }
}

export function parseDirectoryParams(
  input: SearchParamInput,
  defaults: DirectoryDefaults = {},
): DirectoryParams {
  const q =
    readParam(input, 'q') ??
    readParam(input, 'nameSubstring') ??
    ''

  const limitDefault = defaults.limit ?? 25
  const limitRaw = parseIntParam(readParam(input, 'limit'), limitDefault)

  const pageRaw = parseIntParam(readParam(input, 'page'), 0)

  const sortFieldRaw = readParam(input, 'sortField') ?? defaults.sortField ?? 'birthdate'
  const sortDirRaw = readParam(input, 'sortDir') ?? defaults.sortDir ?? 'desc'

  const registrar = readParam(input, 'registrar') ?? defaults.registrar ?? 'any'

  const categoryRaw = readParam(input, 'category') ?? defaults.category ?? 'any'

  const parsed = rawParamsSchema.parse({
    category: categoryRaw,
    limit: clampLimit(limitRaw, limitDefault),
    page: clampPage(pageRaw),
    q,
    registrar,
    sortDir: sortDirRaw,
    sortField: sortFieldRaw,
  })

  return parsed
}

/** Registrar implied when the user picks a category (URL / merge). */
export function registrarForCategorySelection(
  category: DirectoryCategory,
  previousRegistrar = 'any',
): string {
  switch (category) {
    case 'ai':
      return 'ai'
    case 'public':
      return 'public'
    case 'corporate':
    case 'civil':
    case 'any':
      return isLegacyCategoryRegistrar(previousRegistrar)
        ? 'any'
        : previousRegistrar.trim() || 'any'
  }
}

export function serializeDirectoryParams(
  params: DirectoryParams,
  defaults: DirectoryDefaults = {},
): string {
  const limitDefault = defaults.limit ?? 25
  const sortFieldDefault = defaults.sortField ?? 'birthdate'
  const sortDirDefault = defaults.sortDir ?? 'desc'
  const registrarDefault = defaults.registrar ?? 'any'
  const categoryDefault = defaults.category ?? 'any'

  const sp = new URLSearchParams()
  if (params.q) {
    sp.set('q', params.q)
  }
  if (params.page > 0) {
    sp.set('page', String(params.page))
  }
  if (params.limit !== limitDefault) {
    sp.set('limit', String(params.limit))
  }
  if (params.sortField !== sortFieldDefault) {
    sp.set('sortField', params.sortField)
  }
  if (params.sortDir !== sortDirDefault) {
    sp.set('sortDir', params.sortDir)
  }
  if (params.registrar !== registrarDefault) {
    sp.set('registrar', params.registrar)
  }
  if (params.category !== categoryDefault) {
    sp.set('category', params.category)
  }
  return sp.toString()
}

export function mergeDirectoryParams(
  current: DirectoryParams,
  patch: Partial<DirectoryParams>,
): DirectoryParams {
  const category = patch.category ?? current.category
  const registrar =
    patch.category !== undefined
      ? registrarForCategorySelection(patch.category, current.registrar)
      : (patch.registrar ?? current.registrar)

  return parseDirectoryParams(
    {
      category,
      limit: patch.limit !== undefined ? String(patch.limit) : String(current.limit),
      page: patch.page !== undefined ? String(patch.page) : String(current.page),
      q: patch.q ?? current.q,
      registrar,
      sortDir: patch.sortDir ?? current.sortDir,
      sortField: patch.sortField ?? current.sortField,
    },
    {
      category: current.category,
      limit: current.limit,
      registrar: current.registrar,
      sortDir: current.sortDir,
      sortField: current.sortField,
    },
  )
}
