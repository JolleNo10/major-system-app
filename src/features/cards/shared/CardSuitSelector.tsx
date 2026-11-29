import type { Suit } from '@/features/cards/shared/cards'
import { ALL_SUITS, numbersForSuits } from './cardSelection'

export function CardSuitSelector({ activeSuits, onToggleSuit }: { activeSuits: Set<Suit>; onToggleSuit: (suit: Suit) => void }) {
  const count = numbersForSuits(activeSuits).length
  return <div className="flex items-center gap-2 -mt-4">
    <span className="text-xs text-zinc-500 mr-1">Suits:</span>
    {ALL_SUITS.map(suit => {
      const active = activeSuits.has(suit)
      const isRed = suit === '♥' || suit === '♦'
      return <button key={suit} onClick={() => onToggleSuit(suit)} title={active ? `Remove ${suit}` : `Add ${suit}`}
        className={`w-9 h-9 rounded-lg text-lg font-bold transition-colors ${active ? isRed ? 'bg-rose-600/20 text-rose-400 border border-rose-600' : 'bg-zinc-700 text-zinc-100 border border-zinc-500' : 'bg-zinc-900 text-zinc-600 border border-zinc-800'}`}>{suit}</button>
    })}
    <span className="text-xs text-zinc-600 ml-1 tabular-nums">{count} cards</span>
  </div>
}
