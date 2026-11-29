// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CARDS } from '@/features/cards/shared/cards'
import { DeckMemoResult } from './DeckMemoResult'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | null = null
afterEach(() => { act(() => root?.unmount()); root = null; document.body.replaceChildren() })
describe('DeckMemoResult', () => {
  it('renders score, current run, best presentation, tooltip, and restart controls', () => {
    const mount = document.createElement('div'); document.body.append(mount)
    const restart = vi.fn()
    const run = { at: 100, score: 2, total: 2, suits: ['♣'], ms: 12000 }
    act(() => { root = createRoot(mount); root.render(createElement(DeckMemoResult, {
      deck: [CARDS[0], CARDS[1]], results: [true, true], history: [run, { ...run, at: 50 }], currentRunAt: 100,
      activeSuits: ['♣'], historyEnabled: true, onRestart: restart,
      formatTooltip: (index: number, card: typeof CARDS[number]) => `Card ${index + 1}: ${card.rank}${card.suit} — word`,
    })) })
    expect(mount.textContent).toContain('2 / 2')
    expect(mount.textContent).toContain('100% correct')
    expect(mount.textContent).toContain('New best')
    expect(mount.querySelector('[title="Card 1: A♣ — word"]')).not.toBeNull()
    expect(mount.querySelector('.ring-1')).not.toBeNull()
    const buttons = [...mount.querySelectorAll('button')]
    act(() => { buttons[0].click(); buttons[1].click() })
    expect(restart).toHaveBeenNthCalledWith(1, false)
    expect(restart).toHaveBeenNthCalledWith(2, true)
  })
})
