import { describe, expect, it } from 'vitest'

import {
  DIRECTORY_MAX_LIMIT,
  effectiveSearchQuery,
  mergeDirectoryParams,
  parseDirectoryParams,
  resolveDirectoryFetchParams,
  serializeDirectoryParams,
} from './params'

describe('parseDirectoryParams', () => {
  it('applies defaults', () => {
    expect(parseDirectoryParams({})).toEqual({
      category: 'any',
      limit: 25,
      page: 0,
      q: '',
      registrar: 'any',
      sortDir: 'desc',
      sortField: 'birthdate',
    })
  })

  it('reads block defaults when URL is empty', () => {
    expect(
      parseDirectoryParams(
        {},
        {
          category: 'corporate',
          limit: 10,
          registrar: 'us',
          sortDir: 'asc',
          sortField: 'name',
        },
      ),
    ).toMatchObject({
      category: 'corporate',
      limit: 10,
      registrar: 'us',
      sortDir: 'asc',
      sortField: 'name',
    })
  })

  it('clamps limit to DIRECTORY_MAX_LIMIT and page to max index', () => {
    const parsed = parseDirectoryParams({
      limit: '500',
      page: '99',
    })
    expect(parsed.limit).toBe(DIRECTORY_MAX_LIMIT)
    expect(parsed.page).toBe(39)
  })

  it('coerces invalid sort and category values', () => {
    const parsed = parseDirectoryParams({
      category: 'not-a-category',
      sortDir: 'sideways',
      sortField: 'invalid',
    })
    expect(parsed.category).toBe('any')
    expect(parsed.sortDir).toBe('desc')
    expect(parsed.sortField).toBe('birthdate')
  })

  it('accepts legacy nameSubstring as q', () => {
    expect(parseDirectoryParams({ nameSubstring: 'acme' }).q).toBe('acme')
  })
})

const BUILTIN_DEFAULTS = {
  category: 'any' as const,
  limit: 25,
  registrar: 'any',
  sortDir: 'desc' as const,
  sortField: 'birthdate' as const,
}

describe('serializeDirectoryParams round trip', () => {
  it('round-trips non-default values', () => {
    const original = parseDirectoryParams({
      category: 'corporate',
      limit: '10',
      page: '2',
      q: 'registry',
      registrar: 'us',
      sortDir: 'asc',
      sortField: 'name',
    })
    const qs = serializeDirectoryParams(original, BUILTIN_DEFAULTS)
    const roundTrip = parseDirectoryParams(new URLSearchParams(qs), BUILTIN_DEFAULTS)
    expect(roundTrip).toEqual(original)
  })

  it('omits built-in default params from the query string', () => {
    const qs = serializeDirectoryParams(parseDirectoryParams({}), BUILTIN_DEFAULTS)
    expect(qs).toBe('')
  })

  it('round-trips explicit overrides against non-default block defaults', () => {
    const blockDefaults = {
      category: 'ai' as const,
      limit: 10,
      registrar: 'us',
      sortDir: 'asc' as const,
      sortField: 'name' as const,
    }
    const cases: Array<ReturnType<typeof parseDirectoryParams>> = [
      parseDirectoryParams({ category: 'any' }, blockDefaults),
      parseDirectoryParams({ category: 'corporate' }, blockDefaults),
      parseDirectoryParams({ registrar: 'any' }, blockDefaults),
      parseDirectoryParams({ limit: '25' }, blockDefaults),
      parseDirectoryParams({ sortField: 'birthdate', sortDir: 'desc' }, blockDefaults),
    ]

    for (const original of cases) {
      const qs = serializeDirectoryParams(original, blockDefaults)
      const roundTrip = parseDirectoryParams(new URLSearchParams(qs), blockDefaults)
      expect(roundTrip).toEqual(original)
    }
  })

  it('keeps category=any in the URL when block default category is ai', () => {
    const blockDefaults = { category: 'ai' as const }
    const params = parseDirectoryParams({ category: 'any' }, blockDefaults)
    const qs = serializeDirectoryParams(params, blockDefaults)
    expect(qs).toContain('category=any')
    expect(parseDirectoryParams(new URLSearchParams(qs), blockDefaults).category).toBe('any')
  })
})

