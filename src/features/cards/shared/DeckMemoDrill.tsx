import { useState, useEffect, useCallback, useRef } from 'react'
import type { Card } from '@/features/cards/shared/cards'
import { matchesAnswer } from '@/core/answerMatch'
import { DeckMemoResult } from '@/features/cards/shared/DeckMemoResult'
import { CardFace } from '@/features/cards/shared/CardFace'
import { buildDeck, parseCardCode } from '@/features/cards/shared/deck'
import { useDeckMemoHistory } from '@/features/cards/shared/useDeckMemoHistory'
import { useDelayedAdvance } from '@/core/scoring/useDelayedAdvance'
import { isOverlayOpen } from '@/core/ui/overlayGuard'
import { safeSet } from '@/core/storage'

const DECK_MEMO_ANSWER_KEY = 'major-deck-memo-answer'

type RecallMode = 'card' | 'word'

function RecallModeToggle({ mode, onChange }: { mode: RecallMode; onChange: (m: RecallMode) => void }) {
  return (
    <div className="flex gap-1 p-1 rounded-lg bg-zinc-800 self-center">
      {(['card', 'word'] as RecallMode[]).map(m => (
        <button
          key={m}
          onClick={() => onChange(m)}
          className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
            mode === m ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >{m === 'card' ? 'Answer: Card' : 'Answer: Word'}</button>
      ))}
    </div>
  )
}

type Phase = 'memo' | 'recall' | 'done'
type AnswerState = 'pending' | 'correct' | 'wrong'

interface Props {
  activeNumbers: string[]
  words: Record<string, string>
  cardCount?: number
  historyKey?: string
  activeSuits?: string[]
  rankRange?: [number, number]
}

