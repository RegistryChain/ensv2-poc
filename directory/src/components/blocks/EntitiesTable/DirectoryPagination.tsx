import { MAX_PAGE_INDEX } from '@utilities/buildEntitiesListQuery'
import { pageWindow } from '@utilities/directory/query'
import React from 'react'

import classes from './index.module.scss'

export type DirectoryPaginationProps = {
  disabled?: boolean
  /** 0-based. */
  page: number
  pageCount: number
  limit: number
  rowsOnPage: number
  /** Null: not counted ("many"). */
  totalCount: null | number
  totalIsLowerBound?: boolean
  onPageChange: (page: number) => void
}

const fmt = (n: number) => n.toLocaleString('en-US')

/** « ‹ 1 … n › », "Showing a–b of N", go to page; never past page MAX_PAGE_INDEX + 1. */
export const DirectoryPagination: React.FC<DirectoryPaginationProps> = ({
  disabled = false,
  page,
  pageCount,
  limit,
  rowsOnPage,
  totalCount,
  totalIsLowerBound = false,
  onPageChange,
}) => {
  const current = page + 1
  const start = page * limit
  const shownMax = (MAX_PAGE_INDEX + 1) * limit
  const capped = totalCount !== null && totalCount > shownMax
  const of = totalCount === null ? 'many' : `${totalIsLowerBound ? 'at least ' : ''}${fmt(totalCount)}`
  const go = (p: number) => onPageChange(Math.min(Math.max(p, 1), pageCount) - 1)

  return (
    <div className={classes.pag}>
      <div className={classes.muted}>
        {rowsOnPage > 0 && `Showing ${fmt(start + 1)}–${fmt(start + rowsOnPage)} of ${of}`}
        {capped && <span className={classes.capNote}> · first {fmt(shownMax)} shown, refine filters</span>}
      </div>
      {pageCount > 1 && (
        <nav aria-label="Pages" className={classes.pages}>
          <button aria-label="First page" disabled={disabled || current === 1} onClick={() => go(1)} type="button">
            «
          </button>
          <button aria-label="Previous page" disabled={disabled || current === 1} onClick={() => go(current - 1)} type="button">
            ‹
          </button>
          {pageWindow(current, pageCount).map((p, i) =>
            p === 0 ? (
              <span className={classes.muted} key={`gap-${i}`}>
                …
              </span>
            ) : (
              <button
                aria-current={p === current ? 'page' : undefined}
                disabled={disabled}
                key={p}
                onClick={() => go(p)}
                type="button"
              >
                {fmt(p)}
              </button>
            ),
          )}
          <button aria-label="Next page" disabled={disabled || current === pageCount} onClick={() => go(current + 1)} type="button">
            ›
          </button>
          <button aria-label="Last page" disabled={disabled || current === pageCount} onClick={() => go(pageCount)} type="button">
            »
          </button>
        </nav>
      )}
      {pageCount > 2 && (
        <label className={`${classes.goto} ${classes.muted}`}>
          Go to page{' '}
          <input
            aria-label="Go to page"
            disabled={disabled}
            key={current}
            max={pageCount}
            min={1}
            defaultValue={current}
            onKeyDown={(e) => e.key === 'Enter' && go(Number((e.target as HTMLInputElement).value) || 1)}
            onBlur={(e) => Number(e.target.value) !== current && go(Number(e.target.value) || 1)}
            type="number"
          />
        </label>
      )}
    </div>
  )
}
