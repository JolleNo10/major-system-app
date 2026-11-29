import { describe, expect, it, vi } from 'vitest'
import { CARDS } from '@/features/cards/shared/cards'
import { buildDeck, parseCardCode } from './deck'

describe('shared deck utilities', () => {
  it.each(['AC', '10H', 'KS', ' ac '])('parses %s', raw => expect(parseCardCode(raw)).not.toBeNull())
  it.each(['1C', '14H', 'AX', ''])('rejects %s', raw => expect(parseCardCode(raw)).toBeNull())
  it('respects candidates and defaults to the canonical deck', () => {
    expect(parseCardCode('AC', [CARDS[1]])).toBeNull()
    expect(parseCardCode('AC')).toBe(CARDS[0])
  })
  it('builds a limited deck without mutating or duplicating identities', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const numbers = ['01', '02', '03']
    const deck = buildDeck(numbers, 2)
    expect(numbers).toEqual(['01', '02', '03'])
    expect(deck).toHaveLength(2)
    expect(new Set(deck.map(card => card.number)).size).toBe(2)
    vi.restoreAllMocks()
  })
})
