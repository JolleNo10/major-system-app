import { useCallback, useEffect, useRef, useState } from 'react'
import { safeSet } from '@/core/storage'
import { createRun, loadHistory, prependRun, type DeckMemoRun } from './deckMemoHistory'

export function useDeckMemoHistory({ historyKey, completed, results, deckLength, activeSuits, rankRange }: {
  historyKey?: string
  completed: boolean
  results: boolean[]
  deckLength: number
  activeSuits: string[]
  rankRange?: [number, number]
}) {
  const [history, setHistory] = useState<DeckMemoRun[]>(() => loadHistory(historyKey))
  const startTimeRef = useRef(Date.now())
  const currentRunAtRef = useRef<number | null>(null)
  const [currentRunAt, setCurrentRunAt] = useState<number | null>(null)

  useEffect(() => {
    setHistory(loadHistory(historyKey))
  }, [historyKey])

  useEffect(() => {
    if (!completed || !historyKey || currentRunAtRef.current !== null) return
    const at = Date.now()
    currentRunAtRef.current = at
    setCurrentRunAt(at)
    const run = createRun(at, startTimeRef.current, results, deckLength, activeSuits, rankRange)
    const updated = prependRun(history, run)
    setHistory(updated)
    safeSet(historyKey, JSON.stringify(updated))
  }, [activeSuits, completed, deckLength, history, historyKey, rankRange, results])

  const resetRun = useCallback(() => {
    startTimeRef.current = Date.now()
    currentRunAtRef.current = null
    setCurrentRunAt(null)
  }, [])
  return { history, currentRunAt, resetRun }
}
