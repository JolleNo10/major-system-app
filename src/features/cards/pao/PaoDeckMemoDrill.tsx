import { useState, useEffect, useCallback, useRef } from 'react'
import type { Card } from '@/features/cards/shared/cards'
import type { PaoCard } from '@/features/cards/pao/paoCards'
import { groupTriples, roleAt } from '@/features/cards/pao/triples'
import { RoleTag, RoleValue } from '@/features/cards/pao/paoRoles'
import { DeckMemoResult } from '@/features/cards/shared/DeckMemoResult'
import { CardFace } from '@/features/cards/shared/CardFace'
import { buildDeck, parseCardCode } from '@/features/cards/shared/deck'
import { useDeckMemoHistory } from '@/features/cards/shared/useDeckMemoHistory'
import { useDelayedAdvance } from '@/core/scoring/useDelayedAdvance'
import { isOverlayOpen } from '@/core/ui/overlayGuard'

// PAO deck memo: memorise the deck in Person/Action/Object triples (the P of the
// first card + A of the second + O of the third form one image per 3 cards), then
// reproduce the card order blind. This controller preserves PAO triple study, role cues, and grouped progress while sharing card and history utilities.

function StoryLine({ triple, byNumber }: { triple: Card[]; byNumber: Record<string, PaoCard> }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
      {triple.map((card, j) => {
        const role = roleAt(j)
        const value = byNumber[card.number]?.[role] ?? ''
        return <RoleValue key={card.number} field={role} value={value} className="text-lg" />
      })}
    </div>
  )
}

type Phase = 'memo' | 'recall' | 'done'
type AnswerState = 'pending' | 'correct' | 'wrong'

interface Props {
  activeNumbers: string[]
  byNumber: Record<string, PaoCard>
  cardCount?: number
  historyKey?: string
  activeSuits?: string[]
  rankRange?: [number, number]
}

