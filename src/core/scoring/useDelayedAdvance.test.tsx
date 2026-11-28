// @vitest-environment jsdom
import { act, createElement, StrictMode, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useDelayedAdvance } from './useDelayedAdvance'

let root: Root | null
let advance: ReturnType<typeof useDelayedAdvance>

function Harness({ onMount }: { onMount?: () => void }) {
  advance = useDelayedAdvance()
  const { schedule } = advance
  useEffect(() => {
    if (onMount) schedule(onMount, 100)
  }, [onMount, schedule])
  return null
}

beforeEach(() => {
  vi.useFakeTimers()
  root = createRoot(document.createElement('div'))
})

afterEach(() => {
  act(() => root?.unmount())
  vi.useRealTimers()
})

it('replaces a pending callback and clears the reference before running the replacement', () => {
  act(() => root!.render(createElement(Harness, {})))
  const first = vi.fn()
  const followup = vi.fn()
  const second = vi.fn(() => advance.schedule(followup, 10))
  advance.schedule(first, 100)
  vi.advanceTimersByTime(30)
  advance.schedule(second, 100)

  vi.advanceTimersByTime(99)
  expect(first).not.toHaveBeenCalled()
  expect(second).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(second).toHaveBeenCalledTimes(1)
  advance.cancel()
  vi.runAllTimers()
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledTimes(1)
  expect(followup).not.toHaveBeenCalled()
})

it('cancels explicitly and on unmount', () => {
  act(() => root!.render(createElement(Harness, {})))
  const callback = vi.fn()
  advance.schedule(callback, 100)
  advance.cancel()
  vi.runAllTimers()
  expect(callback).not.toHaveBeenCalled()

  advance.schedule(callback, 100)
  act(() => root!.unmount())
  root = null
  vi.runAllTimers()
  expect(callback).not.toHaveBeenCalled()
})

it('runs only the current effect timer after StrictMode replays the mount', () => {
  const callback = vi.fn()
  act(() => root!.render(createElement(StrictMode, null, createElement(Harness, { onMount: callback }))))
  expect(vi.getTimerCount()).toBe(1)
  vi.runAllTimers()
  expect(callback).toHaveBeenCalledTimes(1)
})
