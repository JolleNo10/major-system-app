import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { MultipleChoice } from '@/core/ui/MultipleChoice'
import { TypingInput } from '@/core/ui/TypingInput'
import { PiBatchInput } from '@/features/pi/shared/PiBatchInput'
import { shuffle, pickDistractors } from '@/core/scoring/quiz'
import { summarizeBatchTimings, type BatchTiming } from '@/core/ui/numericInput'
import { addAttemptRaw } from '@/core/scoring/attemptStore'
import { useDelayedAdvance } from '@/core/scoring/useDelayedAdvance'
import { addPiSession, isFromStartRecord, loadPiSessions } from '@/features/pi/shared/piStats'
import { PiMistakeStoryReview } from '@/features/pi/shared/story/PiMistakeStoryReview'
import { RecordFireworks } from '@/features/pi/shared/RecordFireworks'
import { pairDigitRange, segmentIndexForPosition } from '@/features/pi/shared/piSegments'
import type { AnswerMode } from '@/core/types'

export type AnswerSize = 1 | 10

function numberMcOptions(number: string, pool: string[]): string[] {
  const others = pickDistractors(number, pool)
  return shuffle([number, ...others])
}

interface NqResult { typed: string; ok: boolean; ms?: number }

// Every on-screen reference to "where am I in π". Defaults describe a contiguous
// run starting at `anchor`; callers driving a non-contiguous sequence (e.g. the
// Anchors tab, which chains one pair per segment) override all three.
export interface PiQuizLabels {
  prompt: (idx: number) => string   // big centre label above the answer input
  hint: (idx: number) => string     // small line under the "What are the digits?" heading
  row: (idx: number) => string      // prefix for in-run history + result review rows
}

export interface PiQuizCompletion {
  anchor: number
  correctness: boolean[]
}

interface Props {
  answerMode: AnswerMode
  answerSize: AnswerSize
  sequence: string[]
  anchor: number                 // 1-indexed π position of sequence[0]
  words: Record<string, string>
  onExit: () => void             // leave the quiz (back to setup / weak list)
  exitLabel?: string             // label for the secondary result button
  recordSession?: boolean        // append a PiSession to run-history on finish
  recordAttempts?: boolean       // write a `pi:<pos>` attempt per answered pair
  labels?: PiQuizLabels          // override the π-position labelling
  distractorPool?: string[]      // pairs to draw MC distractors from (default: the sequence)
  resultMode?: 'recite' | 'anchor' // 'anchor' reframes the result screen around segment transitions
  onPairAnswered?: (pos: number, ok: boolean, ms: number) => void
  onComplete?: (completion: PiQuizCompletion) => void
  reviewStoriesOnMistake?: boolean
}

