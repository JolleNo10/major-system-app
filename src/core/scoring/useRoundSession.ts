import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  initRoundState, recordAnswer, roundProgress, selectNext,
  type AnswerInput, type RoundConfig, type RoundState,
} from './roundScheduler'

interface RoundSession {
  round: RoundState
  correct: number
  wrong: number
  streak: number
  bestStreak: number
}

function initSession(): RoundSession {
  return { round: initRoundState(), correct: 0, wrong: 0, streak: 0, bestStreak: 0 }
}

function foldAnswer(session: RoundSession, key: string, answer: AnswerInput, config: RoundConfig): RoundSession {
  const streak = answer.correct ? session.streak + 1 : 0
  return {
    round: recordAnswer(session.round, key, answer, config),
    correct: session.correct + Number(answer.correct),
    wrong: session.wrong + Number(!answer.correct),
    streak,
    bestStreak: Math.max(session.bestStreak, streak),
  }
}

export function useRoundSession(pool: string[], config: RoundConfig) {
  const [session, setSession] = useState(initSession)
  // Selection and consecutive answers can run before React commits a render.
  // Both the ref and the rendered state receive the same immutable snapshot.
  const current = useRef(session)
  const currentConfig = useRef(config)
  useLayoutEffect(() => { currentConfig.current = config }, [config])

  const select = useCallback((keys: string[], freshConfig = currentConfig.current) =>
    selectNext(current.current.round, keys, freshConfig), [])

  const record = useCallback((key: string, answer: AnswerInput) => {
    const next = foldAnswer(current.current, key, answer, currentConfig.current)
    current.current = next
    setSession(next)
  }, [])

  const reset = useCallback(() => {
    const next = initSession()
    current.current = next
    setSession(next)
  }, [])

  const { correct, wrong, streak, bestStreak } = session
  const progress = roundProgress(session.round, pool, config)
  return { correct, wrong, streak, bestStreak, progress, select, record, reset }
}
