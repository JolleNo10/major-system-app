// @vitest-environment jsdom

import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('indexedDB', new IDBFactory())
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('lazily opens and reuses one connection with the version-4 schema', async () => {
  const open = vi.spyOn(indexedDB, 'open')
  const { getDb } = await import('./indexedDb')

  expect(open).not.toHaveBeenCalled()
  const opening = getDb()
  expect(getDb()).toBe(opening)
  const db = await opening
  expect(await getDb()).toBe(db)
  expect(open).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledWith('major-system', 4)
  expect(db.name).toBe('major-system')
  expect(db.version).toBe(4)
  expect(Array.from(db.objectStoreNames)).toEqual(['attempts', 'mnemonics', 'pi_stories'])

  const tx = db.transaction(['attempts', 'mnemonics', 'pi_stories'])
  const attempts = tx.objectStore('attempts')
  expect(attempts.keyPath).toBe('id')
  expect(attempts.autoIncrement).toBe(true)
  expect(Array.from(attempts.indexNames)).toEqual(['by_at', 'by_key', 'by_key_at'])
  expect(attempts.index('by_key').keyPath).toBe('key')
  expect(attempts.index('by_at').keyPath).toBe('at')
  expect(attempts.index('by_key_at').keyPath).toEqual(['key', 'at'])
  expect(tx.objectStore('mnemonics').keyPath).toBe('targetId')
  expect(tx.objectStore('pi_stories').keyPath).toBe('seg')
})

it('opens independently of the historical attempt conversion', async () => {
  const historicalData = '{"enc:07":{"attempts":[{"at":1,"ok":true,"ms":100}]}}'
  localStorage.setItem('major-item-data', historicalData)

  const { getDb, reqToPromise } = await import('./indexedDb')
  const db = await getDb()
  const attempts = db.transaction('attempts').objectStore('attempts')

  await expect(reqToPromise(attempts.getAll())).resolves.toEqual([])
  expect(localStorage.getItem('major-item-data')).toBe(historicalData)
  expect(localStorage.getItem('major-attempts-migrated')).toBeNull()
})

it('backfills missing stores from version 2 and preserves stored attempts', async () => {
  const { getDb, reqToPromise } = await import('./indexedDb')
  const existing = { id: 42, key: 'enc:07', at: 100, ok: true, ms: 300 }
  const opening = indexedDB.open('major-system', 2)
  opening.onupgradeneeded = () => {
    const attempts = opening.result.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true })
    attempts.createIndex('by_key', 'key')
    attempts.createIndex('by_at', 'at')
    attempts.createIndex('by_key_at', ['key', 'at'])
    attempts.add(existing)
  }
  const legacyDb = await reqToPromise(opening)
  legacyDb.close()

  const db = await getDb()
  expect(db.version).toBe(4)
  expect(Array.from(db.objectStoreNames)).toEqual(['attempts', 'mnemonics', 'pi_stories'])
  const attempts = db.transaction('attempts').objectStore('attempts')
  await expect(reqToPromise(attempts.index('by_key_at').get(['enc:07', 100]))).resolves.toEqual(existing)
})

it('rejects with a useful error when IndexedDB is unavailable', async () => {
  vi.stubGlobal('indexedDB', undefined)
  const { getDb, hasIdb } = await import('./indexedDb')

  expect(hasIdb).toBe(false)
  await expect(getDb()).rejects.toThrow('IndexedDB is unavailable')
})
