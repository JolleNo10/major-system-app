import type { Direction } from '@/core/types'
import { safeSet } from '@/core/storage'
import { DEFAULT_SM2_STATE, type Sm2State } from '@/core/scoring/sm2'

export interface ItemRecord extends Sm2State {
  correct: number
  wrong: number
  latencies: number[]   // rolling last MAX_LATENCIES ms, outliers excluded
  hintCount: number     // all-time hints used for this item
}

export const STORAGE_KEY = 'major-item-data'

export const DEFAULTS: ItemRecord = {
  correct: 0,
  wrong: 0,
  latencies: [],
  hintCount: 0,
  ...DEFAULT_SM2_STATE,
}

export function itemKey(dir: Direction, num: string): string {
  return `${dir}:${num}`
}

export function loadStore(): Record<string, ItemRecord> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
  } catch {
    return {}
  }
}

export function saveStore(store: Record<string, ItemRecord>): void {
  safeSet(STORAGE_KEY, JSON.stringify(store))
}

export function getItem(store: Record<string, ItemRecord>, dir: Direction, num: string): ItemRecord {
  return store[itemKey(dir, num)] ?? { ...DEFAULTS }
}

export function setItem(
  store: Record<string, ItemRecord>,
  dir: Direction,
  num: string,
  item: ItemRecord,
): Record<string, ItemRecord> {
  return { ...store, [itemKey(dir, num)]: item }
}

export function clearSchedules(): void {
  const store = loadStore()
  const cleared: Record<string, ItemRecord> = {}
  for (const [k, v] of Object.entries(store)) {
    cleared[k] = { ...v, ...DEFAULT_SM2_STATE }
  }
  saveStore(cleared)
}
