// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SettingsProvider } from '@/app/settings/SettingsContext'
import * as attempts from '@/core/scoring/attemptStore'
import { STALE_MS } from '@/core/scoring/scoring'
import { loadStore } from './itemStore'
import { WordNumberDrill, type DrillConfig } from './WordNumberDrill'
import { WordsProvider } from './WordsContext'

const build = vi.fn((number: string) => ({ prompt: `Question ${number}`, answer: number, options: [number] }))
const config: DrillConfig = {
  dir: 'enc',
  build,
  promptLabel: 'What is the answer?',
  promptClass: '',
  isCorrect: (answer, expected) => answer === expected,
  showHint: false,
  inputPlaceholder: 'Answer',
}

let root: Root
let host: HTMLDivElement

function render(pool?: string[]) {
  act(() => root.render(
    <StrictMode>
      <SettingsProvider>
        <WordsProvider>
          <WordNumberDrill config={config} answerMode="multiple-choice" pool={pool} />
        </WordsProvider>
      </SettingsProvider>
    </StrictMode>,
  ))
}

function answer() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' }))
}

beforeEach(() => {
  localStorage.clear()
  build.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('records one accepted answer and discards an idle answer without score or evidence', () => {
  const addAttempt = vi.spyOn(attempts, 'addAttemptRaw').mockResolvedValue(undefined)
  render(['01', '02'])
  act(() => {
    vi.advanceTimersByTime(100)
    answer()
    answer()
  })
  expect(addAttempt.mock.calls).toEqual([
    ['enc:01', { at: Date.now(), ok: true, ms: 100 }],
  ])
  expect(loadStore()['enc:01']).toMatchObject({ correct: 1, wrong: 0 })
  expect(host.textContent).toContain('✓1✗0100%')

  act(() => vi.advanceTimersByTime(1500))
  expect(host.textContent).toContain('Question 02')
  act(() => {
    vi.advanceTimersByTime(STALE_MS + 1)
    answer()
  })
  expect(host.textContent).toContain('Not counted')
  expect(host.textContent).toContain('✓1✗0100%')
  expect(addAttempt).toHaveBeenCalledTimes(1)
  expect(Object.keys(loadStore())).toEqual(['enc:01'])
})

it('keeps the session for an equivalent pool and cancels advancement when a custom pool changes', () => {
  render(['01', '02'])
  expect(build).toHaveBeenCalledTimes(2) // StrictMode invokes the lazy initializer twice.
  act(answer)
  render(['01', '02'])
  expect(build).toHaveBeenCalledTimes(2)
  expect(host.textContent).toContain('✓1✗0100%')

  render(['03'])
  expect(host.textContent).toContain('Question 03')
  expect(host.textContent).toContain('✓0✗0')
  act(() => vi.advanceTimersByTime(1500))
  expect(host.textContent).toContain('Question 03')
  expect(build).toHaveBeenCalledTimes(3)
})

it('accepts an answer after pause use and cancels feedback when the range slider changes', () => {
  const addAttempt = vi.spyOn(attempts, 'addAttemptRaw').mockResolvedValue(undefined)
  render()
  const pause = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }))
  act(pause)
  act(() => vi.advanceTimersByTime(STALE_MS + 1))
  act(pause)
  act(() => vi.advanceTimersByTime(STALE_MS + 2))
  act(answer)
  expect(addAttempt.mock.lastCall?.[1]).toMatchObject({ ok: true, ms: STALE_MS + 2 })

  const end = host.querySelector('[aria-label="Range end"]')!
  act(() => end.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })))
  expect(host.textContent).toContain('Question 00')
  expect(host.textContent).toContain('✓0✗0')
  act(() => vi.advanceTimersByTime(1500))
  expect(host.textContent).toContain('Question 00')
  expect(build).toHaveBeenCalledTimes(3)
})
