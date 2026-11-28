import { describe, expect, it, vi } from 'vitest'
import { bestRun, filterHistory, loadHistory, prependRun, rankKey, runPct, type DeckMemoRun } from './deckMemoHistory'
const run = (at: number, suits = ['♣'], total = 10, ranks?: [number, number], score = 8): DeckMemoRun => ({ at, score, total, suits, ms: 1000, ...(ranks ? { ranks } : {}) })
describe('Deck Memo history domain', () => {
  it('treats absent and full ranks equally and suit order as irrelevant', () => {
    expect(rankKey([0, 12])).toBe(rankKey())
    expect(filterHistory([run(1, ['♥','♣']), run(2, ['♣'], 10, [1,2])], 10, ['♣','♥'])).toHaveLength(1)
  })
  it('caps newest-first history and keeps first tied best', () => {
    const history = prependRun(Array.from({ length: 100 }, (_, i) => run(i)), run(101))
    expect(history).toHaveLength(100)
    expect(history[0].at).toBe(101)
    expect(runPct(run(1, ['♣'], 10, undefined, 8))).toBe(80)
    expect(bestRun([run(2), run(1)], 10, ['♣'])?.at).toBe(2)
  })
  it('preserves rankless historical runs and safely handles malformed payloads', () => {
    const historical = run(7)
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify([historical]) })
    expect(loadHistory('history')).toEqual([historical])
    vi.stubGlobal('localStorage', { getItem: () => '{' })
    expect(loadHistory('history')).toEqual([])
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ at: 1 }) })
    expect(loadHistory('history')).toEqual([])
    expect(loadHistory(undefined)).toEqual([])
  })
})
