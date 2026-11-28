import { beforeEach, describe, it, expect } from 'vitest'
import { DAY_MS } from '@/core/scoring/scoring'
import {
  getSegSchedule, loadMaintainStore, rescheduleSegment,
} from '@/features/pi/maintain/piMaintainStore'

// core/storage talks to localStorage; the node test env has none, so stub a
// fresh in-memory one before each test.
beforeEach(() => {
  const mem = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => mem.clear(),
    key: () => null,
    get length() { return mem.size },
  } as Storage
})
describe('getSegSchedule', () => {
  it('defaults an unseen segment to due-now (dueAt 0)', () => {
    expect(getSegSchedule({}, 7).dueAt).toBe(0)
  })
})
describe('rescheduleSegment', () => {
  it('a pass advances the interval and pushes dueAt into the future', () => {
    rescheduleSegment(3, true)
    const rec = loadMaintainStore()[3]
    expect(rec.reps).toBe(1)
    expect(rec.intervalDays).toBe(1)
    expect(rec.correct).toBe(1)
    expect(rec.dueAt).toBeGreaterThan(Date.now())
  })

  it('successive passes expand the interval (1 → 3 days)', () => {
    rescheduleSegment(0, true)
    rescheduleSegment(0, true)
    const rec = loadMaintainStore()[0]
    expect(rec.reps).toBe(2)
    expect(rec.intervalDays).toBe(3)
    expect(rec.dueAt).toBeGreaterThan(Date.now() + 2 * DAY_MS)
  })

  it('a fail resets reps/interval and sets dueAt to ~now', () => {
    rescheduleSegment(1, true)   // build up a rep first
    rescheduleSegment(1, false)  // then miss
    const rec = loadMaintainStore()[1]
    expect(rec.reps).toBe(0)
    expect(rec.intervalDays).toBe(0)
    expect(rec.wrong).toBe(1)
    expect(Math.abs(rec.dueAt - Date.now())).toBeLessThan(5000)
  })

  it('preserves the serialized fields of a new zero-based segment', () => {
    rescheduleSegment(0, true)

    expect(JSON.parse(localStorage.getItem('major-pi-maintain')!)).toEqual({
      '0': {
        correct: 1, wrong: 0, latencies: [], hintCount: 0,
        ease: 2.5, intervalDays: 1, reps: 1,
        dueAt: expect.any(Number), lastSeenAt: expect.any(Number),
      },
    })
  })

  it('keeps historical fields and metadata when rescheduling', () => {
    const historical = {
      ...getSegSchedule({}, 0), latencies: [301], hintCount: 2, metadata: { source: 'legacy' },
    }
    const { latencies: _latencies, hintCount: _hintCount, ...withoutLegacyFields } = historical
    localStorage.setItem('major-pi-maintain', JSON.stringify({ 0: historical, 1: withoutLegacyFields }))

    rescheduleSegment(0, false)
    rescheduleSegment(1, true)

    const records = loadMaintainStore()
    expect(records[0]).toMatchObject({
      latencies: [301], hintCount: 2, metadata: { source: 'legacy' }, wrong: 1,
    })
    expect(records[1]).toMatchObject({ metadata: { source: 'legacy' }, correct: 1, intervalDays: 1 })
    expect(records[1]).not.toHaveProperty('latencies')
    expect(records[1]).not.toHaveProperty('hintCount')
  })

  it('an unseen segment reschedules from defaults (due now → 1 day out)', () => {
    rescheduleSegment(9, true)
    const rec = loadMaintainStore()[9]
    expect(rec.reps).toBe(1)
    expect(rec.dueAt).toBeGreaterThan(Date.now())
  })
})