export function PaoDeckMemoDrill({ activeNumbers, byNumber, cardCount, historyKey, activeSuits, rankRange }: Props) {
  const [deck, setDeck] = useState<Card[]>(() => buildDeck(activeNumbers, cardCount))
  const triples = groupTriples(deck)

  const [phase, setPhase] = useState<Phase>('memo')
  const [memoPos, setMemoPos] = useState(0)  // indexes triples during memo
  const [recallPos, setRecallPos] = useState(0)  // indexes cards during recall
  const [input, setInput] = useState('')
  const [answerState, setAnswerState] = useState<AnswerState>('pending')
  const [results, setResults] = useState<boolean[]>([])
  const { history, currentRunAt, resetRun } = useDeckMemoHistory({
    historyKey, completed: phase === 'done', results, deckLength: deck.length,
    activeSuits: activeSuits ?? [], rankRange,
  })
  const { schedule, cancel } = useDelayedAdvance()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (phase === 'recall' && answerState === 'pending') inputRef.current?.focus()
  }, [phase, recallPos, answerState])

  const handleSubmit = useCallback(() => {
    if (answerState !== 'pending' || phase !== 'recall') return
    const target = deck[recallPos]
    const matched = parseCardCode(input, deck)
    const correct = matched?.number === target.number
    setAnswerState(correct ? 'correct' : 'wrong')
    setResults(prev => [...prev, correct])
    setInput('')
    schedule(() => {
      const next = recallPos + 1
      if (next >= deck.length) setPhase('done')
      else { setRecallPos(next); setAnswerState('pending') }
    }, correct ? 1200 : 1900)
  }, [answerState, phase, input, deck, recallPos, schedule])

  const restart = useCallback((reshuffle: boolean) => {
    cancel()
    if (reshuffle) setDeck(buildDeck(activeNumbers, cardCount))
    setPhase('memo')
    setMemoPos(0)
    setRecallPos(0)
    setInput('')
    setAnswerState('pending')
    setResults([])
    resetRun()
  }, [activeNumbers, cardCount, resetRun, cancel])

  // Memo phase keyboard: Space / → / Enter advances one triple
  useEffect(() => {
    if (phase !== 'memo') return
    const handler = (e: KeyboardEvent) => {
      if (isOverlayOpen()) return
      if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault()
        if (memoPos < triples.length - 1) setMemoPos(p => p + 1)
        else { setPhase('recall'); setRecallPos(0) }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [phase, memoPos, triples.length])

  // ── Memo phase ──────────────────────────────────────────────────────────────
  if (phase === 'memo') {
    const triple = triples[memoPos]
    const isLast = memoPos === triples.length - 1

    return (
      <div className="flex flex-col items-center gap-5 py-2">
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="uppercase tracking-widest">Memorize · triple</span>
          <span className="text-zinc-400 tabular-nums">{memoPos + 1} / {triples.length}</span>
        </div>

        {/* Progress strip — one mark per triple */}
        <div className="flex gap-1 flex-wrap justify-center max-w-sm">
          {triples.map((_, i) => (
            <div
              key={i}
              className={`h-1.5 w-5 rounded-full transition-colors ${
                i < memoPos ? 'bg-violet-600' : i === memoPos ? 'bg-violet-400' : 'bg-zinc-700'
              }`}
            />
          ))}
        </div>

        <div className="flex items-end gap-2">
          {triple.map((card, j) => (
            <div key={card.number} className="flex flex-col items-center gap-1.5">
              <RoleTag field={roleAt(j)} />
              <CardFace card={card} variant="pao-compact" />
            </div>
          ))}
        </div>

        <div className="max-w-md">
          <StoryLine triple={triple} byNumber={byNumber} />
        </div>

        {isLast ? (
          <button
            onClick={() => { setPhase('recall'); setRecallPos(0) }}
            className="px-6 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium transition-colors"
          >Start Recall →</button>
        ) : (
          <button
            onClick={() => setMemoPos(p => p + 1)}
            className="px-6 py-2.5 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-zinc-200 font-medium transition-colors"
          >Next →</button>
        )}

        <p className="text-xs text-zinc-700">Space / → to advance · reproduce the card order next</p>
      </div>
    )
  }

  // ── Recall phase ─────────────────────────────────────────────────────────────
  if (phase === 'recall') {
    const correctCard = deck[recallPos]
    const correctCount = results.filter(Boolean).length
    const tripleIdx = Math.floor(recallPos / 3)
    const posInTriple = recallPos % 3

    return (
      <div className="flex flex-col items-center gap-5 w-full py-2">
        <div className="flex justify-between w-full max-w-sm text-xs">
          <span className="text-zinc-500 uppercase tracking-widest">
            Recall · triple {tripleIdx + 1} · {roleAt(posInTriple)}
          </span>
          <span className="text-zinc-400 tabular-nums">
            {recallPos + 1} / {deck.length} &middot; {correctCount} ✓
          </span>
        </div>

        {/* Card slot */}
        {answerState === 'pending' && (
          <div className="w-36 h-52 rounded-2xl border-2 border-dashed border-zinc-700 bg-zinc-900 flex items-center justify-center">
            <span className="text-zinc-600 text-5xl font-black">?</span>
          </div>
        )}
        {answerState === 'correct' && (
          <div className="animate-deal">
            <CardFace variant="pao" card={correctCard} className="border-green-500" />
          </div>
        )}
        {answerState === 'wrong' && (
          <div className="relative animate-fade-in">
            <CardFace variant="pao" card={correctCard} className="border-red-500 opacity-75" />
            <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-red-950/70">
              <span className="text-red-400 text-5xl font-black">✗</span>
            </div>
          </div>
        )}

        {answerState === 'correct' && <p className="text-green-400 text-sm font-medium">Correct!</p>}
        {answerState === 'wrong' && (
          <p className="text-red-400 text-sm text-center">
            Wrong — was <span className="font-mono font-bold">{correctCard.rank}{correctCard.suit}</span>
          </p>
        )}

        {answerState === 'pending' && (
          <div className="flex gap-2 w-full max-w-xs">
            <input
              ref={inputRef}
              value={input}
              autoComplete="off"
              onChange={e => setInput(e.target.value.toUpperCase())}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSubmit() } }}
              placeholder="e.g. AC, 10H, KS"
              className="flex-1 px-3 py-2.5 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-violet-500 font-mono text-base tracking-wider"
              spellCheck={false}
            />
            <button
              onClick={handleSubmit}
              className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium transition-colors"
            >✓</button>
          </div>
        )}

        {/* Progress dots — grouped into triples */}
        <div className="flex gap-2 flex-wrap justify-center max-w-sm">
          {triples.map((triple, ti) => (
            <div key={ti} className="flex gap-1">
              {triple.map((_, j) => {
                const idx = ti * 3 + j
                const ok = results[idx]
                const isCurrent = idx === recallPos && answerState === 'pending'
                return (
                  <div
                    key={j}
                    className={`w-2.5 h-2.5 rounded-full ${
                      idx < results.length ? (ok ? 'bg-green-500' : 'bg-red-500')
                      : isCurrent ? 'bg-violet-500 animate-pulse'
                      : 'bg-zinc-700'
                    }`}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>
    )
  }

  return <DeckMemoResult
    deck={deck} results={results} history={history} currentRunAt={currentRunAt}
    activeSuits={activeSuits ?? []} rankRange={rankRange} historyEnabled={Boolean(historyKey)}
    onRestart={restart}
    formatTooltip={(index, card) => `Card ${index + 1}: ${card.rank}${card.suit}`}
  />
}
