import { CARDS, RANKS, rankIndex } from '@/features/cards/shared/cards'
import type { Suit } from '@/features/cards/shared/cards'
import { readJSON, readString } from '@/core/storage'

export const ALL_SUITS: Suit[] = ['♣', '♦', '♥', '♠']
const LAST_RANK = RANKS.length - 1

export function numbersForSuits(suits: ReadonlySet<Suit>): string[] {
  return CARDS.filter(card => suits.has(card.suit)).map(card => card.number)
}

export function loadSuits(key: string): Set<Suit> {
  const parsed: unknown = readJSON(key, null)
  if (!Array.isArray(parsed)) return new Set(ALL_SUITS)
  const valid = [...new Set(parsed.filter((s): s is Suit => typeof s === 'string' && (ALL_SUITS as string[]).includes(s)))]
  return valid.length ? new Set(valid) : new Set(ALL_SUITS)
}

export function loadRankRange(key: string): [number, number] {
  const parsed: unknown = readJSON(key, null)
  if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(Number.isInteger) &&
      parsed[0] >= 0 && parsed[0] <= LAST_RANK && parsed[1] >= 0 && parsed[1] <= LAST_RANK && parsed[0] <= parsed[1]) {
    return [parsed[0], parsed[1]]
  }
  return [0, LAST_RANK]
}

export function limitByRank(numbers: string[], range: [number, number]): string[] {
  return numbers.filter(n => rankIndex(n) >= range[0] && rankIndex(n) <= range[1])
}

export function loadDeckCount(key: string, availableCount: number): number {
  const requested = parseInt(readString(key) ?? '', 10)
  return !isNaN(requested) && requested >= 2 ? Math.min(requested, availableCount) : availableCount
}

export function clampDeckCount(requestedCount: number, availableCount: number): number {
  return Math.max(Math.min(2, availableCount), Math.min(requestedCount, availableCount))
}

export function toggleActiveSuit(active: Set<Suit>, suit: Suit): Set<Suit> {
  if (active.has(suit) && active.size === 1) return active
  const next = new Set(active)
  if (next.has(suit)) next.delete(suit)
  else next.add(suit)
  return next
}
