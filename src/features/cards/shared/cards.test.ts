import { describe, expect, it } from 'vitest'
import { CARDS, CARD_NUMBERS, rankIndex } from './cards'

describe('Cards identity', () => {
  it('keeps all 52 unique numbers, suit boundaries and rank indexes stable', () => {
    expect(CARD_NUMBERS).toHaveLength(52)
    expect(new Set(CARD_NUMBERS).size).toBe(52)
    expect(CARDS[0]).toMatchObject({ suit: '♣', rank: 'A', number: '01' })
    expect(CARDS[12]).toMatchObject({ suit: '♣', rank: 'K', number: '13' })
    expect(CARDS[13]).toMatchObject({ suit: '♦', rank: 'A', number: '14' })
    expect(CARDS[25]).toMatchObject({ suit: '♦', rank: 'K', number: '26' })
    expect(CARDS[26]).toMatchObject({ suit: '♥', rank: 'A', number: '27' })
    expect(CARDS[38]).toMatchObject({ suit: '♥', rank: 'K', number: '39' })
    expect(CARDS[39]).toMatchObject({ suit: '♠', rank: 'A', number: '40' })
    expect(CARDS[51]).toMatchObject({ suit: '♠', rank: 'K', number: '52' })
    expect(rankIndex('01')).toBe(0)
    expect(rankIndex('13')).toBe(12)
    expect(rankIndex('14')).toBe(0)
    expect(rankIndex('52')).toBe(12)
  })
})
