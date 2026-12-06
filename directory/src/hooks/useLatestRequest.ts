import { useCallback, useRef } from 'react'

/** Testable out-of-order guard for async client requests. */
export function createLatestGuard() {
  let latestId = 0
  return {
    isLatest(id: number): boolean {
      return id === latestId
    },
    next(): number {
      latestId += 1
      return latestId
    },
  }
}

export function useLatestRequest() {
  const latestRef = useRef(0)

  const begin = useCallback(() => {
    latestRef.current += 1
    return latestRef.current
  }, [])

  const isLatest = useCallback((id: number) => id === latestRef.current, [])

  return { begin, isLatest }
}
