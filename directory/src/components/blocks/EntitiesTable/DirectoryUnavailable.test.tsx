import { isValidElement, type ReactElement, type ReactNode, type JSX } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import {
  DIRECTORY_UNAVAILABLE_MESSAGE,
  DirectoryUnavailable,
} from './DirectoryUnavailable'

vi.mock('./index.module.scss', () => ({ default: {} }))

function findRetryButton(node: ReactNode): ReactElement<{ onClick: () => void }> | null {
  if (!isValidElement(node)) {
    return null
  }
  const props = node.props as { children?: ReactNode; onClick?: () => void; type?: string }
  if (node.type === 'button' && props.type === 'button') {
    return node as ReactElement<{ onClick: () => void }>
  }
  const children = props.children
  if (Array.isArray(children)) {
    for (const child of children) {
      const found = findRetryButton(child)
      if (found) {
        return found
      }
    }
  } else if (children) {
    return findRetryButton(children)
  }
  return null
}

describe('DirectoryUnavailable', () => {
  it('renders the default unavailable message', () => {
    const html = renderToStaticMarkup(<DirectoryUnavailable onRetry={() => {}} />)
    expect(html).toContain(DIRECTORY_UNAVAILABLE_MESSAGE)
    expect(html).toContain('Retry')
  })

  it('calls onRetry when the retry button handler runs', () => {
    const onRetry = vi.fn()
    const tree = DirectoryUnavailable({ onRetry }) as JSX.Element
    const button = findRetryButton(tree)
    expect(button).not.toBeNull()
    button!.props.onClick()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
