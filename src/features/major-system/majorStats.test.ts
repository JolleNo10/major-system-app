// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addAttemptRaw } from '@/core/scoring/attemptStore'
import { DAY_MS, OUTLIER_MS } from '@/core/scoring/scoring'
import { getMsPerChar } from '@/core/scoring/typingSpeed'
import { getItem, loadStore, saveStore } from './itemStore'
import { buildRepQueue, getDueCount, getNextDueMs, getStats, recordMajorAnswer } from './majorStats'

vi.mock('@/core/scoring/attemptStore', () => ({
  addAttemptRaw: vi.fn().mockResolvedValue(undefined),
}))

const NOW = 1_700_000_000_000

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
})

afterEach(() => vi.restoreAllMocks())

describe('recordMajorAnswer', () => {
  it('records adjusted evidence, retains rolling latency and caps the assisted grade', () => {
    const latencies = [800, 801, 802, 803, 804, 805, 806, 807, 808, 809]
    const dec = { ...getItem({}, 'dec', '07'), correct: 4 }
    const enc = { ...getItem({}, 'enc', '07'), wrong: 2, latencies, metadata: { source: 'legacy' } }
    saveStore({ 'enc:07': enc, 'dec:07': dec })

    expect(recordMajorAnswer('enc', '07', true, 1500, 'typing', true, 2)).toBe(3)

    expect(addAttemptRaw).toHaveBeenCalledTimes(1)
    expect(addAttemptRaw).toHaveBeenCalledWith('enc:07', { at: NOW, ok: true, ms: 1180 })
    expect(getMsPerChar(2)).toBe(190)
    expect(loadStore()['enc:07']).toMatchObject({
      correct: 1, wrong: 2, hintCount: 1, latencies: [...latencies.slice(1), 1180],
      intervalDays: 1, reps: 1, dueAt: NOW + DAY_MS, lastSeenAt: NOW,
      metadata: { source: 'legacy' },
    })
    expect(loadStore()['enc:07'].ease).toBeCloseTo(2.36)
    expect(loadStore()['dec:07']).toEqual(dec)
    expect(getStats()).toEqual({ '07': { correct: 5, wrong: 2 } })
  })

  it('records a wrong outlier without adding it to rolling latency or updating typing speed', () => {
    const dec = { ...getItem({}, 'dec', '07'), latencies: [801], correct: 1, reps: 1 }
    saveStore({ 'dec:07': dec })

    expect(recordMajorAnswer('dec', '07', false, OUTLIER_MS, 'typing', false, 2)).toBe(2)

    expect(addAttemptRaw).toHaveBeenCalledTimes(1)
    expect(addAttemptRaw).toHaveBeenCalledWith('dec:07', {
      at: NOW, ok: false, ms: OUTLIER_MS - 320,
    })
    expect(getMsPerChar(2)).toBe(160)
    expect(loadStore()['dec:07']).toMatchObject({
      correct: 1, wrong: 1, latencies: [801], hintCount: 0, reps: 0, intervalDays: 0, dueAt: NOW,
    })
  })
})

describe('Major System repetition eligibility', () => {
  it('orders due items first, caps new items and finds the earliest future review', () => {
    const nums = ['00', '01', '02', '03', '04', '05', '06', '07']
    const seen = { ...getItem({}, 'enc', '00'), lastSeenAt: NOW - DAY_MS }
    saveStore({
      'enc:00': { ...seen, dueAt: NOW },
      'dec:00': { ...seen, dueAt: NOW - DAY_MS },
      'enc:01': { ...seen, dueAt: NOW + DAY_MS },
      'dec:02': { ...seen, dueAt: NOW + 2 * DAY_MS },
    })

    const queue = buildRepQueue(nums)
    expect(queue.slice(0, 2)).toEqual([{ dir: 'dec', num: '00' }, { dir: 'enc', num: '00' }])
    expect(queue).toHaveLength(12)
    const newKeys = queue.slice(2).map(({ dir, num }) => `${dir}:${num}`)
    expect(new Set(newKeys).size).toBe(10)
    const store = loadStore()
    const unseen = nums.flatMap(num => [`enc:${num}`, `dec:${num}`])
      .filter(key => !(key in store))
    expect(unseen).toEqual(expect.arrayContaining(newKeys))
    expect(getDueCount(nums)).toBe(queue.length)
    expect(getDueCount(['01'])).toBe(1)
    expect(getNextDueMs(nums)).toBe(NOW + DAY_MS)
    expect(getNextDueMs(['00'])).toBeNull()
  })
})
