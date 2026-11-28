// User-adjustable settings (localStorage).

import { readJSON, readString, safeSet } from '@/core/storage'

export interface Settings {
  // Multiplier on RECALL_FAST_MS for the mastery "fast enough" bar. 1 = strict
  // (must be green/fast); higher lets slower answers still count as mastered.
  masteryLatencyFactor: number
  // Upper bound (in digits) for the "Max π digits" slider in the Pi drill setup.
  // Increase this as more pi digit data is added to piDigits.ts.
  maxPiDigits: number
  // When true, the app makes no proactive update checks (runs from the SW cache)
  // to conserve free-tier hosting usage. Manual "Check for updates" still works.
  offlineMode: boolean
  // Pairs typed per answer in the Pi drills' typing mode: 1 = pair-by-pair,
  // 10 = a whole 10-pair row at once. Ignored in multiple-choice.
  piPairsPerAnswer: 1 | 10
  // Max segments (× 20 digits) per Maintain-tab review batch. Batches are
  // contiguous runs of learned segments; this caps their length.
  piMaintainBatchSegs: number
  // "Unmastered focus" (0..1): how much the round scheduler favours not-yet-mastered
  // items over mastered ones, in any drill with a "mastered this session" bar. 0.5 =
  // the tuned baseline need weights; 0 flattens them (even exposure); 1 sharpens the
  // focus on weak items. Feeds roundScheduler.makeRoundConfig.
  sessionUnmasteredShare: number
}

const KEY = 'major-settings'
const LEGACY_PAIRS_KEY = 'major-pi-answer-size'

export const DEFAULT_SETTINGS: Settings = {
  masteryLatencyFactor: 1.4, // ~1.7s recall — lenient enough that "not slow" counts
  maxPiDigits: 200,
  offlineMode: false, // default: check for updates on launch
  piPairsPerAnswer: 1,
  piMaintainBatchSegs: 5, // 5 segments = 100 digits per maintenance batch
  sessionUnmasteredShare: 0.5, // even split between unmastered and mastered pools
}

export const UNMASTERED_SHARE_MIN = 0
export const UNMASTERED_SHARE_MAX = 1
export const UNMASTERED_SHARE_STEP = 0.05

export const MAINTAIN_BATCH_MIN = 1
export const MAINTAIN_BATCH_MAX = 10
export const MAINTAIN_BATCH_STEP = 1

export const MASTERY_FACTOR_MIN = 1
export const MASTERY_FACTOR_MAX = 2.5
export const MASTERY_FACTOR_STEP = 0.1

export const MAX_PI_DIGITS_MIN  = 20
export const MAX_PI_DIGITS_STEP = 20

export function loadSettings(): Settings {
  const {
    masteryLatencyFactor = DEFAULT_SETTINGS.masteryLatencyFactor,
    maxPiDigits = DEFAULT_SETTINGS.maxPiDigits,
    offlineMode = DEFAULT_SETTINGS.offlineMode,
    // Pairs per answer used to live in its own localStorage key.
    piPairsPerAnswer = readString(LEGACY_PAIRS_KEY) === '10' ? 10 : DEFAULT_SETTINGS.piPairsPerAnswer,
    piMaintainBatchSegs = DEFAULT_SETTINGS.piMaintainBatchSegs,
    sessionUnmasteredShare = DEFAULT_SETTINGS.sessionUnmasteredShare,
  } = readJSON<Partial<Settings> | null>(KEY, null) ?? {}

  return {
    masteryLatencyFactor,
    maxPiDigits,
    offlineMode,
    piPairsPerAnswer,
    piMaintainBatchSegs,
    sessionUnmasteredShare,
  }
}

export function saveSettings(s: Settings): void {
  // Keep existing geography preferences opaque for recovery with an older release.
  // Absent values stay undefined and are omitted by JSON.stringify.
  const {
    worldCountriesFuzzyAnswerMatching,
    worldCountriesNewItemsPerSet,
    worldCountriesIncludedEntityGroups,
  } = readJSON<Record<string, unknown> | null>(KEY, null) ?? {}

  safeSet(KEY, JSON.stringify({
    masteryLatencyFactor: s.masteryLatencyFactor,
    maxPiDigits: s.maxPiDigits,
    offlineMode: s.offlineMode,
    piPairsPerAnswer: s.piPairsPerAnswer,
    piMaintainBatchSegs: s.piMaintainBatchSegs,
    sessionUnmasteredShare: s.sessionUnmasteredShare,
    worldCountriesFuzzyAnswerMatching,
    worldCountriesNewItemsPerSet,
    worldCountriesIncludedEntityGroups,
  }))
}
