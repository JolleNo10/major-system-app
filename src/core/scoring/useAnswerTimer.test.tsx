// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { useAnswerTimer } from './useAnswerTimer'

let root: Root
let timer: ReturnType<typeof useAnswerTimer>

function Harness({ question, answered }: { question: object; answered: string | null }) {
  timer = useAnswerTimer(question, answered)
  return null
}

function render(question: object, answered: string | null = null) {
  act(() => root.render(createElement(StrictMode, null, createElement(Harness, { question, answered }))))
}

afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
})

it('counts active time across multiple pause cycles under StrictMode', () => {
  let now = 1000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  root = createRoot(document.createElement('div'))
  const question = {}
  render(question)
  expect(timer.wasPaused()).toBe(false)

  now = 1250
  expect(timer.elapsedMs()).toBe(250)
  act(() => timer.togglePause())
  expect(timer.paused).toBe(true)
  expect(timer.wasPaused()).toBe(true)
  now = 3000
  expect(timer.elapsedMs()).toBe(250)

  // Exercise two transitions before the rendered state can commit.
  act(() => {
    timer.togglePause()
    now = 3400
    timer.togglePause()
  })
  expect(timer.paused).toBe(true)
  now = 4000
  expect(timer.elapsedMs()).toBe(650)
  act(() => timer.togglePause())
  expect(timer.paused).toBe(false)
  now = 4100
  expect(timer.elapsedMs()).toBe(750)

  render(question, 'submitted')
  act(() => timer.togglePause())
  expect(timer.paused).toBe(false)
  now = 4200
  expect(timer.elapsedMs()).toBe(850)

  render({})
  expect(timer.paused).toBe(false)
  expect(timer.wasPaused()).toBe(false)
  expect(timer.elapsedMs()).toBe(0)
  now = 4210
  expect(timer.elapsedMs()).toBe(10)
})