describe('mergeDirectoryParams category registrar', () => {
  const base = parseDirectoryParams({ category: 'ai', registrar: 'ai' })

  it('resets registrar when switching ai -> civil', () => {
    expect(mergeDirectoryParams(base, { category: 'civil', page: 0 })).toMatchObject({
      category: 'civil',
      registrar: 'any',
    })
  })

  it('resets registrar when switching public -> corporate', () => {
    const publicBase = parseDirectoryParams({ category: 'public', registrar: 'public' })
    expect(mergeDirectoryParams(publicBase, { category: 'corporate', page: 0 })).toMatchObject({
      category: 'corporate',
      registrar: 'any',
    })
  })

  it('resets registrar when switching ai -> any', () => {
    expect(mergeDirectoryParams(base, { category: 'any', page: 0 })).toMatchObject({
      category: 'any',
      registrar: 'any',
    })
  })

  it('keeps country registrar when switching any -> civil', () => {
    const withUs = parseDirectoryParams({ category: 'any', registrar: 'us' })
    expect(mergeDirectoryParams(withUs, { category: 'civil', page: 0 })).toMatchObject({
      category: 'civil',
      registrar: 'us',
    })
  })
})

describe('resolveDirectoryFetchParams', () => {
  it('does not leak ai registrar into corporate fetch', () => {
    expect(
      resolveDirectoryFetchParams({
        ...BUILTIN_DEFAULTS,
        category: 'corporate',
        page: 0,
        q: '',
        registrar: 'ai',
      }),
    ).toEqual({ category: 'corporate', nameSubstring: '', registrar: 'any' })
  })

  it('does not leak public registrar into civil fetch', () => {
    expect(
      resolveDirectoryFetchParams({
        ...BUILTIN_DEFAULTS,
        category: 'civil',
        page: 0,
        q: '',
        registrar: 'public',
      }),
    ).toEqual({ category: 'civil', nameSubstring: '', registrar: 'any' })
  })

  it('maps ai category to ai registrar', () => {
    expect(
      resolveDirectoryFetchParams({
        ...BUILTIN_DEFAULTS,
        category: 'ai',
        page: 0,
        q: '',
        registrar: 'any',
      }),
    ).toEqual({ category: undefined, nameSubstring: '', registrar: 'ai' })
  })

  it('passes country registrar through for civil', () => {
    expect(
      resolveDirectoryFetchParams({
        ...BUILTIN_DEFAULTS,
        category: 'civil',
        page: 0,
        q: '',
        registrar: 'us',
      }),
    ).toEqual({ category: 'civil', nameSubstring: '', registrar: 'us' })
  })

  it('passes country registrar through for corporate', () => {
    expect(
      resolveDirectoryFetchParams({
        ...BUILTIN_DEFAULTS,
        category: 'corporate',
        page: 0,
        q: '',
        registrar: 'sk',
      }),
    ).toEqual({ category: 'corporate', nameSubstring: '', registrar: 'sk' })
  })

  it('passes comma-separated country registrars through for civil', () => {
    expect(
      resolveDirectoryFetchParams({
        ...BUILTIN_DEFAULTS,
        category: 'civil',
        page: 0,
        q: '',
        registrar: 'us,sk',
      }),
    ).toEqual({ category: 'civil', nameSubstring: '', registrar: 'us,sk' })
  })
})

describe('effectiveSearchQuery', () => {
  it('drops single-character queries', () => {
    expect(effectiveSearchQuery('a')).toBe('')
  })

  it('keeps LEI-shaped short queries', () => {
    expect(effectiveSearchQuery('097900CAKA0000213957')).toBe('097900CAKA0000213957')
  })

  it('keeps entity id queries', () => {
    expect(effectiveSearchQuery('acme.public.entity.id')).toBe('acme.public.entity.id')
  })
})
