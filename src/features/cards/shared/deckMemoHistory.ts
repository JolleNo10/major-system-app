import { RANKS } from '@/features/cards/shared/cards'

export interface DeckMemoRun {
  at: number
  score: number
  total: number
  suits: string[]
  ms: number
  ranks?: [number, number]
}
export const MAX_HISTORY = 100
const LAST_RANK = RANKS.length - 1
export const rankKey = (ranks?: [number, number]) => ranks && !(ranks[0] === 0 && ranks[1] === LAST_RANK) ? `${ranks[0]}-${ranks[1]}` : ''
export const rankLabel = (ranks?: [number, number]) => rankKey(ranks) ? `${RANKS[ranks![0]]}–${RANKS[ranks![1]]}` : ''
export function loadHistory(key?: string): DeckMemoRun[] {
  if (!key) return []
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return Array.isArray(value) ? value as DeckMemoRun[] : []
  } catch { return [] }
}
export const suitKey = (suits: string[]) => [...suits].sort().join('')
export const runPct = (run: DeckMemoRun) => Math.round((run.score / run.total) * 100)
export function fmtDuration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}
export function fmtDate(at: number): string {
  const date = new Date(at)
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}
export function createRun(at: number, startedAt: number, results: boolean[], total: number, suits: string[], ranks?: [number, number]): DeckMemoRun {
  return { at, score: results.filter(Boolean).length, total, suits, ms: at - startedAt, ...(rankKey(ranks) ? { ranks } : {}) }
}
export const prependRun = (history: DeckMemoRun[], run: DeckMemoRun) => [run, ...history].slice(0, MAX_HISTORY)
export function sameConfiguration(run: DeckMemoRun, total: number, suits: string[], ranks?: [number, number]): boolean {
  return run.total === total && suitKey(run.suits) === suitKey(suits) && rankKey(run.ranks) === rankKey(ranks)
}
export const filterHistory = (history: DeckMemoRun[], total: number, suits: string[], ranks?: [number, number]) => history.filter(run => sameConfiguration(run, total, suits, ranks))
export function bestRun(history: DeckMemoRun[], total: number, suits: string[], ranks?: [number, number]): DeckMemoRun | null {
  return filterHistory(history, total, suits, ranks).reduce<DeckMemoRun | null>((best, run) => !best || runPct(run) > runPct(best) ? run : best, null)
}
