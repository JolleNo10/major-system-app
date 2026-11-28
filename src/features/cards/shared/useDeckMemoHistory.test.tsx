// @vitest-environment jsdom
import { act, createElement, StrictMode, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDeckMemoHistory } from './useDeckMemoHistory'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | null = null
let data: Record<string, string> = {}
afterEach(() => { act(() => root?.unmount()); root = null; data = {}; vi.restoreAllMocks() })
function Harness({ historyKey }: { historyKey?: string }) {
  const [done, setDone] = useState(false)
  const [results, setResults] = useState<boolean[]>([])
  const { history, currentRunAt, resetRun } = useDeckMemoHistory({ historyKey, completed: done, results, deckLength: 2, activeSuits: ['♣'], rankRange: [1, 2] })
  return createElement('div', null,
    createElement('span', { 'data-testid': 'history' }, history.length),
    createElement('span', { 'data-testid': 'at' }, String(currentRunAt)),
    createElement('button', { onClick: () => { setResults([true, false]); setDone(true) } }, 'complete'),
    createElement('button', { onClick: () => { setDone(false); setResults([]); resetRun() } }, 'restart'),
  )
}
function mount(harness: ReactNode) { const el = document.createElement('div'); document.body.append(el); root = createRoot(el); act(() => root!.render(harness)); return el }

describe('useDeckMemoHistory', () => {
  it('records once on completion under StrictMode, measures duration, and records again after restart', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => data[key] ?? null, setItem: (key: string, value: string) => { data[key] = value } })
    let now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const el = mount(createElement(StrictMode, null, createElement(Harness, { historyKey: 'themed' })))
    expect(data.themed).toBeUndefined()
    now = 4500
    act(() => el.querySelector('button')!.click())
    let runs = JSON.parse(data.themed!)
    expect(runs).toHaveLength(1)
    expect(runs[0].ms).toBe(3500)
    expect(runs[0].ranks).toEqual([1, 2])
    act(() => el.querySelectorAll('button')[1].click())
    now = 5000
    act(() => el.querySelector('button')!.click())
    runs = JSON.parse(data.themed!)
    expect(runs).toHaveLength(2)
  })
  it('keeps histories isolated by caller-supplied key and skips persistence without a key', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => data[key] ?? null, setItem: (key: string, value: string) => { data[key] = value } })
    const el = mount(createElement(Harness, { historyKey: 'major-pao-deck-memo-history' }))
    act(() => el.querySelector('button')!.click())
    expect(data['major-pao-deck-memo-history']).toBeDefined()
    act(() => root?.unmount())
    root = null
    const second = mount(createElement(Harness, { historyKey: undefined }))
    act(() => second.querySelector('button')!.click())
    expect(Object.keys(data)).toEqual(['major-pao-deck-memo-history'])
  })
})
