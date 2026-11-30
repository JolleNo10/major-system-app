// @vitest-environment jsdom

import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const itemDataKey = 'major-item-data'
const migratedKey = 'major-attempts-migrated'

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('does not start the attempt migration when only waiting for readiness', async () => {
  const legacyData = '{"enc:07":{"attempts":[{"at":1,"ok":true,"ms":2}]}}'
  localStorage.setItem(itemDataKey, legacyData)
  const { waitForAttemptReadiness } = await import('./attemptStore')
  const open = vi.spyOn(indexedDB, 'open')

  await expect(waitForAttemptReadiness()).rejects.toThrow('Attempt storage readiness has not started.')

  expect(open).not.toHaveBeenCalled()
  expect(localStorage.getItem(itemDataKey)).toBe(legacyData)
  expect(localStorage.getItem(migratedKey)).toBeNull()
})

it('waits for one historical conversion across concurrent attempt reads and writes', async () => {
  const key = 'enc:07'
  const itemMetadata = { correct: 1, custom: { keep: true } }
  const historicalAttempt = { at: 100, ok: true, ms: 300, provenance: { source: 'legacy' } }
  const embedded = JSON.stringify({ [key]: { ...itemMetadata, attempts: [{ id: 41, ...historicalAttempt }] } })
  localStorage.setItem(itemDataKey, embedded)

  const { getDb, reqToPromise } = await import('@/core/indexedDb')
  const { addAttemptRawOrThrow, getAllAttemptsOrThrow, getAttemptsForKey } = await import('./attemptStore')
  const db = await getDb()
  const readPersisted = () => reqToPromise(db.transaction('attempts').objectStore('attempts').getAll())
  await expect(readPersisted()).resolves.toEqual([])
  expect(localStorage.getItem(itemDataKey)).toBe(embedded)
  expect(localStorage.getItem(migratedKey)).toBeNull()

  const storageReads = vi.spyOn(Storage.prototype, 'getItem')
  const currentAttempt = { at: 200, ok: false, ms: 500 }
  const firstRead = getAttemptsForKey(key)
  const allRead = getAllAttemptsOrThrow()
  const append = addAttemptRawOrThrow(key, currentAttempt)

  await expect(firstRead).resolves.toEqual([historicalAttempt])
  expect(JSON.parse(localStorage.getItem(itemDataKey)!)).toEqual({ [key]: itemMetadata })
  await expect(allRead).resolves.toEqual([{ key, ...historicalAttempt }])
  await append

  await expect(getAttemptsForKey(key)).resolves.toEqual([historicalAttempt, currentAttempt])
  await expect(readPersisted()).resolves.toEqual([
    { id: 41, key, ...historicalAttempt },
    { id: 42, key, ...currentAttempt },
  ])
  expect(storageReads.mock.calls.filter(([name]) => name === migratedKey)).toHaveLength(1)
  expect(localStorage.getItem(migratedKey)).toBe('1')
})

it('handles a failed background open and preserves strict and best-effort APIs', async () => {
  const { reqToPromise } = await import('@/core/indexedDb')
  const newerDb = await reqToPromise(indexedDB.open('major-system', 5))
  newerDb.close()

  const {
    addAttemptRaw, addAttemptRawOrThrow, getAllAttempts, getAllAttemptsOrThrow, getAttemptsForKey, initAttempts,
  } = await import('./attemptStore')
  const open = vi.spyOn(indexedDB, 'open')
  const unhandled = vi.fn()
  process.on('unhandledRejection', unhandled)
  try {
    initAttempts()
    initAttempts()
    const request = open.mock.results[0].value as IDBOpenDBRequest
    await new Promise<void>(resolve => request.addEventListener('error', () => resolve()))
    // Let the runtime report an unhandled rejection before invoking the strict APIs.
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    expect(unhandled).not.toHaveBeenCalled()

    const key = 'enc:07'
    const attempt = { at: 100, ok: true, ms: 300 }
    await expect(getAllAttemptsOrThrow()).rejects.toMatchObject({ name: 'VersionError' })
    await expect(addAttemptRawOrThrow(key, attempt)).rejects.toMatchObject({ name: 'VersionError' })
    await expect(getAllAttempts()).resolves.toEqual([])
    await expect(getAttemptsForKey(key)).resolves.toEqual([])
    await expect(addAttemptRaw(key, attempt)).resolves.toBeUndefined()
    expect(open).toHaveBeenCalledTimes(1)
  } finally {
    process.off('unhandledRejection', unhandled)
  }
})
