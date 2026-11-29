// @vitest-environment jsdom
import { act, StrictMode, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SettingsProvider } from '@/app/settings/SettingsContext'
import { DEFAULT_SETTINGS } from '@/app/settings/settings'
import { CARDS } from '@/features/cards/shared/cards'
import * as scheduler from '@/core/scoring/roundScheduler'
import { masteryFastMs } from '@/core/scoring/scoring'
import { ThemedCardsDrill } from '../themed/ThemedCardsDrill'
import { CardWordsProvider } from '../themed/CardWordsContext'
import { PaoCardsDrill } from '../pao/PaoCardsDrill'
import { PaoDeckMemoDrill } from '../pao/PaoDeckMemoDrill'
import { DeckMemoDrill } from './DeckMemoDrill'
import { PaoCardsProvider } from '../pao/PaoCardsContext'
import { buildPaoCards, PAO_FIELDS, PAO_SHIPPED, paoKey } from '../pao/paoCards'

let host: HTMLDivElement
let root: Root | null

function render(children: ReactNode) {
  act(() => root!.render(<StrictMode><SettingsProvider>{children}</SettingsProvider></StrictMode>))
}

function click(selector: string) {
  act(() => host.querySelector<HTMLButtonElement>(selector)!.click())
}

function clickText(text: string) {
  act(() => [...host.querySelectorAll('button')].find(button => button.textContent!.includes(text))!.click())
}

function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function enter(input: HTMLInputElement) {
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
}

function decodeInput(field: string) {
  return host.querySelector<HTMLInputElement>(`[aria-label="Card for ${field}"]`)!
}

beforeEach(() => {
  localStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
})