export function DeckMemoDrill({ activeNumbers, words, cardCount, historyKey, activeSuits, rankRange }: Props) {
  const [deck, setDeck] = useState<Card[]>(() => buildDeck(activeNumbers, cardCount))
  const [phase, setPhase] = useState<Phase>('memo')
  const [memoPos, setMemoPos] = useState(0)
  const [recallPos, setRecallPos] = useState(0)
  const [input, setInput] = useState('')
  const [answerState, setAnswerState] = useState<AnswerState>('pending')
  const [results, setResults] = useState<boolean[]>([])
  const [recallMode, setRecallMode] = useState<RecallMode>(() => {
    try { return localStorage.getItem(DECK_MEMO_ANSWER_KEY) === 'word' ? 'word' : 'card' }
    catch { return 'card' }
  })
  const { history, currentRunAt, resetRun } = useDeckMemoHistory({
    historyKey, completed: phase === 'done', results, deckLength: deck.length,
    activeSuits: activeSuits ?? [], rankRange,
  })
  const { schedule, cancel } = useDelayedAdvance()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (phase === 'recall' && answerState === 'pending') {
      inputRef.current?.focus()
    }
  }, [phase, recallPos, answerState])

  const changeRecallMode = (mode: RecallMode) => {
    setRecallMode(mode)
    safeSet(DECK_MEMO_ANSWER_KEY, mode)
  }

  const handleSubmit = useCallback(() => {
    if (answerState !== 'pending' || phase !== 'recall') return
    const target = deck[recallPos]
    let correct: boolean
    if (recallMode === 'card') {
      const matched = parseCardCode(input, deck)
      correct = matched?.number === target.number
    } else {
      correct = matchesAnswer(input, words[target.number])
    }
    setAnswerState(correct ? 'correct' : 'wrong')
    setResults(prev => [...prev, correct])
    setInput('')
    schedule(() => {
      const next = recallPos + 1
      if (next >= deck.length) {
        setPhase('done')
      } else {
        setRecallPos(next)
        setAnswerState('pending')
      }
    }, correct ? 1400 : 2000)
  }, [answerState, phase, input, deck, recallPos, recallMode, words, schedule])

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

  // Memo phase keyboard: Space / → / Enter advances
  useEffect(() => {
    if (phase !== 'memo') return
    const handler = (e: KeyboardEvent) => {
      if (isOverlayOpen()) return
      if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault()
        if (memoPos < deck.length - 1) {
          setMemoPos(p => p + 1)
        } else {
          setPhase('recall')
          setRecallPos(0)
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [phase, memoPos, deck.length])

  // ── Memo phase ──────────────────────────────────────────────────────────────
  if (phase === 'memo') {
    const card = deck[memoPos]
    const isLast = memoPos === deck.length - 1

    return (
      <div className="flex flex-col items-center gap-5 py-2">
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="uppercase tracking-widest">Memorize</span>
          <span className="text-zinc-400 tabular-nums">{memoPos + 1} / {deck.length}</span>
        </div>

        {/* Progress strip */}
        <div className="flex gap-0.5 flex-wrap justify-center max-w-sm">
          {deck.map((_, i) => (
            <div
              key={i}
              className={`h-1.5 w-3.5 rounded-full transition-colors ${
                i < memoPos ? 'bg-violet-600' : i === memoPos ? 'bg-violet-400' : 'bg-zinc-700'
              }`}
            />
          ))}
        </div>

        <CardFace card={card} />

        <div className="text-center">
          <p className="text-zinc-500 text-xs font-mono tabular-nums">{card.number}</p>
          <p className="text-zinc-200 text-lg font-semibold mt-0.5">{words[card.number]}</p>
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

        <RecallModeToggle mode={recallMode} onChange={changeRecallMode} />

        <p className="text-xs text-zinc-700">Space / → to advance</p>
      </div>
    )
  }

  // ── Recall phase ─────────────────────────────────────────────────────────────
  if (phase === 'recall') {
    const correctCard = deck[recallPos]
    const correctCount = results.filter(Boolean).length

    return (
      <div className="flex flex-col items-center gap-5 w-full py-2">
        <div className="flex justify-between w-full max-w-sm text-xs">
          <span className="text-zinc-500 uppercase tracking-widest">Recall</span>
          <span className="text-zinc-400 tabular-nums">
            {recallPos + 1} / {deck.length} &middot; {correctCount} ✓
          </span>
        </div>

        <RecallModeToggle mode={recallMode} onChange={changeRecallMode} />

        {/* Card slot */}
        {answerState === 'pending' && (
          <div className="w-36 h-52 rounded-2xl border-2 border-dashed border-zinc-700 bg-zinc-900 flex items-center justify-center">
            <span className="text-zinc-600 text-5xl font-black">?</span>
          </div>
        )}
        {answerState === 'correct' && (
          <div className="animate-deal">
            <CardFace card={correctCard} className="border-green-500" />
          </div>
        )}
        {answerState === 'wrong' && (
          <div className="relative animate-fade-in">
            <CardFace card={correctCard} className="border-red-500 opacity-75" />
            <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-red-950/70">
              <span className="text-red-400 text-5xl font-black">✗</span>
            </div>
          </div>
        )}

        {answerState === 'correct' && (
          <p className="text-green-400 text-sm font-medium">Correct!</p>
        )}
        {answerState === 'wrong' && (
          <p className="text-red-400 text-sm text-center">
            {recallMode === 'card' ? (
              <>Wrong — was <span className="font-mono font-bold">{correctCard.rank}{correctCard.suit}</span> ({words[correctCard.number]})</>
            ) : (
              <>Wrong — was <span className="font-semibold">{words[correctCard.number]}</span> ({correctCard.rank}{correctCard.suit})</>
            )}
          </p>
        )}

        {answerState === 'pending' && (
          <div className="flex gap-2 w-full max-w-xs">
            <input
              ref={inputRef}
              value={input}
              autoComplete="off"
              onChange={e => setInput(recallMode === 'card' ? e.target.value.toUpperCase() : e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSubmit() } }}
              placeholder={recallMode === 'card' ? 'e.g. AC, 10H, KS' : 'Type the word...'}
              className="flex-1 px-3 py-2.5 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-violet-500 font-mono text-base tracking-wider"
              spellCheck={false}
            />
            <button
              onClick={handleSubmit}
              className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium transition-colors"
            >✓</button>
          </div>
        )}

        {/* Progress dots */}
        <div className="flex gap-1.5 flex-wrap justify-center max-w-sm">
          {results.map((ok, i) => (
            <div
              key={i}
              className={`w-2.5 h-2.5 rounded-full ${ok ? 'bg-green-500' : 'bg-red-500'}`}
              title={`${deck[i].rank}${deck[i].suit} — ${words[deck[i].number]}`}
            />
          ))}
          {answerState === 'pending' && (
            <div className="w-2.5 h-2.5 rounded-full bg-violet-500 animate-pulse" />
          )}
          {Array.from({
            length: deck.length - results.length - (answerState === 'pending' ? 1 : 0),
          }).map((_, i) => (
            <div key={`r-${i}`} className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
          ))}
        </div>
      </div>
    )
  }

  return <DeckMemoResult
    deck={deck} results={results} history={history} currentRunAt={currentRunAt}
    activeSuits={activeSuits ?? []} rankRange={rankRange} historyEnabled={Boolean(historyKey)}
    onRestart={restart}
    formatTooltip={(index, card) => `Card ${index + 1}: ${card.rank}${card.suit} — ${words[card.number]}`}
  />
}
