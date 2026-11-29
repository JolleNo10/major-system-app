import { CARDS } from '@/features/cards/shared/cards'
import type { Card, Suit } from '@/features/cards/shared/cards'
import { shuffle } from '@/core/scoring/quiz'

export const SUIT_LETTERS: Record<string, Suit> = { C: '♣', D: '♦', H: '♥', S: '♠' }

export function parseCardCode(raw: string, candidates: readonly Card[] = CARDS): Card | null {
  const value = raw.trim().toUpperCase()
  if (value.length < 2) return null
  const suit = SUIT_LETTERS[value.slice(-1)]
  if (!suit) return null
  const rank = value.slice(0, -1)
  return candidates.find(card => card.rank === rank && card.suit === suit) ?? null
}

export function buildDeck(activeNumbers: readonly string[], count?: number): Card[] {
  const selected = new Set(activeNumbers)
  const shuffled = shuffle(CARDS.filter(card => selected.has(card.number)))
  return count !== undefined && count < shuffled.length ? shuffled.slice(0, count) : shuffled
}