// The shared Pi recite engine: given a fixed sequence + anchor, run the
// number-quiz (single-pair or 10-pair batch, MC or typing) → result screen.
// Every answered pair records a `pi:<pos>` attempt and is forwarded to
// `onPairAnswered`; a PiSession is recorded on finish only when requested.
export function PiNumberQuiz({
  answerMode, answerSize, sequence, anchor, words,
  onExit, exitLabel = 'Settings', recordSession = false, recordAttempts = true,
  labels: labelsProp, distractorPool, onPairAnswered, onComplete,
  reviewStoriesOnMistake = false, resultMode = 'recite',
}: Props) {
  const isAnchorMode = resultMode === 'anchor'
  const mcPool = distractorPool ?? sequence
  const isBatch = answerMode === 'typing' && answerSize === 10
  const [phase, setPhase] = useState<'quiz' | 'result'>('quiz')
  const [nqIdx, setNqIdx] = useState(0)
  const [nqAnswered, setNqAnswered] = useState<string | null>(null)
  const [nqAnsweredCorrect, setNqAnsweredCorrect] = useState<boolean | null>(null)
  const [nqOptions, setNqOptions] = useState<string[]>(() => numberMcOptions(sequence[0], mcPool))
  const [nqResults, setNqResults] = useState<NqResult[]>([])
  const [nqBatchCorrect, setNqBatchCorrect] = useState<boolean[] | null>(null)
  const [nqBatchTimings, setNqBatchTimings] = useState<BatchTiming[]>([])
  const [missedSegments, setMissedSegments] = useState<number[]>([])
  // Set to the digit count when this run beats the standing from-π#1 record
  // (full recite = anchor 1). Drives the result-screen celebration.
  const [newRecordDigits, setNewRecordDigits] = useState<number | null>(null)
  const nqStartedAtRef = useRef<number>(performance.now())
  const previousAnswerModeRef = useRef(answerMode)
  const historyEndRef = useRef<HTMLDivElement>(null)
  const completionReportedRef = useRef(false)
  const submitted = useRef(false)
  const { schedule, cancel } = useDelayedAdvance()

  const labels = useMemo<PiQuizLabels>(() => labelsProp ?? {
    prompt: idx => `Pair ${anchor + idx}`,
    hint: idx => isBatch
      ? `pairs ${anchor + idx}–${anchor + Math.min(idx + answerSize, sequence.length) - 1} of π`
      : `decimal digits ${pairDigitRange(anchor + idx)[0]}–${pairDigitRange(anchor + idx)[1]} of π`,
    row: idx => `#${anchor + idx}`,
  }, [labelsProp, anchor, isBatch, answerSize, sequence.length])

  useEffect(() => {
    historyEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [nqResults.length])

  // Toggling MC/typing mid-question rebuilds the options for the current pair.
  useEffect(() => {
    const modeChanged = previousAnswerModeRef.current !== answerMode
    previousAnswerModeRef.current = answerMode
    if (!modeChanged || phase !== 'quiz' || nqAnswered !== null) return
    setNqAnsweredCorrect(null)
    setNqBatchCorrect(null)
    setNqOptions(numberMcOptions(sequence[nqIdx], mcPool))
    nqStartedAtRef.current = performance.now()
  }, [answerMode, phase, nqAnswered, nqIdx, sequence, mcPool])

  const advanceNumberQuiz = useCallback((typedValues: string[], correctness: boolean[], ms: number) => {
    const isSinglePair = typedValues.length === 1
    const at = Date.now()
    const perPairMs = isSinglePair ? ms : ms / typedValues.length
    typedValues.forEach((_, index) => {
      const pos = anchor + nqIdx + index
      if (recordAttempts) {
        void addAttemptRaw(`pi:${pos}`, { at, ok: correctness[index], ms: perPairMs })
      }
      onPairAnswered?.(pos, correctness[index], perPairMs)
    })
    setNqResults(prev => [
      ...prev,
      ...typedValues.map((typed, index) => ({
        typed,
        ok: correctness[index],
        ms: isSinglePair ? ms : undefined,
      })),
    ])
    setNqBatchTimings(prev => [...prev, { pairCount: typedValues.length, ms }])
    if (reviewStoriesOnMistake) {
      const newlyMissed = correctness.flatMap((ok, index) =>
        ok ? [] : [segmentIndexForPosition(anchor + nqIdx + index)],
      )
      if (newlyMissed.length > 0) {
        setMissedSegments(previous => [...new Set([...previous, ...newlyMissed])].sort((a, b) => a - b))
      }
    }
    const nextIdx = nqIdx + typedValues.length
    const delay = correctness.every(Boolean) ? 100 : 1200
    schedule(() => {
      if (nextIdx >= sequence.length) {
        setPhase('result')
        return
      }
      submitted.current = false
      setNqAnswered(null)
      setNqAnsweredCorrect(null)
      setNqBatchCorrect(null)
      setNqOptions(numberMcOptions(sequence[nextIdx], mcPool))
      nqStartedAtRef.current = performance.now()
      setNqIdx(nextIdx)
    }, delay)
  }, [nqIdx, sequence, mcPool, anchor, recordAttempts, onPairAnswered, reviewStoriesOnMistake, schedule])

  const handleNumberAnswer = useCallback((value: string) => {
    if (submitted.current) return
    submitted.current = true
    const ok = value.trim() === sequence[nqIdx]
    const ms = Math.max(0, performance.now() - nqStartedAtRef.current)
    setNqAnswered(value)
    setNqAnsweredCorrect(ok)
    advanceNumberQuiz([value], [ok], ms)
  }, [sequence, nqIdx, advanceNumberQuiz])

  const handleNumberBatchAnswer = useCallback((values: string[]) => {
    if (submitted.current) return
    submitted.current = true
    const expected = sequence.slice(nqIdx, nqIdx + values.length)
    const correctness = values.map((value, index) => value === expected[index])
    const ms = Math.max(0, performance.now() - nqStartedAtRef.current)
    setNqAnswered(values.join(' '))
    setNqAnsweredCorrect(correctness.every(Boolean))
    setNqBatchCorrect(correctness)
    advanceNumberQuiz(values, correctness, ms)
  }, [sequence, nqIdx, advanceNumberQuiz])

  const restart = useCallback(() => {
    cancel()
    submitted.current = false
    completionReportedRef.current = false
    setNqIdx(0)
    setNqAnswered(null)
    setNqAnsweredCorrect(null)
    setNqBatchCorrect(null)
    setNqOptions(numberMcOptions(sequence[0], mcPool))
    setNqResults([])
    setNqBatchTimings([])
    setMissedSegments([])
    setNewRecordDigits(null)
    nqStartedAtRef.current = performance.now()
    setPhase('quiz')
  }, [sequence, mcPool, cancel])

  const nqCorrectCount = nqResults.filter(r => r.ok).length
  const nqTimingStats = summarizeBatchTimings(nqBatchTimings)
  const nqTotalMs = nqTimingStats.totalMs
  const nqAnsweredCount = nqResults.length
  const nqPairsPerSec = nqTimingStats.pairsPerSec
  const nqAvgMs = nqTimingStats.averagePairMs
  const nqSlowestMs = nqTimingStats.slowestBatchMs
  // Only a flawless run reads 100%; otherwise cap at 99 so a single miss (e.g.
  // 219/220 = 99.5%) can't round up to a misleading "100%" / green "perfect" run.
  const nqAccuracy = nqAnsweredCount === 0 ? 0
    : nqCorrectCount === nqAnsweredCount ? 100
    : Math.min(99, Math.round((nqCorrectCount / nqAnsweredCount) * 100))
  const nqMistakes = nqAnsweredCount - nqCorrectCount
  const nqReach = (() => {
    let n = 0
    for (const r of nqResults) { if (r.ok) n++; else break }
    return n
  })()

  // Anchor mode tests the *transitions* between segments: the time to recall the
  // opening pair of the next segment. The first answer starts the chain rather
  // than bridging two segments, so the pause stats look only at answers 2..n.
  const pauseMsList = nqResults.slice(1)
    .map(r => r.ms)
    .filter((m): m is number => m !== undefined)
  const pauseAvgMs = pauseMsList.length ? pauseMsList.reduce((a, b) => a + b, 0) / pauseMsList.length : 0
  const pauseSlowestMs = pauseMsList.length ? Math.max(...pauseMsList) : 0
  const pauseFastestMs = pauseMsList.length ? Math.min(...pauseMsList) : 0

  useEffect(() => {
    if (phase !== 'result' || completionReportedRef.current) return
    completionReportedRef.current = true
    onComplete?.({ anchor, correctness: nqResults.map(result => result.ok) })
    if (!recordSession) return
    // A full recite (anchor 1) that beats the standing from-π#1 record earns a
    // celebration — checked against the stored sessions *before* this one lands.
    if (anchor === 1 && isFromStartRecord(loadPiSessions(), nqReach)) {
      setNewRecordDigits(nqReach * 2)
    }
    addPiSession({
      at: Date.now(),
      anchor,
      pairs: sequence.length,
      correctPairs: nqCorrectCount,
      reach: nqReach,
      totalMs: nqTotalMs,
      pairsPerSec: nqPairsPerSec,
      accuracy: nqAccuracy,
      answerMode,
      answerSize,
    })
  }, [phase, recordSession, anchor, sequence.length, nqCorrectCount, nqReach,
      nqTotalMs, nqPairsPerSec, nqAccuracy, answerMode, answerSize, nqResults, onComplete])

  const formatSec = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)}s`
  const formatRate = (rate: number) => rate.toFixed(rate < 10 ? 2 : 1)
  const formatResultSummary = (correctPairs: number) => {
    const totalPairs = sequence.length
    const correctDigits = correctPairs * 2
    const totalDigits = totalPairs * 2
    const score = `${correctPairs}/${totalPairs} correct pairs - ${correctDigits}/${totalDigits} digits of pi`
    return correctPairs === totalPairs ? `🎉 Perfect! ${score}` : score
  }

  const progressDots = (idx: number, results: NqResult[]) => (
    <div className="flex gap-1 items-center flex-wrap justify-center">
      {sequence.map((_, i) => {
        let color = 'bg-zinc-700'
        if (i === idx) color = 'bg-cyan-500'
        else if (i < idx) color = results[i]?.ok ? 'bg-green-500' : 'bg-red-500'
        return <div key={i} className={`h-1.5 w-6 rounded-full transition-all ${color}`} />
      })}
    </div>
  )

  if (phase === 'result') {
    return (
      <div className="w-full max-w-md space-y-4">
        {newRecordDigits !== null && (
          <>
            <RecordFireworks />
            <div className="rounded-xl border border-violet-500/40 bg-gradient-to-r from-violet-600/20 to-cyan-600/20 px-4 py-3 text-center">
              <div className="text-[11px] uppercase tracking-widest text-violet-300">🎉 New record</div>
              <div className="mt-0.5 text-2xl font-black text-violet-100">
                π to {newRecordDigits} digits
              </div>
            </div>
          </>
        )}
        <h3 className="text-xl font-bold text-center text-zinc-100">
          {isAnchorMode
            ? `${nqCorrectCount === sequence.length ? '🎉 Perfect! ' : ''}${nqCorrectCount}/${sequence.length} anchors recalled`
            : formatResultSummary(nqCorrectCount)}
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {(isAnchorMode ? [
            ['Anchors', `${nqCorrectCount}/${sequence.length}`],
            ['Avg pause', formatSec(pauseAvgMs)],
            ['Slowest pause', formatSec(pauseSlowestMs)],
            ['Fastest pause', formatSec(pauseFastestMs)],
            ['Accuracy', `${nqAccuracy}%`],
            ['Mistakes', String(nqMistakes)],
          ] : [
            ['Reach', `${nqReach * 2} digits`],
            ['Total time', formatSec(nqTotalMs)],
            ['Pairs/sec', formatRate(nqPairsPerSec)],
            ['Avg / pair', formatSec(nqAvgMs)],
            [nqTimingStats.hasMultiPairBatch ? 'Slowest batch' : 'Slowest', formatSec(nqSlowestMs)],
            ['Accuracy', `${nqAccuracy}%`],
            ['Mistakes', String(nqMistakes)],
          ] as [string, string][]).map(([label, value]) => (
            <div key={label} className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-600">{label}</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-zinc-100">{value}</div>
            </div>
          ))}
        </div>
        <div className="space-y-1.5">
          {sequence.map((num, i) => {
            const r = nqResults[i]
            const ok = r?.ok ?? false
            return (
              <div key={i} className={`flex items-center gap-3 px-4 py-2.5 rounded-lg border ${
                ok ? 'bg-green-500/10 border-green-500/30' : 'bg-red-500/10 border-red-500/30'
              }`}>
                <span className="text-xs text-zinc-600 tabular-nums w-8 shrink-0">{labels.row(i)}</span>
                <span className="font-mono text-sm text-cyan-400 tabular-nums w-6 shrink-0">{num}</span>
                <span className="text-zinc-400 text-sm shrink-0">{words[num]}</span>
                {r?.ms !== undefined && (
                  <span className="text-[10px] text-zinc-600 tabular-nums shrink-0">{formatSec(r.ms)}</span>
                )}
                {!ok && <span className="text-sm text-red-300 ml-auto tabular-nums shrink-0">you: {r?.typed || '—'}</span>}
                <span className={`${ok ? 'text-green-400 ml-auto' : 'text-red-400'} shrink-0`}>{ok ? '✓' : '✗'}</span>
              </div>
            )
          })}
        </div>
        {reviewStoriesOnMistake && (
          <PiMistakeStoryReview segments={missedSegments} words={words} />
        )}
        <div className="flex gap-2">
          <button onClick={restart} className="flex-1 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold transition-colors">Try again</button>
          <button onClick={onExit} className="flex-1 py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold transition-colors">{exitLabel}</button>
        </div>
      </div>
    )
  }

  return (
    <div className={`flex flex-col items-center gap-5 w-full ${
      isBatch ? 'max-w-2xl' : 'max-w-md'
    }`}>
      {progressDots(nqIdx, nqResults)}
      <div className="text-center space-y-1">
        <p className="text-xs text-zinc-600 uppercase tracking-widest">
          {isBatch ? 'What are the next digits?' : 'What are the digits?'}
        </p>
        <p className="text-xs text-zinc-700">
          {labels.hint(nqIdx)}
        </p>
      </div>
      {!isBatch && (
        <div className="text-[4rem] font-black text-zinc-400 tabular-nums leading-none">
          {labels.prompt(nqIdx)}
        </div>
      )}
      <div className="w-full">
        {answerMode === 'multiple-choice' ? (
          <MultipleChoice
            key={nqIdx}
            options={nqOptions}
            correctAnswer={sequence[nqIdx]}
            onAnswer={handleNumberAnswer}
            answered={nqAnswered}
          />
        ) : answerSize === 10 ? (
          <PiBatchInput
            key={nqIdx}
            expected={sequence.slice(nqIdx, nqIdx + answerSize)}
            answeredCorrect={nqBatchCorrect}
            onAnswer={handleNumberBatchAnswer}
          />
        ) : (
          <TypingInput
            key={nqIdx}
            onAnswer={handleNumberAnswer}
            answeredCorrect={nqAnsweredCorrect}
            correctAnswer={sequence[nqIdx]}
            placeholder="e.g. 14"
            numeric
          />
        )}
      </div>
      {reviewStoriesOnMistake && (
        <PiMistakeStoryReview segments={missedSegments} words={words} />
      )}
      {nqResults.length > 0 && (
        <div className="w-full max-h-48 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/60">
          <div className="p-2 space-y-0.5">
            {nqResults.map((r, i) => (
              <div key={i} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm ${
                r.ok ? 'bg-green-500/10' : 'bg-red-500/10'
              }`}>
                <span className="text-zinc-600 tabular-nums text-xs w-8 shrink-0">{labels.row(i)}</span>
                <span className={`font-mono tabular-nums font-bold w-6 shrink-0 ${r.ok ? 'text-green-400' : 'text-red-400'}`}>
                  {sequence[i]}
                </span>
                <span className="text-zinc-500 text-xs truncate">{words[sequence[i]]}</span>
                {!r.ok && (
                  <span className="ml-auto text-xs text-red-400 tabular-nums shrink-0">
                    → {r.typed}
                  </span>
                )}
                <span className={`${r.ok ? 'ml-auto' : ''} text-xs shrink-0 ${r.ok ? 'text-green-500' : 'text-red-500'}`}>
                  {r.ok ? '✓' : '✗'}
                </span>
              </div>
            ))}
            <div ref={historyEndRef} />
          </div>
        </div>
      )}
    </div>
  )
}
