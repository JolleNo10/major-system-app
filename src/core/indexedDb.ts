const DB_NAME = 'major-system'
// v3: same schema as v2 (attempts + pi_stories). Bumped to backfill pi_stories
// for databases that reached v2 before that store's creation landed.
// v4: adds the domain-neutral mnemonics store. Every upgrade is guarded with
// objectStoreNames.contains() so upgrades remain idempotent.
export const DB_SCHEMA_VERSION = 4

export const hasIdb = typeof indexedDB !== 'undefined'

export function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

let dbPromise: Promise<IDBDatabase> | null = null

export function getDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (!hasIdb) {
        reject(new Error('IndexedDB is unavailable'))
        return
      }

      const req = indexedDB.open(DB_NAME, DB_SCHEMA_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('attempts')) {
          const os = db.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true })
          os.createIndex('by_key', 'key')
          os.createIndex('by_at', 'at')
          os.createIndex('by_key_at', ['key', 'at'])
        }
        if (!db.objectStoreNames.contains('pi_stories')) {
          db.createObjectStore('pi_stories', { keyPath: 'seg' })
        }
        if (!db.objectStoreNames.contains('mnemonics')) {
          db.createObjectStore('mnemonics', { keyPath: 'targetId' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbPromise
}
