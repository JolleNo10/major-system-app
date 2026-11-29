import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CARDS } from '@/features/cards/shared/cards'
import type { Suit } from '@/features/cards/shared/cards'
import { ALL_SUITS, clampDeckCount, loadDeckCount, loadRankRange, loadSuits, limitByRank, numbersForSuits, toggleActiveSuit } from './cardSelection'

describe('card selection', () => {
  beforeEach(() => { vi.stubGlobal('localStorage', { getItem: vi.fn(() => null) }) })
  it('keeps canonical suit and card order', () => {
    expect(ALL_SUITS).toEqual(['♣', '♦', '♥', '♠'])
    expect(numbersForSuits(new Set(['♠', '♣']))).toEqual(CARDS.filter(c => c.suit === '♣' || c.suit === '♠').map(c => c.number))
  })
  it('validates and deduplicates saved suits', () => {
    vi.stubGlobal('localStorage', { getItem: () => '["♥","♥","bad"]' })
    expect([...loadSuits('s')]).toEqual(['♥'])
    vi.stubGlobal('localStorage', { getItem: () => 'null' })
    expect([...loadSuits('s')]).toEqual(ALL_SUITS)
    vi.stubGlobal('localStorage', { getItem: () => '{"suit":"♣"}' })
    expect([...loadSuits('s')]).toEqual(ALL_SUITS)
  })
  it('validates rank ranges and filters inclusively', () => {
    vi.stubGlobal('localStorage', { getItem: () => '[0,1]' })
    expect(loadRankRange('r')).toEqual([0, 1])
    for (const malformed of ['[1.5,2]', '[3,2]', '[0,13]', '[0]']) {
      vi.stubGlobal('localStorage', { getItem: () => malformed })
      expect(loadRankRange('r')).toEqual([0, 12])
    }
    expect(limitByRank(['01','02','03'], [1, 2])).toEqual(['02','03'])
  })
  it('loads and clamps deck counts, including one available card', () => {
    vi.stubGlobal('localStorage', { getItem: () => '4tail' })
    expect(loadDeckCount('d', 3)).toBe(3)
    expect(clampDeckCount(4, 1)).toBe(1)
    expect(clampDeckCount(1, 5)).toBe(2)
  })
  it('protects the last selected suit', () => {
    const selected = new Set<Suit>(['♣'])
    expect(toggleActiveSuit(selected, '♣')).toBe(selected)
  })
})
