// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings'

const settingsKey = 'major-settings'
const legacyPairsKey = 'major-pi-answer-size'

afterEach(() => {
  localStorage.removeItem(settingsKey)
  localStorage.removeItem(legacyPairsKey)
})

describe('Memo settings persistence', () => {
  it('keeps retired geography settings out of active settings and preserves their stored values on save', () => {
    const retiredSettings = {
      worldCountriesFuzzyAnswerMatching: false,
      worldCountriesNewItemsPerSet: null,
      worldCountriesIncludedEntityGroups: ['territories', 'territories', 'unknown'],
    }
    localStorage.setItem(settingsKey, JSON.stringify({ ...retiredSettings, maxPiDigits: 400 }))

    const active = loadSettings()
    expect(active).toEqual({ ...DEFAULT_SETTINGS, maxPiDigits: 400 })
    for (const key of Object.keys(retiredSettings)) {
      expect(active).not.toHaveProperty(key)
      expect(DEFAULT_SETTINGS).not.toHaveProperty(key)
    }

    // Carry forward the latest saved copy even when the active settings were loaded earlier.
    const latestRetiredSettings = { ...retiredSettings, worldCountriesFuzzyAnswerMatching: true }
    localStorage.setItem(settingsKey, JSON.stringify(latestRetiredSettings))
    saveSettings({ ...active, masteryLatencyFactor: 1.8 })

    expect(JSON.parse(localStorage.getItem(settingsKey)!)).toEqual({
      ...active,
      masteryLatencyFactor: 1.8,
      ...latestRetiredSettings,
    })
  })

  it('carries forward only retired properties that already exist', () => {
    localStorage.setItem(settingsKey, JSON.stringify({
      worldCountriesFuzzyAnswerMatching: false,
      worldCountriesLocationCleanTargetMinimum: 10,
    }))

    saveSettings(loadSettings())

    expect(JSON.parse(localStorage.getItem(settingsKey)!)).toEqual({
      ...DEFAULT_SETTINGS,
      worldCountriesFuzzyAnswerMatching: false,
    })
  })

  it('round-trips current Major System, Pi and shared settings', () => {
    const settings = {
      masteryLatencyFactor: 2,
      sessionUnmasteredShare: 0.75,
      maxPiDigits: 600,
      piPairsPerAnswer: 10 as const,
      piMaintainBatchSegs: 3,
      offlineMode: true,
    }

    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    saveSettings(settings)
    expect(JSON.parse(localStorage.getItem(settingsKey)!)).toEqual(settings)
    expect(loadSettings()).toEqual(settings)
  })

  it('honors the legacy Pi answer size until an active preference is saved', () => {
    localStorage.setItem(legacyPairsKey, '10')

    expect(loadSettings().piPairsPerAnswer).toBe(10)
    saveSettings({ ...loadSettings(), piPairsPerAnswer: 1 })

    expect(loadSettings().piPairsPerAnswer).toBe(1)
    expect(localStorage.getItem(legacyPairsKey)).toBe('10')
  })
})
