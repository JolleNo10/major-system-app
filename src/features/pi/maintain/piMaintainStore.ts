import { readJSON, safeSet } from '@/core/storage'
import { applySm2, DEFAULT_SM2_STATE, type Sm2State } from '@/core/scoring/sm2'

const STORE_KEY = 'major-pi-maintain'

export interface PiMaintenanceRecord extends Sm2State {
  correct: number
  wrong: number
  // Retained for compatibility with previously serialized schedules.
  latencies?: number[]
  hintCount?: number
}

const DEFAULTS: PiMaintenanceRecord = {
  correct: 0,
  wrong: 0,
  latencies: [],
  hintCount: 0,
  ...DEFAULT_SM2_STATE,
}

// Keys are zero-based segment indices. An unseen segment is due now (dueAt 0).
export type MaintainStore = Record<number, PiMaintenanceRecord>

export function loadMaintainStore(): MaintainStore {
  return readJSON<MaintainStore>(STORE_KEY, {})
}

export function saveMaintainStore(store: MaintainStore): void {
  safeSet(STORE_KEY, JSON.stringify(store))
}

export function getSegSchedule(store: MaintainStore, seg: number): PiMaintenanceRecord {
  return store[seg] ?? { ...DEFAULTS }
}

// Reschedule one recited segment. Grade is fixed binary (pass → 4, fail → 2)
// rather than `gradeAnswer`, since a segment try records only whole-segment
// pass/fail — there's no per-segment latency, and an `ms:0` would be mis-read
// as "fast". Loads, updates, and persists atomically.
export function rescheduleSegment(seg: number, ok: boolean): void {
  const store = loadMaintainStore()
  const record = getSegSchedule(store, seg)
  const next = applySm2(record, ok ? 4 : 2)
  next.correct = record.correct + (ok ? 1 : 0)
  next.wrong = record.wrong + (ok ? 0 : 1)
  saveMaintainStore({ ...store, [seg]: next })
}
