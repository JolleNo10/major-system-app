// @vitest-environment jsdom

import 'fake-indexeddb/auto'
import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBackupSnapshot } from './backup'
import { getDb, reqToPromise, txDone } from '@/core/indexedDb'
import { markRestoreInProgress, restoreBackupJson, validateBackup, RESTORE_MARKER_KEY, replaceWithRestoreStartup } from './restore'

const release = vi.fn()
const reserve = vi.fn(() => release)
const dbPromise = getDb()

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob)
  localStorage.clear()
  localStorage.setItem('major-data-model-version', '1')
  localStorage.setItem('major-attempts-migrated', '1')
  localStorage.setItem('unrelated', 'keep')
  release.mockClear()
  reserve.mockClear()
  const db = await dbPromise
  const tx = db.transaction(['attempts', 'mnemonics', 'pi_stories'], 'readwrite')
  for (const store of ['attempts', 'mnemonics', 'pi_stories']) tx.objectStore(store).clear()
  await txDone(tx)
})

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function currentBackup() {
  return createBackupSnapshot({ readiness: async () => undefined })
}

async function restore(json: string, storage: Storage = localStorage) {
  markRestoreInProgress(storage)
  await restoreBackupJson(json, { storage, reserve: reserve as never })
}

describe('application backup restore', () => {
  it('round trips exported localStorage, every store, identities, metadata and image bytes', async () => {
    const db = await dbPromise
    const originalImage = new Blob([new Uint8Array([0, 2, 128, 255])], { type: 'image/webp' })
    const tx = db.transaction(['attempts', 'mnemonics', 'pi_stories'], 'readwrite')
    tx.objectStore('attempts').put({ id: 41, key: 'pi:pair:old', at: 4, custom: { preserved: true } })
    tx.objectStore('mnemonics').put({ targetId: 'pi:segment:0003', text: 'story', image: originalImage, updatedAt: 22, extra: 'meta' })
    tx.objectStore('pi_stories').put({ seg: 3, text: 'legacy', image: null, older: true })
    await txDone(tx)
    localStorage.setItem('major-custom', 'raw')
    const json = JSON.stringify(await currentBackup())

    const change = db.transaction(['attempts', 'mnemonics', 'pi_stories'], 'readwrite')
    for (const store of ['attempts', 'mnemonics', 'pi_stories']) change.objectStore(store).clear()
    await txDone(change)
    localStorage.setItem('major-custom', 'changed')
    localStorage.setItem('major-to-remove', 'remove')

    await restore(json)
    expect(await reqToPromise(db.transaction('attempts').objectStore('attempts').get(41))).toEqual({ id: 41, key: 'pi:pair:old', at: 4, custom: { preserved: true } })
    const story = await reqToPromise(db.transaction('mnemonics').objectStore('mnemonics').get('pi:segment:0003')) as { image: Blob; updatedAt: number; extra: string }
    expect(story).toMatchObject({ updatedAt: 22, extra: 'meta' })
    expect(story.image.type).toBe('image/webp')
    expect([...new Uint8Array(await story.image.arrayBuffer())]).toEqual([0, 2, 128, 255])
    expect(await reqToPromise(db.transaction('pi_stories').objectStore('pi_stories').get(3))).toMatchObject({ older: true })
    expect(localStorage.getItem('major-custom')).toBe('raw')
    expect(localStorage.getItem('major-to-remove')).toBeNull()
    expect(localStorage.getItem('unrelated')).toBe('keep')
    expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBeNull()
    expect(release).toHaveBeenCalledOnce()
  })

  it.each([
    ['historical type blob', { type: 'blob', mimeType: 'image/png', base64: 'AQID' }],
    ['historical reserved blob', { $memoBackupBlobV1: true, mimeType: 'image/png', base64: 'AQID' }],
    ['version 2 blob', { $memoBackupBlobV2: true, mimeType: 'image/png', base64: 'AQID' }],
  ])('decodes %s story image', async (_label, image) => {
    const backup = await currentBackup()
    ;(backup as { version: number }).version = image && '$memoBackupBlobV2' in image ? 2 : 1
    backup.indexedDb.mnemonics.push({ targetId: 'pi:segment:8', image })
    const validated = validateBackup(backup)
    const decoded = validated.indexedDb.mnemonics[0].image as Blob
    expect(decoded).toBeInstanceOf(Blob)
    expect([...new Uint8Array(await decoded.arrayBuffer())]).toEqual([1, 2, 3])
  })

  it('validates the whole backup before any write and rejects malformed images and duplicate keys', async () => {
    const backup = await currentBackup()
    backup.indexedDb.mnemonics.push({ targetId: 'pi:segment:2', image: { $memoBackupBlobV2: true, mimeType: 'image/png', base64: 'not base64' } })
    const db = await dbPromise
    const tx = db.transaction('attempts', 'readwrite')
    tx.objectStore('attempts').put({ id: 9, key: 'existing', at: 1 })
    await txDone(tx)
    markRestoreInProgress()
    await expect(restoreBackupJson(JSON.stringify(backup), { reserve: reserve as never })).rejects.toThrow('Invalid base64')
    expect(await reqToPromise(db.transaction('attempts').objectStore('attempts').get(9))).toMatchObject({ key: 'existing' })
    expect(reserve).not.toHaveBeenCalled()
    backup.indexedDb.mnemonics = [{ targetId: 'pi:segment:2' }, { targetId: 'pi:segment:2' }]
    expect(() => validateBackup(backup)).toThrow('Duplicate identity')
    backup.indexedDb.mnemonics = []
    backup.indexedDb.attempts.push({ key: 'missing-id', at: 1 })
    expect(() => validateBackup(backup)).toThrow('missing attempt identity')
  })

  it('rejects an unsupported envelope or missing store before any destructive write', async () => {
    const backup = await currentBackup()
    const db = await dbPromise
    const tx = db.transaction('attempts', 'readwrite')
    tx.objectStore('attempts').put({ id: 9, key: 'existing', at: 1 })
    await txDone(tx)
    markRestoreInProgress()
    await expect(restoreBackupJson(JSON.stringify({ ...backup, version: 3 }), { reserve: reserve as never })).rejects.toThrow('supported Memo backup')
    await expect(restoreBackupJson(JSON.stringify({ ...backup, indexedDb: { ...backup.indexedDb, mnemonics: undefined } }), { reserve: reserve as never })).rejects.toThrow('missing or contains unsupported stored data')
    expect(await reqToPromise(db.transaction('attempts').objectStore('attempts').get(9))).toMatchObject({ key: 'existing' })
  })

  it('leaves the marker set when the IndexedDB transaction cannot start so startup can retry', async () => {
    const backup = await currentBackup()
    markRestoreInProgress()
    const getDatabase = vi.fn(async () => ({ version: 4, objectStoreNames: { length: 3, contains: (name: string) => ['attempts', 'mnemonics', 'pi_stories'].includes(name) }, transaction: () => { throw new Error('transaction unavailable') } }) as never)
    await expect(restoreBackupJson(JSON.stringify(backup), { getDatabase, reserve: reserve as never })).rejects.toThrow('transaction unavailable')
    expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBe('1')
    expect(release).toHaveBeenCalledOnce()
  })

  it('retains the marker after a strict localStorage failure and allows a retry', async () => {
    const backup = await currentBackup()
    localStorage.setItem('major-settings', 'current')
    const storage = {
      length: localStorage.length,
      key: (index: number) => localStorage.key(index),
      getItem: (key: string) => localStorage.getItem(key),
      setItem: (key: string, value: string) => localStorage.setItem(key, value),
      removeItem: (key: string) => { if (key === 'major-settings') throw new Error('remove blocked'); localStorage.removeItem(key) },
      clear: () => localStorage.clear(),
    } as Storage
    markRestoreInProgress(storage)
    await expect(restoreBackupJson(JSON.stringify(backup), { storage, reserve: reserve as never })).rejects.toThrow('remove blocked')
    expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBe('1')
    await restore(JSON.stringify(backup))
    expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBeNull()
  })
})


