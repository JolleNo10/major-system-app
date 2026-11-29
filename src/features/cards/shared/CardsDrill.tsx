import { useState, useCallback, useRef, useMemo } from 'react'
import { useSettings } from '@/app/settings/SettingsContext'
import { useAnswerTimer } from '@/core/scoring/useAnswerTimer'
import { MultipleChoice } from '@/core/ui/MultipleChoice'
import { TypingInput } from '@/core/ui/TypingInput'
import { ScoreBar } from '@/core/ui/ScoreBar'
import { STALE_MS } from '@/core/scoring/scoring'
import { adjustLatency } from '@/core/scoring/typingSpeed'
import { recallColor } from '@/core/scoring/recallColor'
import { makeRoundConfig, type RoundConfig } from '@/core/scoring/roundScheduler'
import { useRoundSession } from '@/core/scoring/useRoundSession'
import { useDelayedAdvance } from '@/core/scoring/useDelayedAdvance'
import { shuffle, pickDistractors } from '@/core/scoring/quiz'
import { readString, safeSet } from '@/core/storage'
import { matchesAnswer } from '@/core/answerMatch'
import { CARDS } from '@/features/cards/shared/cards'
import type { Card, Suit } from '@/features/cards/shared/cards'
import type { AnswerMode } from '@/core/types'
import { DeckMemoDrill } from '@/features/cards/shared/DeckMemoDrill'
import { loadSuits, loadRankRange, numbersForSuits, limitByRank, loadDeckCount, clampDeckCount, toggleActiveSuit } from '@/features/cards/shared/cardSelection'
import { CardSuitSelector } from '@/features/cards/shared/CardSuitSelector'
import { RankRangeSelector } from '@/features/cards/shared/RankRangeSelector'

const DRILL_TYPES = ['card-to-word', 'deck-memo'] as const
type CardsDrillType = typeof DRILL_TYPES[number]

const DRILL_LABELS: Record<CardsDrillType, string> = {
  'card-to-word': 'Card → Word',
  'deck-memo': 'Deck Memo',
}

interface Question {
  card: Card
  correctAnswer: string
  options: string[]
}

function makeQuestion(number: string, cardNumbers: string[], words: Record<string, string>): Question {
  const card = CARDS.find(c => c.number === number)!
  const correctAnswer = words[number]
  const distractors = pickDistractors(number, cardNumbers).map(n => words[n])
  return { card, correctAnswer, options: shuffle([correctAnswer, ...distractors]) }
}

interface Props {
  answerMode: AnswerMode
  words: Record<string, string>
  storagePrefix?: string
  onEditWords?: () => void
}

