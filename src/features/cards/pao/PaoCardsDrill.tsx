import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSettings } from '@/app/settings/SettingsContext'
import { usePaoCards } from '@/features/cards/pao/PaoCardsContext'
import { MultipleChoice } from '@/core/ui/MultipleChoice'
import { ScoreBar } from '@/core/ui/ScoreBar'
import { PaoWordsOverlay } from '@/features/cards/pao/PaoWordsOverlay'
import { PaoDeckMemoDrill } from '@/features/cards/pao/PaoDeckMemoDrill'
import { adjustLatency } from '@/core/scoring/typingSpeed'
import { masteryFastMs } from '@/core/scoring/scoring'
import { makeRoundConfig, type RoundConfig, type RoundSettings } from '@/core/scoring/roundScheduler'
import { useRoundSession } from '@/core/scoring/useRoundSession'
import { useDelayedAdvance } from '@/core/scoring/useDelayedAdvance'
import { shuffle, pickDistractors } from '@/core/scoring/quiz'
import { readString, safeSet } from '@/core/storage'
import { matchesAnswerLoose } from '@/core/answerMatch'
import { CARDS } from '@/features/cards/shared/cards'
import type { Card, Suit } from '@/features/cards/shared/cards'
import { PAO_FIELDS, type PaoField } from '@/features/cards/pao/paoCards'
import { PAO_ROLE, RoleTag, RoleValue } from '@/features/cards/pao/paoRoles'
import type { AnswerMode } from '@/core/types'
import { loadSuits, loadRankRange, numbersForSuits, limitByRank, loadDeckCount, clampDeckCount, toggleActiveSuit } from '@/features/cards/shared/cardSelection'
import { parseCardCode } from '@/features/cards/shared/deck'
import { CardSuitSelector } from '@/features/cards/shared/CardSuitSelector'
import { RankRangeSelector } from '@/features/cards/shared/RankRangeSelector'

const CARD_BY_NUMBER = new Map(CARDS.map(c => [c.number, c]))

type PaoDrillType = 'encode' | 'decode' | 'deck-memo'

// One Decode sub-question: a hint field, the (distinct) card it's drawn from, and
// that card's MC options. With N fields selected there are N items, each a
// different card, so the user identifies several cards from mixed cues at once.
interface DecodeItem { field: PaoField; card: Card; options: string[] }
type DecodeAnswers = Partial<Record<PaoField, { chosen: string; correct: boolean }>>
type Question = { type: 'encode'; card: Card } | { type: 'decode'; items: DecodeItem[] }

function effectivePool(type: PaoDrillType, numbers: string[], singleSuit: boolean, range: [number, number]) {
  return type === 'encode' && singleSuit ? limitByRank(numbers, range) : numbers
}

function makePaoRoundConfig(type: PaoDrillType, size: number, settings: RoundSettings): RoundConfig {
  // Encode recalls three fields together. Decode records each field individually.
  const fields = type === 'encode' ? PAO_FIELDS.length : 1
  return makeRoundConfig(size, settings, { fastMs: masteryFastMs(settings.masteryLatencyFactor) * fields })
}

const DRILL_LABELS: Record<PaoDrillType, string> = {
  encode: 'Encode',
  decode: 'Decode',
  'deck-memo': 'Deck Memo',
}

const cardLabel = (card: Card) => `${card.rank}${card.suit}`

const isPaoField = (v: string): v is PaoField => (PAO_FIELDS as readonly string[]).includes(v)

// Which field values Decode shows as hints. Stored as a JSON array; falls back to
// migrating the legacy single-field key, then defaults to Person.
function loadDecodeFields(key: string, legacyKey: string): Set<PaoField> {
  const raw = readString(key)
  if (raw) {
    try {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) {
        const valid = arr.filter((v): v is PaoField => typeof v === 'string' && isPaoField(v))
        if (valid.length > 0) return new Set(valid)
      }
    } catch { /* fall through to the legacy single-field key */ }
  }
  const legacy = readString(legacyKey)
  if (legacy && isPaoField(legacy)) return new Set([legacy])
  return new Set<PaoField>(['person'])
}

