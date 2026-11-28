import { useCallback, useLayoutEffect, useRef, useState } from 'react'

interface AnswerTimer {
  startedAt: number | null
  activeMs: number
  everPaused: boolean
}

function startTimer(): AnswerTimer {
  return { startedAt: Date.now(), activeMs: 0, everPaused: false }
}

function activeTime({ startedAt, activeMs }: AnswerTimer, now: number) {
  return startedAt === null ? activeMs : activeMs + now - startedAt
}

// A null startedAt freezes the active time until the next resume.
export function useAnswerTimer(question: unknown, answered: string | null) {
  const [timer, setTimer] = useState(startTimer)
  const current = useRef(timer)

  useLayoutEffect(() => {
    const fresh = startTimer()
    current.current = fresh
    setTimer(fresh)
  }, [question])

  const togglePause = useCallback(() => {
    if (answered !== null) return
    const prior = current.current
    const now = Date.now()
    const next = prior.startedAt === null
      ? { ...prior, startedAt: now }
      : { startedAt: null, activeMs: activeTime(prior, now), everPaused: true }
    current.current = next
    setTimer(next)
  }, [answered])

  const elapsedMs = useCallback(() => activeTime(current.current, Date.now()), [])
  const wasPaused = useCallback(() => current.current.everPaused, [])

  return { paused: timer.startedAt === null, togglePause, elapsedMs, wasPaused }
}