afterEach(() => {
  act(() => root?.unmount())
  host.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('falls back to Card-to-Word and cancels feedback when suits change, keeping the last suit', () => {
  localStorage.setItem('major-themed-cards-drilltype', 'card-to-number')
  localStorage.setItem('major-themed-cards-suits', JSON.stringify(['♣', '♠']))
  const storeWrite = vi.spyOn(Storage.prototype, 'setItem')
  render(<CardWordsProvider><ThemedCardsDrill answerMode="multiple-choice" /></CardWordsProvider>)
  expect(host.textContent).toContain('What is the word for')
  expect(host.textContent).toContain('Card → Word')
  expect(host.textContent).toContain('Deck Memo')
  expect(host.textContent).not.toContain('Card → Number')

  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' })))
  expect(host.textContent).toMatch(/✓[01]✗[01]\d+%/)
  expect(localStorage.getItem('major-item-data')).toBeNull()
  click('[title="Remove ♣"]')
  const spade = CARDS.find(card => card.suit === '♠')!
  expect(host.textContent).toContain(`= ${spade.number}`)
  expect(host.textContent).toContain('✓0✗0')
  act(() => vi.advanceTimersByTime(1500))
  expect(host.textContent).toContain(`= ${spade.number}`)
  click('[title="Remove ♠"]')
  expect(localStorage.getItem('major-themed-cards-suits')).toBe(JSON.stringify(['♠']))
  expect(storeWrite.mock.calls.filter(([key]) => key === 'major-themed-cards-suits')).toHaveLength(1)
})

it('selects PAO Encode with fresh triple mastery configuration after switching and narrowing ranks', () => {
  localStorage.setItem('major-pao-drilltype', 'decode')
  localStorage.setItem('major-pao-suits', JSON.stringify(['♣']))
  const select = vi.spyOn(scheduler, 'selectNext')
  const record = vi.spyOn(scheduler, 'recordAnswer')
  const fastMs = masteryFastMs(DEFAULT_SETTINGS.masteryLatencyFactor)
  render(<PaoCardsProvider><PaoCardsDrill answerMode="typing" /></PaoCardsProvider>)
  expect(select.mock.lastCall?.[2]).toMatchObject({ batchSize: 13, fastMs })

  clickText('Encode')
  expect(select.mock.lastCall?.[2]).toMatchObject({ batchSize: 13, fastMs: fastMs * 3 })
  click('[title="Start range at A"]')
  const card = CARDS.find(card => card.suit === '♣' && card.rank === 'A')!
  expect(select.mock.lastCall?.slice(1, 2)).toEqual([[card.number]])
  expect(select.mock.lastCall?.[2]).toMatchObject({ batchSize: 1, fastMs: fastMs * 3 })

  for (const field of PAO_FIELDS) {
    const label = field[0].toUpperCase() + field.slice(1)
    type(host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!, PAO_SHIPPED[paoKey(card.number, field)])
  }
  const person = host.querySelector<HTMLInputElement>('[aria-label="Person"]')!
  act(() => {
    vi.advanceTimersByTime(fastMs + 200)
    enter(person)
    enter(person)
  })
  expect(record).toHaveBeenCalledTimes(1)
  expect(record.mock.lastCall?.[2]).toMatchObject({ correct: true })
  expect(record.mock.lastCall?.[3].fastMs).toBe(fastMs * 3)
  expect(host.textContent).toContain('50% · 0/1')
})

it('scores each distinct-card Decode cue once and cancels completion advance when cues change', () => {
  localStorage.setItem('major-pao-drilltype', 'decode')
  localStorage.setItem('major-pao-suits', JSON.stringify(['♣']))
  localStorage.setItem('major-pao-decode-fields', JSON.stringify(['action', 'person']))
  const record = vi.spyOn(scheduler, 'recordAnswer')
  render(<PaoCardsProvider><PaoCardsDrill answerMode="typing" /></PaoCardsProvider>)
  const [first, second] = CARDS.filter(card => card.suit === '♣')
  expect([...host.querySelectorAll('input')].map(input => input.getAttribute('aria-label')))
    .toEqual(['Card for Person', 'Card for Action'])
  const person = decodeInput('Person')
  type(person, `${first.rank}C`)
  act(() => {
    enter(person)
    enter(person)
  })
  expect(record).toHaveBeenCalledTimes(1)
  expect(host.textContent).toContain('✓1✗0100%')
  act(() => vi.advanceTimersByTime(2000))
  expect(decodeInput('Person').disabled).toBe(true)
  const action = decodeInput('Action')
  expect(action.disabled).toBe(false)
  type(action, `${second.rank}C`)
  act(() => enter(action))
  expect(record.mock.calls.map(([, key, answer]) => [key, answer.correct]))
    .toEqual([[first.number, true], [second.number, true]])
  act(() => vi.advanceTimersByTime(1399))
  expect(decodeInput('Action').disabled).toBe(true)
  act(() => vi.advanceTimersByTime(1))
  expect(decodeInput('Person').disabled).toBe(false)
  expect(decodeInput('Action').disabled).toBe(false)
  expect(host.textContent).not.toContain(PAO_SHIPPED[paoKey(first.number, 'person')])

  const [third, fourth] = CARDS.filter(card => card.suit === '♣').slice(2)
  type(decodeInput('Person'), `${third.rank}C`)
  act(() => enter(decodeInput('Person')))
  type(decodeInput('Action'), `${fourth.rank}C`)
  act(() => enter(decodeInput('Action')))
  clickText('Object')
  const replacement = host.textContent
  expect(decodeInput('Object').disabled).toBe(false)
  expect(decodeInput('Person').value).toBe('')
  expect(replacement).toContain('✓4✗0100%')
  act(() => vi.advanceTimersByTime(2000))
  expect(host.textContent).toBe(replacement)
})

it.each(['themed', 'pao'])('records completed %s Deck Memo runs and cancels pending recall on unmount', flavor => {
  const [card] = CARDS
  const historyKey = `test-${flavor}-history`
  const props = { activeNumbers: [card.number], activeSuits: [card.suit], historyKey }
  render(flavor === 'themed'
    ? <DeckMemoDrill {...props} words={{ [card.number]: 'Ace' }} />
    : <PaoDeckMemoDrill {...props} byNumber={Object.fromEntries(buildPaoCards(PAO_SHIPPED).map(c => [c.number, c]))} />)

  if (flavor === 'themed') {
    clickText('Word')
    expect(localStorage.getItem('major-deck-memo-answer')).toBe('word')
    clickText('Card')
    expect(localStorage.getItem('major-deck-memo-answer')).toBe('card')
  }
  clickText('Start Recall')
  type(host.querySelector('input')!, 'AC')
  clickText('✓')
  const delay = flavor === 'themed' ? 1400 : 1200
  act(() => vi.advanceTimersByTime(delay - 1))
  expect(localStorage.getItem(historyKey)).toBeNull()
  act(() => vi.advanceTimersByTime(1))
  const history = localStorage.getItem(historyKey)!
  expect(JSON.parse(history)).toMatchObject([{ score: 1, total: 1 }])

  clickText('Same order')
  clickText('Start Recall')
  const schedule = vi.spyOn(globalThis, 'setTimeout')
  const cancel = vi.spyOn(globalThis, 'clearTimeout')
  clickText('✓') // Incorrect, with a pending feedback transition.
  const pending = schedule.mock.calls.findIndex(([, ms]) => ms === (flavor === 'themed' ? 2000 : 1900))
  expect(pending).toBeGreaterThanOrEqual(0)
  const timer = schedule.mock.results[pending].value
  act(() => root!.unmount())
  root = null
  expect(cancel).toHaveBeenCalledWith(timer)
  vi.runAllTimers()
  expect(localStorage.getItem(historyKey)).toBe(history)
})