const emptyInput = { person: '', action: '', object: '' }

interface Props {
  answerMode: AnswerMode
}

export function PaoCardsDrill({ answerMode }: Props) {
  const { settings } = useSettings()
  const { byNumber } = usePaoCards()

  const drilltypeKey = 'major-pao-drilltype'
  const suitsKey = 'major-pao-suits'
  const deckCountKey = 'major-pao-deck-count'
  const decodeFieldsKey = 'major-pao-decode-fields'
  const legacyDecodeFieldKey = 'major-pao-decode-field'
  const rankRangeKey = 'major-pao-rank-range'

  const [showWords, setShowWords] = useState(false)

  const [drillType, setDrillType] = useState<PaoDrillType>(() => {
    const v = readString(drilltypeKey)
    return v === 'decode' || v === 'deck-memo' ? v : 'encode'
  })
  // Decode: which field value(s) are shown as hints (multi-select, min one).
  const [decodeFields, setDecodeFields] = useState<Set<PaoField>>(
    () => loadDecodeFields(decodeFieldsKey, legacyDecodeFieldKey))

  const [activeSuits, setActiveSuits] = useState<Set<Suit>>(() => loadSuits(suitsKey))
  const activeNumbers = useMemo(() => numbersForSuits(activeSuits), [activeSuits])

  const [rankRange, setRankRange] = useState<[number, number]>(() => loadRankRange(rankRangeKey))
  const singleSuit = activeSuits.size === 1
  const drillNumbers = useMemo(
    () => effectivePool(drillType, activeNumbers, singleSuit, rankRange),
    [drillType, activeNumbers, singleSuit, rankRange],
  )
  const [deckCount, setDeckCount] = useState(() => loadDeckCount(deckCountKey, activeNumbers.length))
  const orderedDecodeFields = useMemo(() => PAO_FIELDS.filter(f => decodeFields.has(f)), [decodeFields])
  const cfg = useMemo(
    () => makePaoRoundConfig(drillType, drillNumbers.length, settings),
    [drillType, drillNumbers.length, settings],
  )
  const {
    correct: sessionCorrect, wrong: sessionWrong, streak, bestStreak, progress,
    select, record, reset,
  } = useRoundSession(drillNumbers, cfg)
  const { schedule, cancel } = useDelayedAdvance()

  // Decode cues use distinct cards, avoiding the previous question's cards
  // when possible. Relax the previous-question exclusion first.
  const makeQuestion = useCallback((
    type: PaoDrillType,
    nums: string[],
    fields: PaoField[],
    previousItems: DecodeItem[] = [],
    freshConfig?: RoundConfig,
  ): Question | null => {
    if (type === 'deck-memo') return null
    if (type === 'encode') return { type, card: CARD_BY_NUMBER.get(select(nums, freshConfig))! }

    const previous = new Set(previousItems.map(item => item.card.number))
    const used = new Set<string>()
    const items = fields.map(field => {
      let available = nums.filter(n => !used.has(n) && !previous.has(n))
      if (available.length === 0) available = nums.filter(n => !used.has(n))
      if (available.length === 0) available = nums
      const number = select(available, freshConfig)
      used.add(number)
      const card = CARD_BY_NUMBER.get(number)!
      const distractors = pickDistractors(number, nums).map(n => cardLabel(CARD_BY_NUMBER.get(n)!))
      return { field, card, options: shuffle([cardLabel(card), ...distractors]) }
    })
    return { type, items }
  }, [select])

  const [question, setQuestion] = useState(() => makeQuestion(drillType, drillNumbers, orderedDecodeFields, [], cfg))
  const card = question?.type === 'encode' ? question.card : null
  const decodeItems = question?.type === 'decode' ? question.items : null
  const [encodeInput, setEncodeInput] = useState(emptyInput)
  const [encodeResult, setEncodeResult] = useState<Record<PaoField, boolean> | null>(null)
  const [decodeAnswers, setDecodeAnswers] = useState<DecodeAnswers>({})
  const [decodeInput, setDecodeInput] = useState<Partial<Record<PaoField, string>>>({})
  const encodeSubmitted = useRef(false)
  const currentDecodeAnswers = useRef(decodeAnswers)
  const answerStartedAt = useRef(Date.now())
  const encodeRef = useRef<HTMLInputElement>(null)
  const encodeFocus = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const decodeRefs = useRef<Partial<Record<PaoField, HTMLInputElement | null>>>({})

  const showQuestion = useCallback((next: Question | null) => {
    setQuestion(next)
    encodeSubmitted.current = false
    setEncodeInput(emptyInput)
    setEncodeResult(null)
    currentDecodeAnswers.current = {}
    setDecodeAnswers(currentDecodeAnswers.current)
    setDecodeInput({})
    answerStartedAt.current = Date.now()
  }, [])

  useLayoutEffect(() => () => clearTimeout(encodeFocus.current), [])

  const registerResult = (number: string, correct: boolean, rawMs: number, chars: number) => {
    record(number, { correct, recallMs: adjustLatency(rawMs, 'typing', chars), hinted: false })
  }

  const submitEncode = () => {
    if (!card || encodeSubmitted.current) return
    encodeSubmitted.current = true
    const answers = byNumber[card.number]
    const perField = {
      person: matchesAnswerLoose(encodeInput.person, answers.person),
      action: matchesAnswerLoose(encodeInput.action, answers.action),
      object: matchesAnswerLoose(encodeInput.object, answers.object),
    }
    const correct = perField.person && perField.action && perField.object
    setEncodeResult(perField)
    const chars = answers.person.length + answers.action.length + answers.object.length
    registerResult(card.number, correct, Date.now() - answerStartedAt.current, chars)
    schedule(() => {
      showQuestion(makeQuestion('encode', drillNumbers, orderedDecodeFields))
      clearTimeout(encodeFocus.current)
      encodeFocus.current = setTimeout(() => encodeRef.current?.focus(), 40)
    }, correct ? 1500 : 2400)
  }

  const answerDecodeItem = (item: DecodeItem, value: string) => {
    const previous = currentDecodeAnswers.current
    if (previous[item.field]) return
    const correct = answerMode === 'multiple-choice'
      ? value === cardLabel(item.card)
      : parseCardCode(value)?.number === item.card.number
    const next = { ...previous, [item.field]: { chosen: value, correct } }
    currentDecodeAnswers.current = next
    setDecodeAnswers(next)
    const now = Date.now()
    const chars = answerMode === 'typing' ? cardLabel(item.card).length : 0
    registerResult(item.card.number, correct, now - answerStartedAt.current, chars)
    answerStartedAt.current = now
  }

  useEffect(() => {
    if (!decodeItems?.length || decodeItems.some(item => !decodeAnswers[item.field])) return
    const allCorrect = decodeItems.every(item => decodeAnswers[item.field]?.correct)
    schedule(
      () => showQuestion(makeQuestion('decode', drillNumbers, orderedDecodeFields, decodeItems)),
      allCorrect ? 1400 : 2000,
    )
    return cancel
  }, [decodeAnswers, decodeItems, drillNumbers, orderedDecodeFields, schedule, cancel, showQuestion, makeQuestion])

  useLayoutEffect(() => {
    if (!decodeItems || answerMode !== 'typing') return
    const next = decodeItems.find(item => !decodeAnswers[item.field])
    if (!next) return
    const delay = Object.keys(decodeAnswers).length === 0 ? 40 : 30
    const timer = setTimeout(() => decodeRefs.current[next.field]?.focus(), delay)
    return () => clearTimeout(timer)
  }, [answerMode, decodeAnswers, decodeItems])

  const resetSession = (type: PaoDrillType, nums: string[]) => {
    cancel()
    clearTimeout(encodeFocus.current)
    reset()
    const freshConfig = makePaoRoundConfig(type, nums.length, settings)
    showQuestion(makeQuestion(type, nums, orderedDecodeFields, [], freshConfig))
  }

  const switchDrillType = (type: PaoDrillType) => {
    if (type === drillType) return
    safeSet(drilltypeKey, type)
    setDrillType(type)
    resetSession(type, effectivePool(type, activeNumbers, singleSuit, rankRange))
  }

  // Changing Decode cues replaces the question while keeping the round score.
  const toggleDecodeField = (field: PaoField) => {
    if (decodeFields.has(field) && decodeFields.size === 1) return
    const next = new Set(decodeFields)
    if (next.has(field)) next.delete(field)
    else next.add(field)
    cancel()
    safeSet(decodeFieldsKey, JSON.stringify([...next]))
    setDecodeFields(next)
    const fields = PAO_FIELDS.filter(f => next.has(f))
    showQuestion(makeQuestion('decode', drillNumbers, fields, decodeItems ?? []))
  }

  const toggleSuit = (suit: Suit) => {
    const nextSuits = toggleActiveSuit(activeSuits, suit)
    if (nextSuits === activeSuits) return
    setActiveSuits(nextSuits)
    safeSet(suitsKey, JSON.stringify([...nextSuits]))
    const nums = numbersForSuits(nextSuits)
    setDeckCount(count => Math.min(count, nums.length))
    resetSession(drillType, effectivePool(drillType, nums, nextSuits.size === 1, rankRange))
  }

  const { pct, mastered, total, all: setComplete } = progress
  const colorCls = card?.red ? 'text-rose-500' : 'text-zinc-900'
  const answers = card && byNumber[card.number]

  return (
    <div className="flex flex-col items-center gap-8 py-4">

      {/* Drill type toggle + edit words */}
      <div className="flex items-center gap-3 flex-wrap justify-center">
        <div className="flex gap-1 p-1 rounded-lg bg-zinc-800">
          {(['encode', 'decode', 'deck-memo'] as PaoDrillType[]).map(t => (
            <button
              key={t}
              onClick={() => switchDrillType(t)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                drillType === t ? 'bg-fuchsia-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >{DRILL_LABELS[t]}</button>
          ))}
        </div>
        <button
          onClick={() => setShowWords(true)}
          className="px-3 py-1.5 rounded-lg bg-zinc-800 border border-zinc-700 hover:border-violet-500 text-sm font-medium text-zinc-300 hover:text-zinc-100 transition-colors"
          title="Edit the PAO word list"
        >📇 Edit words</button>
      </div>

      <CardSuitSelector activeSuits={activeSuits} onToggleSuit={toggleSuit} />

      {/* Rank range — narrows the Encode pool to a window of one suit */}
      {drillType === 'encode' && singleSuit && (
        <div className="-mt-4">
          <RankRangeSelector
            low={rankRange[0]}
            high={rankRange[1]}
            red={[...activeSuits][0] === '♥' || [...activeSuits][0] === '♦'}
            onChange={(lo, hi) => {
              setRankRange([lo, hi])
              safeSet(rankRangeKey, JSON.stringify([lo, hi]))
              resetSession('encode', limitByRank(activeNumbers, [lo, hi]))
            }}
          />
        </div>
      )}

      {drillType === 'deck-memo' ? (
        (() => {
          const memoMax = activeNumbers.length
          const memoMin = Math.min(2, memoMax)
          const memoCount = clampDeckCount(deckCount, memoMax)
          return (
        <>
          <div className="flex items-center gap-3 -mt-2">
            <span className="text-xs text-zinc-500">Cards:</span>
            <input
              type="range"
              min={memoMin}
              max={memoMax}
              value={memoCount}
              onChange={e => { const n = Number(e.target.value); setDeckCount(n); safeSet(deckCountKey, String(n)) }}
              className="w-36 accent-violet-500"
            />
            <span className="text-xs text-zinc-400 tabular-nums w-6 text-right">{memoCount}</span>
          </div>
          <PaoDeckMemoDrill
            key={[...activeSuits].sort().join('') + '-' + memoCount}
            activeNumbers={activeNumbers}
            byNumber={byNumber}
            cardCount={memoCount}
            historyKey="major-pao-deck-memo-history"
            activeSuits={[...activeSuits]}
          />
        </>
          )
        })()
      ) : (
        <>
          <ScoreBar correct={sessionCorrect} wrong={sessionWrong} streak={streak} bestStreak={bestStreak} />

          {total > 0 && (
            <div className="w-full max-w-md -mt-4">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-zinc-500">Cards mastered this session</span>
                <span className={setComplete ? 'text-green-400 font-semibold' : 'text-zinc-400 tabular-nums'}>
                  {Math.round(pct * 100)}% · {mastered}/{total}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                <div className={`h-full transition-all ${setComplete ? 'bg-green-500' : 'bg-fuchsia-600'}`} style={{ width: `${pct * 100}%` }} />
              </div>
            </div>
          )}

          {setComplete && (
            <div className="w-full max-w-md -mt-4 rounded-xl border border-green-600/40 bg-green-500/10 p-4 text-center space-y-3">
              <p className="text-green-300 font-semibold">🎉 You’ve mastered all {total} — keep going or reset.</p>
              <button
                onClick={() => resetSession(drillType, drillNumbers)}
                className="flex items-center min-h-[40px] px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-medium transition-colors mx-auto"
              >Keep practising</button>
            </div>
          )}

          {drillType === 'decode' && (
            <div className="flex flex-col items-center gap-1 -mt-4">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-800">
                {PAO_FIELDS.map(f => (
                  <button
                    key={f}
                    onClick={() => toggleDecodeField(f)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                      decodeFields.has(f) ? `${PAO_ROLE[f].pill} text-white` : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >{PAO_ROLE[f].emoji} {PAO_ROLE[f].label}</button>
                ))}
              </div>
              <span className="text-[10px] text-zinc-600">Pick which hint(s) to show</span>
            </div>
          )}

          {card && answers ? (
            /* ── Encode: card → type all three ── */
            <div className="flex flex-col items-center gap-5 w-full max-w-md">
              <p className="text-xs uppercase tracking-widest text-zinc-600">
                Recall the{' '}
                <span className={PAO_ROLE.person.text}>Person</span> ·{' '}
                <span className={PAO_ROLE.action.text}>Action</span> ·{' '}
                <span className={PAO_ROLE.object.text}>Object</span>
              </p>
              <div className={`relative flex flex-col items-center justify-center w-36 h-52 rounded-2xl bg-zinc-100 shadow-2xl border-2 border-zinc-300 select-none`}>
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

              <div className="w-full space-y-2.5">
                {PAO_FIELDS.map((f, i) => {
                  const res = encodeResult?.[f]
                  const role = PAO_ROLE[f]
                  const border = encodeResult === null
                    ? 'border-zinc-700 focus-within:border-violet-500'
                    : res ? 'border-green-500 bg-green-500/10' : 'border-red-500 bg-red-500/10'
                  return (
                    <div key={f} className={`flex items-stretch rounded-xl border transition-colors overflow-hidden ${border}`}>
                      <span className={`flex items-center justify-center w-11 text-lg ${role.bg}`} title={role.label} aria-hidden>{role.emoji}</span>
                      <input
                        ref={i === 0 ? encodeRef : undefined}
                        type="text"
                        autoComplete="off"
                        value={encodeInput[f]}
                        disabled={encodeResult !== null}
                        onChange={e => setEncodeInput(prev => ({ ...prev, [f]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submitEncode() } }}
                        placeholder={role.label}
                        aria-label={role.label}
                        spellCheck={false}
                        className="flex-1 px-3 py-3 bg-zinc-800 outline-none text-lg font-medium text-zinc-100 placeholder-zinc-600 disabled:opacity-80"
                      />
                      {encodeResult !== null && (
                        <span className={`flex items-center px-3 text-lg ${res ? 'text-green-400' : 'text-red-400'}`}>{res ? '✓' : '✗'}</span>
                      )}
                    </div>
                  )
                })}
              </div>

              {encodeResult === null ? (
                <button
                  onClick={submitEncode}
                  className="px-6 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium transition-colors"
                >Check ↵</button>
              ) : (
                <div className="w-full px-4 py-3 rounded-lg bg-zinc-800/60 border border-zinc-700 text-base space-y-1.5">
                  {PAO_FIELDS.map(f => (
                    <div key={f} className="flex items-center justify-between gap-2">
                      <RoleValue field={f} value={answers[f]} />
                      <span className={encodeResult[f] ? 'text-green-400' : 'text-red-400'}>{encodeResult[f] ? '✓' : '✗'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* ── Decode: each hint field → identify its (distinct) card ── */
            decodeItems && (() => {
              const multi = decodeItems.length > 1
              return (
            <div className="flex flex-col items-center gap-5 w-full max-w-md">
              <p className="text-xs text-zinc-600 uppercase tracking-widest">
                {multi
                  ? 'Name the card behind each cue'
                  : `Which card has this ${PAO_ROLE[decodeItems[0].field].label.toLowerCase()}?`}
              </p>

              {/* PAO prompt — the same horizontal story line as Deck Memo */}
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                {decodeItems.map(item => (
                  <RoleValue key={item.field} field={item.field} value={byNumber[item.card.number][item.field]} className="text-lg" />
                ))}
              </div>

              {answerMode === 'typing' ? (
                /* ── Card inputs — Encode's exact row style ([emoji] [type the card]) ── */
                <div className="w-full space-y-2.5">
                  {decodeItems.map(item => {
                    const role = PAO_ROLE[item.field]
                    const ans = decodeAnswers[item.field]
                    const border = !ans
                      ? 'border-zinc-700 focus-within:border-violet-500'
                      : ans.correct ? 'border-green-500 bg-green-500/10' : 'border-red-500 bg-red-500/10'
                    return (
                      <div key={item.field} className={`flex items-stretch rounded-xl border transition-colors overflow-hidden ${border}`}>
                        <span className={`flex items-center justify-center w-11 text-lg ${role.bg}`} title={role.label} aria-hidden>{role.emoji}</span>
                        <input
                          ref={el => { decodeRefs.current[item.field] = el }}
                          type="text"
                          autoComplete="off"
                          value={decodeInput[item.field] ?? ''}
                          disabled={!!ans}
                          onChange={e => setDecodeInput(prev => ({ ...prev, [item.field]: e.target.value.toUpperCase() }))}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              const v = (decodeInput[item.field] ?? '').trim()
                              if (v && !ans) answerDecodeItem(item, v)
                            }
                          }}
                          placeholder="Type the card (e.g. 5♣, KS)"
                          aria-label={`Card for ${role.label}`}
                          spellCheck={false}
                          className="flex-1 min-w-0 px-3 py-3 bg-zinc-800 outline-none text-lg font-medium text-zinc-100 placeholder-zinc-600 disabled:opacity-80"
                        />
                        {ans && (
                          <span className={`flex items-center px-3 text-lg whitespace-nowrap ${ans.correct ? 'text-green-400' : 'text-red-400'}`}>
                            {ans.correct ? '✓' : `✗ ${cardLabel(item.card)}`}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                /* ── Multiple choice: card options per cue (role-tagged when multi) ── */
                <div className="w-full space-y-6">
                  {decodeItems.map(item => {
                    const ans = decodeAnswers[item.field]
                    return (
                      <div key={item.field} className="w-full space-y-2">
                        {multi && <RoleTag field={item.field} />}
                        <MultipleChoice
                          options={item.options}
                          correctAnswer={cardLabel(item.card)}
                          onAnswer={v => answerDecodeItem(item, v)}
                          answered={ans?.chosen ?? null}
                          keyboard={!multi}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
              )
            })()
          )}
        </>
      )}

      {showWords && <PaoWordsOverlay onClose={() => setShowWords(false)} />}
    </div>
  )
}
