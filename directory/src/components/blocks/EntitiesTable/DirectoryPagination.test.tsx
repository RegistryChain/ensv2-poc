import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { DirectoryPagination } from './DirectoryPagination'

vi.mock('./index.module.scss', () => ({ default: {} }))

const base = { limit: 25, onPageChange: () => {}, page: 1, pageCount: 40, rowsOnPage: 25 }

describe('DirectoryPagination', () => {
  it('disables navigation while pending', () => {
    const html = renderToStaticMarkup(<DirectoryPagination {...base} disabled totalCount={5000} />)
    expect(html).toContain('disabled')
  })

  it('shows the range and the cap note past the page cap', () => {
    const html = renderToStaticMarkup(<DirectoryPagination {...base} totalCount={145620} />)
    expect(html).toContain('Showing 26–50 of 145,620')
    expect(html).toContain('first 1,000 shown, refine filters')
    expect(html).toContain('aria-current="page"')
  })

  it('says "many" for an uncounted total and has no cap note', () => {
    const html = renderToStaticMarkup(<DirectoryPagination {...base} pageCount={3} totalCount={null} />)
    expect(html).toContain('of many')
    expect(html).not.toContain('refine filters')
  })
})
