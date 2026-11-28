// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { clearSchedules, getItem, itemKey, loadStore, saveStore, setItem } from './itemStore'

const initial = {
  correct: 0, wrong: 0, latencies: [], hintCount: 0,
  ease: 2.5, intervalDays: 0, dueAt: 0, lastSeenAt: 0, reps: 0,
}

beforeEach(() => localStorage.clear())

describe('Major System item persistence', () => {
  it('looks up and updates separate fixed-width encoding and decoding keys', () => {
    expect(itemKey('enc', '07')).toBe('enc:07')
    expect(itemKey('dec', '07')).toBe('dec:07')
    expect(getItem({}, 'enc', '07')).toEqual(initial)

    const enc = { ...initial, correct: 4, metadata: { source: 'legacy' } }
    const dec = { ...initial, wrong: 2 }
    localStorage.setItem('major-item-data', JSON.stringify({ 'enc:07': enc, 'dec:07': dec }))
    const store = loadStore()
    expect(getItem(store, 'enc', '07')).toEqual(enc)
    expect(getItem(store, 'dec', '07')).toEqual(dec)
    const updated = { ...getItem(store, 'enc', '07'), correct: 5 }
    saveStore(setItem(store, 'enc', '07', updated))

    expect(JSON.parse(localStorage.getItem('major-item-data')!)).toEqual({
      'enc:07': { ...enc, correct: 5 },
      'dec:07': dec,
    })
  })

  it('resets only Major schedules and retains all statistics, metadata, and item keys', () => {
    const enc = {
      ...initial, correct: 6, wrong: 1, latencies: [900, 1100], hintCount: 2,
      ease: 2.1, intervalDays: 3, dueAt: 1234, lastSeenAt: 345, reps: 2,
      metadata: { source: 'legacy' },
    }
    const dec = { ...initial, correct: 2, ease: 1.9, dueAt: 456, lastSeenAt: 456 }
    localStorage.setItem('major-item-data', JSON.stringify({ 'enc:07': enc, 'dec:07': dec }))
    const pi = JSON.stringify({ 0: { dueAt: 987 } })
    localStorage.setItem('major-pi-maintain', pi)
    localStorage.setItem('major-attempts-migrated', '1')

    clearSchedules()

    expect(loadStore()).toEqual({
      'enc:07': {
        ...initial, correct: 6, wrong: 1, latencies: [900, 1100], hintCount: 2,
        metadata: { source: 'legacy' },
      },
      'dec:07': { ...initial, correct: 2 },
    })
    expect(localStorage.getItem('major-pi-maintain')).toBe(pi)
    expect(localStorage.getItem('major-attempts-migrated')).toBe('1')
  })
})
