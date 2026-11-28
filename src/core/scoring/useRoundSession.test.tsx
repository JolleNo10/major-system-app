// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { makeRoundConfig, type RoundConfig } from './roundScheduler'
import { useRoundSession } from './useRoundSession'

const pool = ['a', 'b', 'c']
const config = makeRoundConfig(pool.length, { masteryLatencyFactor: 1, sessionUnmasteredShare: 0.5 })
const correct = { correct: true, recallMs: 100, hinted: false }
const wrong = { ...correct, correct: false }

let root: Root
let session: ReturnType<typeof useRoundSession>

function Harness({ cfg }: { cfg: RoundConfig }) {
  session = useRoundSession(pool, cfg)
  return null
}

function render(cfg: RoundConfig = config) {
  act(() => root.render(createElement(StrictMode, null, createElement(Harness, { cfg }))))
}

afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
})

it('folds successive answers into one session under StrictMode and resets it', () => {
  root = createRoot(document.createElement('div'))
  vi.spyOn(Math, 'random').mockReturnValue(0)
  render()
  expect(session).toMatchObject({ correct: 0, wrong: 0, streak: 0, bestStreak: 0 })
  expect(session.progress.byLevel).toEqual([3, 0, 0, 0])
  expect(session.select(pool)).toBe('a')

  act(() => {
    session.record('a', correct)
    expect(session.select(pool)).toBe('b')
    session.record('b', correct)
    expect(session.select(['b', 'c'])).toBe('c')
  })
  expect(session).toMatchObject({ correct: 2, wrong: 0, streak: 2, bestStreak: 2 })
  expect(session.progress.byLevel).toEqual([1, 2, 0, 0])

  act(() => session.record('b', wrong))
  expect(session).toMatchObject({ correct: 2, wrong: 1, streak: 0, bestStreak: 2 })
  expect(session.progress.levelOf('b')).toBe(0)

  act(() => {
    session.reset()
    expect(session.select(pool)).toBe('a')
  })
  expect(session).toMatchObject({ correct: 0, wrong: 0, streak: 0, bestStreak: 0 })
  expect(session.progress.byLevel).toEqual([3, 0, 0, 0])
})

it('selects with an explicit fresh config at reset and uses committed config for ordinary selection', () => {
  root = createRoot(document.createElement('div'))
  vi.spyOn(Math, 'random').mockReturnValue(0.99)
  const fresh = { ...config, needUnseen: 0, fastMs: 0 }
  render()
  const { select, record, reset } = session
  expect(select(pool)).toBe('c')
  act(() => {
    record('c', correct)
    reset()
    expect(select(pool, fresh)).toBe('a')
    expect(select(pool)).toBe('c')
  })

  render(fresh)
  expect(session.select).toBe(select)
  expect(select(pool)).toBe('a')
  act(() => record('a', correct))
  expect(session.correct).toBe(1)
  expect(session.progress.levelOf('a')).toBe(0)
})
