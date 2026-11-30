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
  it('loads only active settings and preserves the latest unknown properties on save', () => {
    const unknownProperties = {
      opaquePreference: { enabled: false },
      historicalValue: null,
      customMetadata: ['alpha', 'beta'],
    }
    localStorage.setItem(settingsKey, JSON.stringify({ ...unknownProperties, maxPiDigits: 400 }))

    const active = loadSettings()
    expect(active).toEqual({ ...DEFAULT_SETTINGS, maxPiDigits: 400 })
    expect(Object.keys(active).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort())

    // Carry forward the latest persisted copy, even when active settings were loaded earlier.
    const latestUnknownProperties = { ...unknownProperties, opaquePreference: { enabled: true } }
    localStorage.setItem(settingsKey, JSON.stringify({ ...latestUnknownProperties, maxPiDigits: 900 }))
    saveSettings({ ...active, masteryLatencyFactor: 1.8 })

    expect(JSON.parse(localStorage.getItem(settingsKey)!)).toEqual({
      ...latestUnknownProperties,
      ...active,
      masteryLatencyFactor: 1.8,
    })
  })

  it.each(['{malformed', 'null', '42', '"text"', '[]'])('safely saves over non-object persisted settings: %s', (raw) => {
    localStorage.setItem(settingsKey, raw)
    saveSettings(DEFAULT_SETTINGS)
    expect(JSON.parse(localStorage.getItem(settingsKey)!)).toEqual(DEFAULT_SETTINGS)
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