export function CardsDrill({
  answerMode,
  words,
  storagePrefix = 'major-cards',
  onEditWords,
}: Props) {
  const { settings } = useSettings()

  const drilltypeKey = `${storagePrefix}-drilltype`
  const suitsKey = `${storagePrefix}-suits`
  const deckCountKey = `${storagePrefix}-deck-count`
  const rankRangeKey = `${storagePrefix}-rank-range`

  const [drillType, setDrillType] = useState<CardsDrillType>(() => {
    return readString(drilltypeKey) === 'deck-memo' ? 'deck-memo' : 'card-to-word'
  })

  const [activeSuits, setActiveSuits] = useState<Set<Suit>>(() => loadSuits(suitsKey))

  const activeNumbers = useMemo(() => numbersForSuits(activeSuits), [activeSuits])

  // Rank range applies only to Deck Memo with exactly one suit selected.
  const [rankRange, setRankRange] = useState<[number, number]>(() => loadRankRange(rankRangeKey))
  const singleSuit = activeSuits.size === 1
  const memoNumbers = singleSuit ? limitByRank(activeNumbers, rankRange) : activeNumbers

  const [deckCount, setDeckCount] = useState<number>(() => loadDeckCount(deckCountKey, activeNumbers.length))

  const cfg = useMemo(() => makeRoundConfig(activeNumbers.length, settings), [activeNumbers.length, settings])
  const {
    correct: sessionCorrect, wrong: sessionWrong, streak, bestStreak, progress,
    select, record, reset,
  } = useRoundSession(activeNumbers, cfg)
  const { schedule, cancel } = useDelayedAdvance()

  const [question, setQuestion] = useState(() => makeQuestion(select(activeNumbers, cfg), activeNumbers, words))
  const [feedback, setFeedback] = useState<{ value: string; correct: boolean; ms: number; discarded: boolean } | null>(null)
  const submitted = useRef(false)
  const answered = feedback?.value ?? null
  const { paused, togglePause, elapsedMs, wasPaused } = useAnswerTimer(question, answered)

  const next = useCallback((nums: string[], freshConfig?: RoundConfig) => {
    setQuestion(makeQuestion(select(nums, freshConfig), nums, words))
    submitted.current = false
    setFeedback(null)
  }, [select, words])

  const resetSession = useCallback((nums: string[]) => {
    cancel()
    reset()
    next(nums, makeRoundConfig(nums.length, settings))
  }, [cancel, reset, next, settings])

  const handleAnswer = useCallback((value: string) => {
    if (submitted.current || paused) return
    submitted.current = true
    const ms = elapsedMs()
    const correct = matchesAnswer(value, question.correctAnswer)
    const discarded = !wasPaused() && ms > STALE_MS
    setFeedback({ value, correct, ms, discarded })
    if (!discarded) {
      const chars = answerMode === 'typing' ? question.correctAnswer.length : 0
      record(question.card.number, { correct, recallMs: adjustLatency(ms, answerMode, chars), hinted: false })
    }
    schedule(() => next(activeNumbers), 1500)
  }, [paused, elapsedMs, question, wasPaused, answerMode, record, schedule, next, activeNumbers])

  const switchDrillType = (newType: CardsDrillType) => {
    if (newType === drillType) return
    safeSet(drilltypeKey, newType)
    setDrillType(newType)
    resetSession(activeNumbers)
  }

  const toggleSuit = (suit: Suit) => {
    const nextSuits = toggleActiveSuit(activeSuits, suit)
    if (nextSuits === activeSuits) return
    setActiveSuits(nextSuits)
    safeSet(suitsKey, JSON.stringify([...nextSuits]))
    const nums = numbersForSuits(nextSuits)
    setDeckCount(count => Math.min(count, nums.length))
    resetSession(nums)
  }

  const { pct, mastered, total, all: setComplete } = progress

  const { card } = question
  const colorCls = card.red ? 'text-rose-500' : 'text-zinc-900'

  return (
    <div className="flex flex-col items-center gap-8 py-4">

      {/* Drill type toggle */}
      <div className="flex items-center gap-3 flex-wrap justify-center">
        <div className="flex gap-1 p-1 rounded-lg bg-zinc-800">
          {DRILL_TYPES.map(t => (
            <button
              key={t}
              onClick={() => switchDrillType(t)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                drillType === t
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >{DRILL_LABELS[t]}</button>
          ))}
        </div>
        {onEditWords && (
          <button
            onClick={onEditWords}
            className="px-3 py-1.5 rounded-lg bg-zinc-800 border border-zinc-700 hover:border-violet-500 text-sm font-medium text-zinc-300 hover:text-zinc-100 transition-colors"
            title="Edit the deck's word list"
          >📇 Edit words</button>
        )}
      </div>

      <CardSuitSelector activeSuits={activeSuits} onToggleSuit={toggleSuit} />

      {drillType === 'deck-memo' ? (
        (() => {
          const memoMax = memoNumbers.length
          const memoMin = Math.min(2, memoMax)
          const memoCount = clampDeckCount(deckCount, memoMax)
          return (
        <>
          {singleSuit && (
            <div className="-mt-4">
              <RankRangeSelector
                low={rankRange[0]}
                high={rankRange[1]}
                red={[...activeSuits][0] === '♥' || [...activeSuits][0] === '♦'}
                onChange={(lo, hi) => {
                  setRankRange([lo, hi])
                  safeSet(rankRangeKey, JSON.stringify([lo, hi]))
                }}
              />
            </div>
          )}
          <div className="flex items-center gap-3 -mt-2">
            <span className="text-xs text-zinc-500">Cards:</span>
            <input
              type="range"
              min={memoMin}
              max={memoMax}
              value={memoCount}
              onChange={e => {
                const n = Number(e.target.value)
                setDeckCount(n)
                safeSet(deckCountKey, String(n))
              }}
              className="w-36 accent-violet-500"
            />
            <span className="text-xs text-zinc-400 tabular-nums w-6 text-right">{memoCount}</span>
          </div>
          <DeckMemoDrill
            key={[...activeSuits].sort().join('') + '-' + rankRange.join('-') + '-' + memoCount}
            activeNumbers={memoNumbers}
            words={words}
            cardCount={memoCount}
            historyKey={`${storagePrefix}-deck-memo-history`}
            activeSuits={[...activeSuits]}
            rankRange={singleSuit ? rankRange : undefined}
          />
        </>
          )
        })()
      ) : (
        <>
          <ScoreBar
            correct={sessionCorrect}
            wrong={sessionWrong}
            streak={streak}
            bestStreak={bestStreak}
          />

          {total > 0 && (
            <div className="w-full max-w-md -mt-4">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-zinc-500">Cards mastered this session</span>
                <span className={setComplete ? 'text-green-400 font-semibold' : 'text-zinc-400 tabular-nums'}>
                  {Math.round(pct * 100)}% · {mastered}/{total}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full transition-all ${setComplete ? 'bg-green-500' : 'bg-rose-600'}`}
                  style={{ width: `${pct * 100}%` }}
                />
              </div>
            </div>
          )}

          {setComplete && (
            <div className="w-full max-w-md -mt-4 rounded-xl border border-green-600/40 bg-green-500/10 p-4 text-center space-y-3">
              <p className="text-green-300 font-semibold">🎉 You’ve mastered all {total} — keep going or reset.</p>
              <button
                onClick={() => resetSession(activeNumbers)}
                className="flex items-center min-h-[40px] px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-medium transition-colors mx-auto"
              >Keep practising</button>
            </div>
          )}

          {/* Card face */}
          <div className="flex flex-col items-center gap-3">
            <p className="text-xs text-zinc-600 uppercase tracking-widest">
              What is the word for
            </p>
            <div className={`relative flex flex-col items-center justify-center w-36 h-52 rounded-2xl bg-zinc-100 shadow-2xl border-2 border-zinc-300 select-none ${paused ? 'opacity-0' : ''}`}>
              <div className={`absolute top-2.5 left-3 flex flex-col items-center leading-none ${colorCls}`}>
                <span className="text-base font-black">{card.rank}</span>
                <span className="text-sm">{card.suit}</span>
              </div>
              <span className={`text-6xl ${colorCls}`}>{card.suit}</span>
              <span className={`text-3xl font-black mt-0.5 ${colorCls}`}>{card.rank}</span>
              <div className={`absolute bottom-2.5 right-3 flex flex-col items-center leading-none rotate-180 ${colorCls}`}>
                <span className="text-base font-black">{card.rank}</span>
                <span className="text-sm">{card.suit}</span>
              </div>
            </div>
            <p className="text-xs text-zinc-600 font-mono tabular-nums">= {card.number}</p>
          </div>

          {paused ? (
            <div className="text-center space-y-3 py-4">
              <p className="text-zinc-400 text-sm">Paused — timer stopped</p>
              <button
                onClick={togglePause}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium transition-colors"
              >▶ Resume</button>
            </div>
          ) : (
            <div className="w-full max-w-md space-y-2">
              {answerMode === 'multiple-choice' ? (
                <MultipleChoice
                  options={question.options}
                  correctAnswer={question.correctAnswer}
                  onAnswer={handleAnswer}
                  answered={answered}
                />
              ) : (
                <TypingInput
                  onAnswer={handleAnswer}
                  answeredCorrect={feedback?.correct ?? null}
                  correctAnswer={question.correctAnswer}
                  placeholder="Type the word..."
                />
              )}
              {feedback && (
                feedback.discarded ? (
                  <p className="text-center text-sm text-zinc-500">
                    ⏱ Not counted — timer ran too long (use ⏸ Pause)
                  </p>
                ) : (
                  <p className={`text-center text-sm font-mono tabular-nums ${
                    recallColor(adjustLatency(feedback.ms, answerMode, answerMode === 'typing' ? question.correctAnswer.length : 0))
                  }`}>
                    {(feedback.ms / 1000).toFixed(1)}s
                  </p>
                )
              )}
            </div>
          )}

          <button
            onClick={togglePause}
            disabled={answered !== null}
            className={`flex items-center min-h-[40px] px-4 rounded-lg text-sm font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              paused ? 'bg-rose-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-700'
            }`}
            title="Pause / resume (p)"
          >{paused ? '▶ Resume' : '⏸ Pause'}</button>
        </>
      )}
    </div>
  )
}
