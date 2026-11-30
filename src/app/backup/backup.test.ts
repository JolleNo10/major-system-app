// @vitest-environment jsdom

import 'fake-indexeddb/auto'
import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDb, reqToPromise, txDone } from '@/core/indexedDb'
import { initAttempts, waitForAttemptReadiness } from '@/core/scoring/attemptStore'
import { createBackupJson, createBackupSnapshot, downloadBackupFile } from './backup'

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob)
  localStorage.clear()
  localStorage.setItem('major-attempts-migrated', '1')
  localStorage.setItem('major-data-model-version', '1')
  initAttempts()
  await waitForAttemptReadiness()
  const db = await getDb()
  const tx = db.transaction(['attempts', 'mnemonics', 'pi_stories'], 'readwrite')
  for (const name of ['attempts', 'mnemonics', 'pi_stories']) tx.objectStore(name).clear()
  await txDone(tx)
})
afterEach(() => vi.unstubAllGlobals())

describe('application backup snapshot', () => {
  it('captures the complete major- namespace and excludes unrelated localStorage keys', async () => {
    localStorage.setItem('major-settings', '{"theme":"dark"}')
    localStorage.setItem('major-pi-session', 'raw\nstring')
    localStorage.setItem('major-attempts-migrated', '1')
    localStorage.setItem('other-app-key', 'leave out')

    const backup = await createBackupSnapshot({ now: () => new Date('2026-11-30T12:00:00.000Z') })

    expect(backup.localStorage).toEqual({
      'major-settings': '{"theme":"dark"}',
      'major-pi-session': 'raw\nstring',
      'major-attempts-migrated': '1',
      'major-data-model-version': '1',
    })
    expect(backup).toMatchObject({ format: 'memo-backup', version: 2, createdAt: '2026-11-30T12:00:00.000Z', dataModelVersion: 1, databaseSchemaVersion: 4 })
    expect(JSON.stringify(backup)).not.toContain('other-app-key')
  })

  it.each([
    ['missing', null],
    ['older', '0'],
    ['malformed', 'not-a-version'],
    ['newer', '2'],
  ])('rejects a %s persisted data-model marker', async (_label, marker) => {
    if (marker === null) localStorage.removeItem('major-data-model-version')
    else localStorage.setItem('major-data-model-version', marker)
    await expect(createBackupSnapshot()).rejects.toThrow(/data-model version|data-model marker/i)
  })

  it('captures all three stores with identities, opaque metadata, and exact story image bytes and MIME types', async () => {
    const db = await getDb()
    const canonicalBytes = new Uint8Array([0, 1, 127, 128, 255])
    const legacyBytes = new Uint8Array([9, 8, 0, 7])
    const attempts = { id: 721, key: 'pi:pair:historical', at: 123456, ok: true, ms: 765, attemptType: 'old-shape', custom: { retained: 'yes' } }
    const canonical = { targetId: 'pi:segment:0007', text: 'canonical', image: new Blob([canonicalBytes], { type: 'image/webp' }), updatedAt: 456, legacyTag: { untouched: true } }
    const legacy = { seg: 7, text: 'legacy', image: new Blob([legacyBytes], { type: 'image/jpeg' }), unknown: 'historical' }
    const tx = db.transaction(['attempts', 'mnemonics', 'pi_stories'], 'readwrite')
    tx.objectStore('attempts').put(attempts)
    tx.objectStore('mnemonics').put(canonical)
    tx.objectStore('pi_stories').put(legacy)
    await txDone(tx)

    const backup = await createBackupSnapshot()

    expect(backup.indexedDb.attempts).toEqual([attempts])
    expect(backup.indexedDb.mnemonics).toEqual([{
      targetId: canonical.targetId, text: 'canonical', image: { $memoBackupBlobV2: true, mimeType: 'image/webp', base64: btoa(String.fromCharCode(...canonicalBytes)) }, updatedAt: 456, legacyTag: { untouched: true },
    }])
    expect(backup.indexedDb.pi_stories).toEqual([{
      seg: 7, text: 'legacy', image: { $memoBackupBlobV2: true, mimeType: 'image/jpeg', base64: btoa(String.fromCharCode(...legacyBytes)) }, unknown: 'historical',
    }])
  })

  it('preserves null images and represents an empty installation', async () => {
    const db = await getDb()
    const tx = db.transaction('mnemonics', 'readwrite')
    tx.objectStore('mnemonics').put({ targetId: 'pi:segment:2', text: '', image: null })
    await txDone(tx)

    const backup = await createBackupSnapshot()
    expect(backup.indexedDb).toEqual({
      attempts: [],
      mnemonics: [{ targetId: 'pi:segment:2', text: '', image: null }],
      pi_stories: [],
    })
    expect(await createBackupJson()).toContain('"format": "memo-backup"')

    const tx2 = db.transaction('mnemonics', 'readwrite')
    tx2.objectStore('mnemonics').clear()
    await txDone(tx2)
    const empty = await createBackupSnapshot()
    expect(empty.localStorage).toEqual({ 'major-attempts-migrated': '1', 'major-data-model-version': '1' })
    expect(empty.indexedDb).toEqual({ attempts: [], mnemonics: [], pi_stories: [] })
  })

  it('rejects unavailable reads, unexpected schemas, and unsupported stored values', async () => {
    await expect(createBackupSnapshot({ getDatabase: async () => { throw new Error('database read failed') } }))
      .rejects.toThrow('database read failed')
    await expect(createBackupSnapshot({ getDatabase: async () => ({ version: 4, objectStoreNames: ['attempts', 'mnemonics', 'pi_stories', 'future'] }) as never }))
      .rejects.toThrow('Unexpected database schema')

    const db = await getDb()
    const tx = db.transaction('attempts', 'readwrite')
    tx.objectStore('attempts').put({ id: 1, key: 'opaque', at: 1, ok: true, ms: 2, notJson: 1n })
    await txDone(tx)
    await expect(createBackupSnapshot()).rejects.toThrow('Unsupported value')
  })

  it('encodes Blobs only at top-level story image fields and rejects reserved marker collisions', async () => {
    const db = await getDb()
    const tx = db.transaction(['attempts', 'mnemonics'], 'readwrite')
    tx.objectStore('mnemonics').put({ targetId: 'pi:segment:1', metadata: { image: new Blob(['nested']) } })
    await txDone(tx)
    await expect(createBackupSnapshot()).rejects.toThrow('Unsupported Blob value')

    const clear = db.transaction(['attempts', 'mnemonics'], 'readwrite')
    clear.objectStore('mnemonics').clear()
    clear.objectStore('attempts').put({ id: 1, key: 'opaque', at: 1, ok: true, ms: 2, image: new Blob(['attempt']) })
    await txDone(clear)
    await expect(createBackupSnapshot()).rejects.toThrow('Unsupported Blob value')

    const clearAgain = db.transaction(['attempts', 'mnemonics'], 'readwrite')
    clearAgain.objectStore('attempts').clear()
    clearAgain.objectStore('mnemonics').put({ targetId: 'pi:segment:1', image: { $memoBackupBlobV2: true, mimeType: 'image/png', base64: 'AA==' } })
    await txDone(clearAgain)
    await expect(createBackupSnapshot()).rejects.toThrow('Ambiguous reserved Blob marker')
  })

  it.each([[-0], [Number.MAX_SAFE_INTEGER + 1], [NaN], [Infinity]])('rejects a number that JSON cannot preserve losslessly: %s', async value => {
    const db = await getDb()
    const tx = db.transaction('attempts', 'readwrite')
    tx.objectStore('attempts').put({ id: 1, key: 'opaque', at: 1, ok: true, ms: 2, number: value })
    await txDone(tx)
    await expect(createBackupSnapshot()).rejects.toThrow('cannot round-trip losslessly')
  })

  it('rejects a readonly transaction failure instead of returning a partial backup', async () => {
    const failingDatabase = {
      version: 4,
      objectStoreNames: ['attempts', 'mnemonics', 'pi_stories'],
      transaction: () => { throw new Error('readonly transaction failed') },
    }
    await expect(createBackupSnapshot({ getDatabase: async () => failingDatabase as never }))
      .rejects.toThrow('readonly transaction failed')
  })

  it('rejects if the major- localStorage snapshot changes during collection', async () => {
    localStorage.setItem('major-before', 'one')
    const backupRead = createBackupSnapshot({
      getDatabase: async () => {
        localStorage.setItem('major-during', 'two')
        return getDb()
      },
    })
    await expect(backupRead).rejects.toThrow('localStorage changed while the backup snapshot was being collected')
  })

  it('fails strictly when localStorage cannot be read', async () => {
    const storage = {
      length: 1,
      key: () => 'major-broken',
      getItem: () => { throw new Error('storage denied') },
    } as unknown as Storage
    await expect(createBackupSnapshot({ storage })).rejects.toThrow('storage denied')
  })

  it('does not mutate persisted data while creating the snapshot', async () => {
    localStorage.setItem('major-settings', 'raw')
    const db = await getDb()
    const tx = db.transaction('attempts', 'readwrite')
    const record = { id: 98, key: 'historical:opaque', at: 10, ok: false, ms: 321, extra: 'kept' }
    tx.objectStore('attempts').put(record)
    await txDone(tx)

    await createBackupSnapshot()

    expect(localStorage.getItem('major-settings')).toBe('raw')
    expect(await reqToPromise(db.transaction('attempts').objectStore('attempts').get(98))).toEqual(record)
  })
})

describe('backup download', () => {
  it('downloads a dated JSON Blob and releases its object URL', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    let downloadedBlob: Blob | undefined
    const url = {
      createObjectURL: vi.fn((blob: Blob) => { downloadedBlob = blob; return 'blob:temporary' }),
      revokeObjectURL: vi.fn(),
    }
    await downloadBackupFile('{"format":"memo-backup"}', { url, now: () => new Date('2026-11-30T12:00:00.000Z') })

    expect(downloadedBlob?.type).toBe('application/json')
    await expect(downloadedBlob?.text()).resolves.toBe('{"format":"memo-backup"}')
    expect(click).toHaveBeenCalledOnce()
    expect(url.revokeObjectURL).toHaveBeenCalledWith('blob:temporary')
    expect(document.querySelector('a[download="memo-backup-2026-11-30.json"]')).toBeNull()
  })
})
