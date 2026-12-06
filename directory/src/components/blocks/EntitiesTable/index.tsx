'use client'

import { loadDirectoryMeta, loadDirectoryResults } from '@root/app/directory/actions'
import { robotoMono } from '@root/app/fonts'
import { useLatestRequest } from '@hooks/useLatestRequest'
import { isEntityIdQuery, isLeiQuery } from '@utilities/buildEntitiesListQuery'
import { chainName } from '@utilities/chains'
import type { DirectoryMeta, DirectoryResults } from '@utilities/directory/getDirectoryResults'
import {
  DIRECTORY_DESCRIPTION,
  DIRECTORY_TITLE,
  jurisdictionLabel,
  KIND_FORMS,
  KIND_LABELS,
} from '@utilities/directory/labels'
import {
  type DirectoryQuery,
  pageCountOf,
  parseDirectoryQuery,
  patchDirectoryQuery,
  serializeDirectoryQuery,
} from '@utilities/directory/query'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import React, { Suspense, useCallback, useEffect, useState, useTransition } from 'react'

import { DirectoryPagination } from './DirectoryPagination'
import { DirectoryTable } from './DirectoryTable'
import { DirectoryUnavailable } from './DirectoryUnavailable'
import { FilterBar } from './FilterBar'
import type { EntitiesTableProps } from './types'

import classes from './index.module.scss'

const fmt = (n: number) => n.toLocaleString('en-US')

// demo-ui wraps this in the CMS BlockWrapper and Gutter; here the page layout frames it.
const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className={classes.directory}>
    <div className={`${classes.root} ${robotoMono.variable}`} data-color-theme="entity-blue">
      {children}
    </div>
  </div>
)

