import { getAllAttemptsOrThrow } from '@/core/learning'
import { encodeMnemonicEntries, getMnemonicsOrThrow } from '@/core/mnemonics'
import type { AnswerMode } from '@/core/types'
import { DRILL_PREFERENCES_STORAGE_KEY } from './drill/drillPreferences'
import { CONTINENT_METADATA_STORAGE_KEY } from './geography/continentMetadataStore'
import type { WorldCountriesEntityGroupId } from './geography/countrySet'
import { SUBREGION_METADATA_STORAGE_KEY } from './geography/subregionMetadataStore'
import { WORLD_METADATA_STORAGE_KEY } from './geography/worldMetadataStore'
import { parseWorldCountriesRecallTargetId } from './learning/recallTargets'
import type { LearningSetMaximum } from './learning/stagedLearningPlan'
import {
  SUBREGION_LEARNING_MEMBERSHIP_KEY,
  SUBREGION_LEARNING_STORAGE_KEY,
} from './learning/subregionLearningStore'
import { isGeographyMnemonicTargetId } from './mnemonics/geographyMnemonicIds'
import { RECITE_PROGRESS_STORAGE_KEY } from './recite/reciteProgress'
import { JOURNEY_PREFERENCE_STORAGE_KEY } from './today/journeyPreferenceStore'

const FEATURE_STORAGE_KEYS = [
  WORLD_METADATA_STORAGE_KEY,
  CONTINENT_METADATA_STORAGE_KEY,
  SUBREGION_METADATA_STORAGE_KEY,
  SUBREGION_LEARNING_STORAGE_KEY,
  SUBREGION_LEARNING_MEMBERSHIP_KEY,
  RECITE_PROGRESS_STORAGE_KEY,
  DRILL_PREFERENCES_STORAGE_KEY,
  JOURNEY_PREFERENCE_STORAGE_KEY,
] as const

interface TransferSettings {
  worldCountriesIncludedEntityGroups: readonly WorldCountriesEntityGroupId[]
  worldCountriesFuzzyAnswerMatching: boolean
  worldCountriesNewItemsPerSet: LearningSetMaximum
  offlineMode: boolean
  answerMode: AnswerMode
}

/** Export retained feature state and the applicable settings supplied by the app. */
export async function exportWorldCountriesData(
  sourceDataModelVersion: number,
  {
    worldCountriesIncludedEntityGroups,
    worldCountriesFuzzyAnswerMatching,
    worldCountriesNewItemsPerSet,
    offlineMode,
    answerMode,
  }: TransferSettings,
  exportedAt = new Date(),
): Promise<Blob> {
  const settings = {
    worldCountriesIncludedEntityGroups: [...worldCountriesIncludedEntityGroups],
    worldCountriesFuzzyAnswerMatching,
    worldCountriesNewItemsPerSet,
    offlineMode,
    answerMode,
  }
  const featureStorage = Object.fromEntries(
    FEATURE_STORAGE_KEYS.map(key => [key, localStorage.getItem(key)]),
  )

  const [storedAttempts, storedMnemonics] = await Promise.all([
    getAllAttemptsOrThrow(),
    getMnemonicsOrThrow(),
  ])

  const attempts = storedAttempts
    .filter(attempt => parseWorldCountriesRecallTargetId(attempt.itemId) !== null)
    .map(attempt => ({
      ...attempt,
      ms: Number.isFinite(attempt.ms) ? attempt.ms : String(attempt.ms),
    }))
  const geographyMnemonics = storedMnemonics.filter(row => isGeographyMnemonicTargetId(row.targetId))
  const encodedMnemonics = await encodeMnemonicEntries(geographyMnemonics)
  const mnemonics = geographyMnemonics.map((row, index) => ({
    ...encodedMnemonics[index],
    updatedAt: row.updatedAt,
    imageMimeType: row.image?.type ?? null,
  }))

  const payload = {
    feature: 'world-countries',
    format: 'full-data-transfer',
    version: 1,
    sourceDataModelVersion,
    exportedAt: exportedAt.toISOString(),
    attempts,
    mnemonics,
    featureStorage,
    settings,
  }
  return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
}
