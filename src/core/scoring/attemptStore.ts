import { getDb, hasIdb, reqToPromise, txDone } from '@/core/indexedDb'
import { DAY_MS } from '@/core/scoring/scoring'

export interface Attempt {
  at: number    // epoch ms when answered
  ok: boolean   // correct?
  ms: number    // recall-adjusted latency (typing time removed)
}

// Per-answer history retention (attemptStore GC). 90 days ≈ 6 half-lives of a
// ~2-week forgetting curve (so nothing meaningfully weighted is dropped) and
// spans several reviews of a mature SM-2 item. HISTORY_MAX is a hard guardrail
// on array size. (The age-weighting half-life lives in scoring.ts.)
export const HISTORY_RETENTION_DAYS = 90
export const HISTORY_MAX = 200

// Per-answer evidence is stored by opaque key and timestamp in IndexedDB.
const STORE = 'attempts'
const HISTORICAL_ITEM_KEY = 'major-item-data'
const MIGRATED_KEY = 'major-attempts-migrated'

interface AttemptRecord extends Attempt {
  id?: number
  key: string
  [metadata: string]: unknown
}

let attemptDbPromise: Promise<IDBDatabase> | null = null
let attemptReadinessPromise: Promise<void> | null = null

function getAttemptDb(): Promise<IDBDatabase> {
  if (!attemptDbPromise) {
    const database = getDb()
    const readiness = database.then(db => migrateOnce(db))
    attemptReadinessPromise = readiness
    // Training keeps the previous best-effort behavior; strict consumers can
    // await the retained migration result through waitForAttemptReadiness().
    void readiness.catch(() => undefined)
    attemptDbPromise = database.then(async db => {
      await readiness.catch(() => undefined)
      return db
    })
  }
  return attemptDbPromise
}

// Move any attempts nested in the old localStorage blob into IndexedDB (once),
// then strip them from the blob so it only carries metadata going forward.
async function migrateOnce(db: IDBDatabase): Promise<void> {
  if (localStorage.getItem(MIGRATED_KEY)) return
  const raw = localStorage.getItem(HISTORICAL_ITEM_KEY)
  if (raw) {
    const store = JSON.parse(raw) as Record<string, { attempts?: Attempt[] }>
    const tx = db.transaction(STORE, 'readwrite')
    const os = tx.objectStore(STORE)
    let changed = false
    for (const [key, rec] of Object.entries(store)) {
      if (rec.attempts?.length) {
        for (const a of rec.attempts) os.add({ key, ...a } as AttemptRecord)
        delete rec.attempts
        changed = true
      }
    }
    await txDone(tx)
    if (changed) localStorage.setItem(HISTORICAL_ITEM_KEY, JSON.stringify(store))
  }
  localStorage.setItem(MIGRATED_KEY, '1')
}

// Append one attempt under a raw key and prune that key's history using the
// fixed retention window and hard cap.
export async function addAttemptRawOrThrow(key: string, attempt: Attempt): Promise<void> {
  if (!hasIdb) throw new Error('IndexedDB is unavailable')
  const db = await getAttemptDb()
  const tx = db.transaction(STORE, 'readwrite')
  const os = tx.objectStore(STORE)
  os.add({ key, ...attempt } as AttemptRecord)

  const idx = os.index('by_key_at')
  const cutoff = attempt.at - HISTORY_RETENTION_DAYS * DAY_MS

  // [key, []] is the standard prefix upper bound; [] sorts above any number,
  // so this matches every [key, at] entry regardless of the timestamp.
  const keyRange = IDBKeyRange.bound([key], [key, []])

  // Drop entries older than the retention window for this key (at < cutoff).
  const oldRange = IDBKeyRange.bound([key], [key, cutoff], false, true)
  idx.openCursor(oldRange).onsuccess = e => {
    const cur = (e.target as IDBRequest<IDBCursorWithValue>).result
    if (cur) { cur.delete(); cur.continue() }
  }

  // Enforce the hard cap: delete oldest surplus beyond HISTORY_MAX.
  const countReq = idx.count(keyRange)
  countReq.onsuccess = () => {
    let surplus = countReq.result - HISTORY_MAX
    if (surplus > 0) {
      idx.openCursor(keyRange).onsuccess = e => {
        const cur = (e.target as IDBRequest<IDBCursorWithValue>).result
        if (cur && surplus > 0) { cur.delete(); surplus--; cur.continue() }
      }
    }
  }

  await txDone(tx)
}

// Ordinary interactive attempt recording remains best-effort.
export async function addAttemptRaw(key: string, attempt: Attempt): Promise<void> {
  try {
    await addAttemptRawOrThrow(key, attempt)
  } catch {
    /* non-critical */
  }
}

export async function getAttemptsForKey(key: string): Promise<Attempt[]> {
  if (!hasIdb) return []
  try {
    const db = await getAttemptDb()
    const idx = db.transaction(STORE, 'readonly').objectStore(STORE).index('by_key_at')
    const range = IDBKeyRange.bound([key], [key, []])
    const recs = await reqToPromise(idx.getAll(range))
    return recs.map(({ id: _id, key: _key, ...attempt }) => attempt)
  } catch {
    return []
  }
}

export async function getAllAttemptsOrThrow(): Promise<Array<{ key: string } & Attempt>> {
  if (!hasIdb) throw new Error('IndexedDB is unavailable')
  const db = await getAttemptDb()
  const os = db.transaction(STORE, 'readonly').objectStore(STORE)
  const recs = await reqToPromise(os.getAll())
  return recs.map(({ id: _id, ...attempt }) => attempt)
}

export async function getAllAttempts(): Promise<Array<{ key: string } & Attempt>> {
  try {
    return await getAllAttemptsOrThrow()
  } catch {
    return []
  }
}

// Wait for the existing attempt readiness migration before taking an application snapshot.
export async function waitForAttemptReadiness(): Promise<void> {
  if (!attemptReadinessPromise) throw new Error('Attempt storage readiness has not started.')
  await attemptReadinessPromise
}

// Eagerly open + migrate at startup (fire-and-forget).
export function initAttempts(): void {
  if (hasIdb) {
    void getAttemptDb().catch(() => {
      /* startup attempt initialization is best-effort */
    })
  }
}