const EntitiesTableInner: React.FC<EntitiesTableProps> = (props) => {
  const { defaults = {}, description, heading } = props
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [, startTransition] = useTransition()
  const results = useLatestRequest()

  const query = parseDirectoryQuery(searchParams, defaults)

  const navigate = useCallback(
    (next: DirectoryQuery) => {
      const qs = serializeDirectoryQuery(next, defaults)
      startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }))
    },
    [defaults, pathname, router],
  )
  const change = useCallback(
    (patch: Partial<DirectoryQuery>) => navigate(patchDirectoryQuery(query, patch)),
    [navigate, query],
  )
  const clearAll = () =>
    navigate({
      ...parseDirectoryQuery({}, defaults),
      network: query.network,
      limit: query.limit,
      sort: query.sort,
    })

  const [meta, setMeta] = useState<DirectoryMeta | null>(null)
  useEffect(() => {
    let live = true
    loadDirectoryMeta(query.network)
      .then((m) => live && setMeta(m))
      .catch(() => live && setMeta({ facets: null, network: null, networks: [] }))
    return () => {
      live = false
    }
  }, [query.network])

  const [state, setState] = useState<{ loading: boolean; data: DirectoryResults | null }>({
    data: null,
    loading: true,
  })
  const [reload, setReload] = useState(0)
  const queryKey = serializeDirectoryQuery(query)
  useEffect(() => {
    const id = results.begin()
    setState((s) => ({ ...s, loading: true }))
    void loadDirectoryResults(Object.fromEntries(new URLSearchParams(queryKey)))
      .catch((): DirectoryResults => ({ status: 'unavailable' }))
      .then((data) => results.isLatest(id) && setState({ data, loading: false }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey is the query
  }, [queryKey, reload])

  // A pasted LEI jumps to its record once the search finds it.
  const ok = state.data?.status === 'ok' ? state.data : null
  useEffect(() => {
    const hit = ok?.rows[0]
    if (
      !state.loading &&
      hit?.id &&
      isLeiQuery(query.q) &&
      hit.lei === query.q.trim().toUpperCase()
    ) {
      router.push(`/entity/${encodeURIComponent(hit.id)}`)
    }
  }, [ok, query.q, router, state.loading])

  const [searchInput, setSearchInput] = useState(query.q)
  useEffect(() => setSearchInput(query.q), [query.q])
  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault()
    const q = searchInput.trim()
    if (isEntityIdQuery(q)) {
      router.push(`/entity/${encodeURIComponent(q.toLowerCase())}`)
      return
    }
    change({ q })
  }

  const facets = meta?.facets ?? null
  const rows = ok?.rows ?? []
  const total = ok ? ok.totalCount : null
  const pageCount = pageCountOf(total, query.limit, query.page, rows.length)

  const chips: { key: string; label: React.ReactNode; remove: Partial<DirectoryQuery> }[] = [
    ...(query.type !== 'all'
      ? [{ key: 'type', label: KIND_LABELS[query.type], remove: { type: 'all' as const } }]
      : []),
    ...query.jur.map((v) => ({
      key: `jur-${v}`,
      label: jurisdictionLabel(v).name,
      remove: { jur: query.jur.filter((x) => x !== v) },
    })),
    ...query.form.map((v) => ({
      key: `form-${v}`,
      label:
        facets?.form.find((f) => f.v === v)?.label ??
        KIND_FORMS[v as keyof typeof KIND_FORMS] ??
        `ELF ${v}`,
      remove: { form: query.form.filter((x) => x !== v) },
    })),
    ...query.chain.map((id) => ({
      key: `chain-${id}`,
      label: chainName(id),
      remove: { chain: query.chain.filter((x) => x !== id) },
    })),
    ...(query.reviews !== 'any'
      ? [
          {
            key: 'reviews',
            label: query.reviews === 'ranked' ? 'Ranked by reviews' : 'Flagged hidden',
            remove: { reviews: 'any' as const },
          },
        ]
      : []),
    ...(query.from || query.to
      ? [
          {
            key: 'formed',
            label: `Formed ${query.from || '…'} – ${query.to || '…'}`,
            remove: { from: '', to: '' },
          },
        ]
      : []),
    ...(query.q ? [{ key: 'q', label: `“${query.q}”`, remove: { q: '' } }] : []),
  ]

  return (
    <Shell>
      <section className={classes.hero}>
        <h1 className={classes.title}>{heading || DIRECTORY_TITLE}</h1>
        <p className={classes.lede}>{description || DIRECTORY_DESCRIPTION}</p>
        <div className={classes.finder}>
          <form className={classes.search} onSubmit={submitSearch} role="search">
            <svg
              aria-hidden
              className={classes.searchIcon}
              fill="none"
              height="18"
              stroke="currentColor"
              strokeWidth="2"
              viewBox="0 0 24 24"
              width="18"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              aria-label="Search the directory"
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name or Entity ID"
              type="search"
              value={searchInput}
            />
            <button type="submit">Search</button>
          </form>
          <FilterBar facets={facets} onChange={change} onClearAll={clearAll} query={query} />
        </div>
      </section>

      <div className={classes.bar}>
        <div className={classes.count}>
          {ok && (
            <>
              <b>{total === null ? 'Many' : `${ok.totalIsLowerBound ? '≥ ' : ''}${fmt(total)}`}</b>{' '}
              entities
              {query.sort === 'recent' && !query.q && !query.from && !query.to && (
                <span className={classes.muted}>
                  {query.reviews === 'ranked' ? ' · best rated first, one voice per wallet' : ' · recently added first'}
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {chips.length > 0 && (
        <div className={classes.chips}>
          {chips.map((chip) => (
            <span className={classes.chip} key={chip.key}>
              {chip.label}
              <button aria-label="Remove filter" onClick={() => change(chip.remove)} type="button">
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {state.data?.status === 'unavailable' && !state.loading ? (
        <DirectoryUnavailable onRetry={() => setReload((r) => r + 1)} />
      ) : !state.data ? (
        <div className={classes.loading}>Loading the directory…</div>
      ) : (
        <div
          aria-busy={state.loading || undefined}
          className={state.loading ? classes.pending : undefined}
        >
          <DirectoryTable onSort={(sort) => change({ sort })} rows={rows} sort={query.sort} />
          <DirectoryPagination
            disabled={state.loading}
            limit={query.limit}
            onPageChange={(page) => navigate({ ...query, page })}
            page={query.page}
            pageCount={pageCount}
            rowsOnPage={rows.length}
            totalCount={total}
            totalIsLowerBound={ok?.totalIsLowerBound}
          />
        </div>
      )}
    </Shell>
  )
}

export const EntitiesTable: React.FC<EntitiesTableProps> = (props) => (
  <Suspense
    fallback={
      <Shell>
        <div className={classes.loading}>Loading the directory…</div>
      </Shell>
    }
  >
    <EntitiesTableInner {...props} />
  </Suspense>
)
