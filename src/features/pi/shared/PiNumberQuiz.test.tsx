// @vitest-environment jsdom
import { act, StrictMode, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as attempts from '@/core/scoring/attemptStore'
import { PiNumberQuiz } from './PiNumberQuiz'

let host: HTMLDivElement
let root: Root | null

function render(overrides: Partial<ComponentProps<typeof PiNumberQuiz>>) {
  act(() => root!.render(
    <StrictMode>
      <PiNumberQuiz
        answerMode="multiple-choice"
        answerSize={1}
        sequence={['14']}
        anchor={1}
        words={{ '14': 'word' }}
        onExit={vi.fn()}
        {...overrides}
      />
    </StrictMode>,
  ))
}

function option(value: string) {
  return [...host.querySelectorAll('button')].find(button => button.textContent?.slice(1) === value)!
}

beforeEach(() => {
  localStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.useFakeTimers()
})

afterEach(() => {
  act(() => root?.unmount())
  host.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('reports completion once, restarts the quiz, and cancels incorrect feedback on unmount', () => {
  const addAttempt = vi.spyOn(attempts, 'addAttemptRaw').mockResolvedValue(undefined)
  const onComplete = vi.fn()
  const onPairAnswered = vi.fn()
  render({ distractorPool: ['14', '15'], onComplete, onPairAnswered })
  const correctOption = option('14')
  act(() => {
    correctOption.click()
    correctOption.click()
  })
  expect(onPairAnswered).toHaveBeenCalledTimes(1)
  expect(addAttempt.mock.lastCall).toEqual(['pi:1', expect.objectContaining({ ok: true })])
  act(() => vi.advanceTimersByTime(99))
  expect(onComplete).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(1))
  expect(onComplete.mock.calls).toEqual([[{ anchor: 1, correctness: [true] }]])

  act(() => [...host.querySelectorAll('button')].find(button => button.textContent === 'Try again')!.click())
  act(() => option('15').click())
  expect(addAttempt.mock.lastCall).toEqual(['pi:1', expect.objectContaining({ ok: false })])
  act(() => vi.advanceTimersByTime(1199))
  expect(onComplete).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(1)
  act(() => root!.unmount())
  root = null
  expect(vi.getTimerCount()).toBe(0)
  vi.runAllTimers()
  expect(onComplete).toHaveBeenCalledTimes(1)
})

it('records each pair in a typed batch once and reports its results after incorrect feedback', () => {
  const addAttempt = vi.spyOn(attempts, 'addAttemptRaw').mockResolvedValue(undefined)
  const onComplete = vi.fn()
  const onPairAnswered = vi.fn()
  render({ answerMode: 'typing', answerSize: 10, sequence: ['14', '15'], anchor: 11, onComplete, onPairAnswered })
  const [first, second] = host.querySelectorAll('input')
  act(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setValue.call(first, '14')
    first.dispatchEvent(new Event('input', { bubbles: true }))
    setValue.call(second, '16')
    second.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const submit = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('Submit'))!
  act(() => {
    submit.click()
    submit.click()
  })
  expect(onPairAnswered.mock.calls).toEqual([[11, true, expect.any(Number)], [12, false, expect.any(Number)]])
  expect(addAttempt.mock.calls.map(([key, attempt]) => [key, attempt.ok])).toEqual([['pi:11', true], ['pi:12', false]])
  act(() => vi.advanceTimersByTime(1199))
  expect(onComplete).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(1))
  expect(onComplete.mock.calls).toEqual([[{ anchor: 11, correctness: [true, false] }]])
})