describe('restore transaction failure', () => {
  it('keeps startup blocked after the one replacement transaction aborts', async () => {
    const backup = await currentBackup()
    markRestoreInProgress()
    const db = await dbPromise
    const before = db.transaction('attempts', 'readwrite')
    before.objectStore('attempts').put({ id: 77, key: 'before-abort', at: 1 })
    await txDone(before)
    const failingDb = new Proxy(db, {
      get(target, property) {
        if (property === 'transaction') return (...args: Parameters<IDBDatabase['transaction']>) => {
          const tx = target.transaction(...args)
          queueMicrotask(() => tx.abort())
          return tx
        }
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    await expect(restoreBackupJson(JSON.stringify(backup), { getDatabase: async () => failingDb, reserve: reserve as never })).rejects.toBeDefined()
    expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBe('1')
    expect(await reqToPromise(db.transaction('attempts').objectStore('attempts').get(77))).toMatchObject({ key: 'before-abort' })
    expect(release).toHaveBeenCalledOnce()
  })
})


describe('restore validation and reservation handoff', () => {
  it.each([
    ['v2 marker with wrong tag value', 2, { $memoBackupBlobV2: false, mimeType: 'image/png', base64: 'AQID' }],
    ['v2 marker missing image bytes', 2, { $memoBackupBlobV2: true, mimeType: 'image/png' }],
    ['v1 marker with extra fields', 1, { $memoBackupBlobV1: true, mimeType: 'image/png', base64: 'AQID', extra: true }],
    ['v1 legacy blob with invalid MIME', 1, { type: 'blob', mimeType: 4, base64: 'AQID' }],
    ['marker from a different format version', 2, { $memoBackupBlobV1: true, mimeType: 'image/png', base64: 'AQID' }],
  ])('rejects a %s instead of preserving it as an ordinary image', async (_name, version, image) => {
    const backup = await currentBackup()
    ;(backup as { version: number }).version = version
    backup.indexedDb.mnemonics.push({ targetId: 'pi:segment:44', image })
    expect(() => validateBackup(backup)).toThrow('Malformed reserved Blob representation')
  })

  it('preserves ordinary v2 image objects with opaque metadata', async () => {
    const backup = await currentBackup()
    const image = { type: 'blob', mimeType: 'custom', base64: 'opaque', extra: { keep: true } }
    backup.indexedDb.mnemonics.push({ targetId: 'pi:segment:45', image })
    expect(validateBackup(backup).indexedDb.mnemonics[0].image).toEqual(image)
  })

  it.each([
    ['missing', null],
    ['empty', ''],
    ['zero', '0'],
  ])('rejects %s historical attempt migration state', async (_name, state) => {
    const backup = await currentBackup()
    if (state === null) delete backup.localStorage['major-attempts-migrated']
    else backup.localStorage['major-attempts-migrated'] = state
    expect(() => validateBackup(backup)).toThrow('unresolved historical attempt migration state')
  })

  it.each(['01', 'not-a-version'])('uses the shared logical data-model parser for malformed marker %s', async marker => {
    const backup = await currentBackup()
    backup.localStorage['major-data-model-version'] = marker
    expect(() => validateBackup(backup)).toThrow('data-model marker is incompatible')
  })

  it('acquires before the marker, transfers the reservation, then reloads before releasing it', async () => {
    const json = JSON.stringify(await currentBackup())
    const sequence: string[] = []
    const releaseReservation = vi.fn(() => sequence.push('release'))
    const handoff = vi.fn((request: { json: string; releaseReservation: () => void }) => {
      sequence.push('handoff')
      expect(request.json).toBe(json)
      expect(request.releaseReservation).toBe(releaseReservation)
    })
    replaceWithRestoreStartup(json, {
      reserve: () => { sequence.push('reserve'); expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBeNull(); return releaseReservation },
      dispatch: handoff,
    })
    expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBe('1')
    expect(sequence).toEqual(['reserve', 'handoff'])

    await restoreBackupJson(json, {
      reservation: releaseReservation,
      onRestored: () => { sequence.push('reload') },
    })
    expect(sequence).toEqual(['reserve', 'handoff', 'reload', 'release'])
  })

  it('acquires a fresh reservation for recovery from an interrupted restore', async () => {
    const json = JSON.stringify(await currentBackup())
    markRestoreInProgress()
    const sequence: string[] = []
    const recoveryRelease = vi.fn(() => sequence.push('release'))
    await restoreBackupJson(json, {
      reserve: () => { sequence.push('reserve'); return recoveryRelease },
      onRestored: () => { sequence.push('reload') },
    })
    expect(sequence).toEqual(['reserve', 'reload', 'release'])
    expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBeNull()
  })

  it('releases a handed-off reservation when revalidation fails', async () => {
    markRestoreInProgress()
    const held = vi.fn()
    await expect(restoreBackupJson('{bad json', { reservation: held })).rejects.toThrow('not valid JSON')
    expect(held).toHaveBeenCalledOnce()
  })

  it('releases the reservation if writing the marker fails before the handoff', () => {
    const releaseReservation = vi.fn()
    const storage = { setItem: () => { throw new Error('marker write failed') } } as unknown as Storage
    const dispatch = vi.fn()
    expect(() => replaceWithRestoreStartup('{}', { storage, reserve: () => releaseReservation, dispatch })).toThrow('marker write failed')
    expect(releaseReservation).toHaveBeenCalledOnce()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('does not write the marker or transition when PWA reservation is unavailable', async () => {
    const dispatch = vi.fn()
    expect(() => replaceWithRestoreStartup('{}', { reserve: () => null, dispatch })).toThrow('PWA update or restart is in progress')
    expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBeNull()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('aborts already queued clears when a put request throws synchronously', async () => {
    const backup = await currentBackup()
    backup.indexedDb.mnemonics.push({ targetId: 'pi:segment:46', text: 'replacement' })
    markRestoreInProgress()
    const db = await dbPromise
    const before = db.transaction('attempts', 'readwrite')
    before.objectStore('attempts').put({ id: 88, key: 'keep-on-sync-failure', at: 1 })
    await txDone(before)
    let abort = vi.fn()
    const failingDb = new Proxy(db, {
      get(target, property) {
        if (property === 'transaction') return (...args: Parameters<IDBDatabase['transaction']>) => {
          const tx = target.transaction(...args)
          abort = vi.fn(() => tx.abort())
          return new Proxy(tx, {
            get(transaction, txProperty) {
              if (txProperty === 'abort') return abort
              if (txProperty === 'objectStore') return (name: string) => {
                const store = transaction.objectStore(name)
                return new Proxy(store, {
                  get(objectStore, storeProperty) {
                    if (name === 'mnemonics' && storeProperty === 'put') return () => { throw new Error('synchronous put failed') }
                    const value = Reflect.get(objectStore, storeProperty, objectStore)
                    return typeof value === 'function' ? value.bind(objectStore) : value
                  },
                })
              }
              const value = Reflect.get(transaction, txProperty, transaction)
              return typeof value === 'function' ? value.bind(transaction) : value
            },
          })
        }
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    await expect(restoreBackupJson(JSON.stringify(backup), { getDatabase: async () => failingDb, reserve: reserve as never })).rejects.toThrow('synchronous put failed')
    expect(abort).toHaveBeenCalledOnce()
    expect(await reqToPromise(db.transaction('attempts').objectStore('attempts').get(88))).toMatchObject({ key: 'keep-on-sync-failure' })
    expect(localStorage.getItem(RESTORE_MARKER_KEY)).toBe('1')
  })
})
