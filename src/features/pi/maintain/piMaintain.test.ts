import { beforeEach, describe, it, expect } from 'vitest'
import { DAY_MS } from '@/core/scoring/scoring'
import type { PiSegmentStatus } from '@/features/pi/shared/piStats'
import {
  buildMaintenanceBatches, rescheduleSegmentsFromRun,
} from '@/features/pi/maintain/piMaintain'
import {
  getSegSchedule, loadMaintainStore, saveMaintainStore, type MaintainStore, type PiMaintenanceRecord,
} from '@/features/pi/maintain/piMaintainStore'

const NOW = 1_700_000_000_000

function rec(dueAt: number): PiMaintenanceRecord {
  return { ...getSegSchedule({}, 0), dueAt }
}

beforeEach(() => {
  const mem = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (key: string) => mem.get(key) ?? null,
    setItem: (key: string, value: string) => mem.set(key, value),
    removeItem: (key: string) => mem.delete(key),
    clear: () => mem.clear(),
    key: () => null,
    get length() { return mem.size },
  } as Storage
})

describe('buildMaintenanceBatches', () => {
  const build = (
    statuses: PiSegmentStatus[],
    store: MaintainStore,
    batchSegs: number,
    maxSegments: number,
  ) => buildMaintenanceBatches(statuses, store, batchSegs, maxSegments, NOW)

  it('splits eligible segments into maximal contiguous runs (a gap breaks a run)', () => {
    const statuses: PiSegmentStatus[] = ['weak', 'weak', 'new', 'learned', 'learned']
    const { due } = build(statuses, {}, 10, 5)
    expect(due.map(b => b.segs)).toEqual([[0, 1], [3, 4]])
  })

  it('tiles a run into consecutive chunks of <= batchSegs, partial final chunk kept', () => {
    const statuses: PiSegmentStatus[] = Array(5).fill('learned')
    const { due } = build(statuses, {}, 2, 5)
    expect(due.map(b => b.segs)).toEqual([[0, 1], [2, 3], [4]])
  })

  it('treats an unseen segment (no schedule) as due now', () => {
    const { due, upcoming } = build(['weak'], {}, 5, 1)
    expect(due).toHaveLength(1)
    expect(upcoming).toHaveLength(0)
    expect(due[0].dueCount).toBe(1)
  })

  it('reports 0d overdue for a never-maintained segment (not epoch age)', () => {
    // dueAt 0 sentinel must not be measured from the Unix epoch.
    const { due } = build(['learned'], {}, 5, 1)
    expect(due[0].meanOverdueDays).toBe(0)
  })

  it('sorts genuinely-overdue batches above never-maintained ones', () => {
    const statuses: PiSegmentStatus[] = ['learned', 'new', 'learned']
    const store: MaintainStore = { 0: rec(NOW - 2 * DAY_MS) } // seg 2 unseen
    const { due } = build(statuses, store, 1, 3)
    expect(due.map(b => b.startSeg)).toEqual([0, 2])
  })

  it('excludes new/gray segments (never recited) entirely', () => {
    const { due, upcoming } = build(['new', 'new'], {}, 5, 2)
    expect(due).toHaveLength(0)
    expect(upcoming).toHaveLength(0)
  })

  it('partitions into due vs upcoming and orders each correctly', () => {
    const statuses: PiSegmentStatus[] = ['learned', 'learned', 'new', 'learned', 'learned']
    const store: MaintainStore = {
      0: rec(NOW - 5 * DAY_MS), // most overdue
      1: rec(NOW - 1 * DAY_MS), // less overdue
      3: rec(NOW + 2 * DAY_MS), // upcoming, later
      4: rec(NOW + 1 * DAY_MS), // upcoming, sooner
    }
    const { due, upcoming } = build(statuses, store, 1, 5)
    // due: most-overdue first
    expect(due.map(b => b.startSeg)).toEqual([0, 1])
    // upcoming: soonest-due first
    expect(upcoming.map(b => b.startSeg)).toEqual([4, 3])
  })

  it('breaks a due tie by earliest π position', () => {
    const statuses: PiSegmentStatus[] = ['learned', 'learned']
    const store: MaintainStore = {
      0: rec(NOW - 3 * DAY_MS),
      1: rec(NOW - 3 * DAY_MS),
    }
    const { due } = build(statuses, store, 1, 2)
    expect(due.map(b => b.startSeg)).toEqual([0, 1])
  })

  it('reports dueCount and nextDueMs per batch', () => {
    const statuses: PiSegmentStatus[] = ['learned', 'learned']
    const store: MaintainStore = {
      0: rec(NOW - DAY_MS),      // due
      1: rec(NOW + 3 * DAY_MS),  // not due
    }
    const { due } = build(statuses, store, 2, 2)
    expect(due).toHaveLength(1)
    expect(due[0].dueCount).toBe(1)
    expect(due[0].nextDueMs).toBe(3 * DAY_MS)
  })
})

describe('rescheduleSegmentsFromRun', () => {
  it('advances an already-due batch after a flawless Recite run', () => {
    const now = Date.now()
    const store = Object.fromEntries(
      [50, 51, 52, 53, 54].map(seg => [seg, {
        ...getSegSchedule({}, seg),
        dueAt: now - 2 * DAY_MS,
        lastSeenAt: now - 3 * DAY_MS,
      }]),
    )
    saveMaintainStore(store)

    rescheduleSegmentsFromRun(501, Array(50).fill(true))

    const statuses = Array(55).fill('new') as PiSegmentStatus[]
    for (const seg of [50, 51, 52, 53, 54]) statuses[seg] = 'learned'
    const { due } = buildMaintenanceBatches(
      statuses, loadMaintainStore(), 5, 55, Date.now(),
    )
    expect(due).toEqual([])
  })

  it('reschedules complete segments in a non-aligned run and leaves partial neighbors untouched', () => {
    const before = Object.fromEntries([0, 1, 2, 3].map(seg => [seg, getSegSchedule({}, seg)]))
    saveMaintainStore(before)

    rescheduleSegmentsFromRun(2, Array(29).fill(true))

    const after = loadMaintainStore()
    expect(after[0]).toEqual(before[0])
    expect(after[1].correct).toBe(1)
    expect(after[2].correct).toBe(1)
    expect(after[3]).toEqual(before[3])
  })
})
