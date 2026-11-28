import { useCallback, useLayoutEffect, useRef } from 'react'

export function useDelayedAdvance() {
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancel = useCallback(() => {
    if (pending.current === null) return
    clearTimeout(pending.current)
    pending.current = null
  }, [])

  const schedule = useCallback((callback: () => void, delayMs: number) => {
    cancel()
    pending.current = setTimeout(() => {
      pending.current = null
      callback()
    }, delayMs)
  }, [cancel])

  useLayoutEffect(() => cancel, [cancel])

  return { schedule, cancel }
}
