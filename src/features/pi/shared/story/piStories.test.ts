import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDb, reqToPromise, txDone } from '@/core/indexedDb'
import {
  deleteStory, exportStories, getStory, getStorySegs, importStories, putStory,
} from './piStories'

const canonicalStore = 'mnemonics'
const legacyStore = 'pi_stories'

async function seed(store: string, record: object): Promise<void> {
  const tx = (await getDb()).transaction(store, 'readwrite')
  tx.objectStore(store).put(record)
  await txDone(tx)
}

async function read(store: string, key: IDBValidKey): Promise<unknown> {
  const tx = (await getDb()).transaction(store)
  return reqToPromise(tx.objectStore(store).get(key))
}

beforeEach(async () => {
  const tx = (await getDb()).transaction([canonicalStore, legacyStore], 'readwrite')
  tx.objectStore(canonicalStore).clear()
  tx.objectStore(legacyStore).clear()
  await txDone(tx)
})

afterEach(() => vi.restoreAllMocks())

describe('Pi story persistence', () => {
  it('reads a legacy-only story without writing a canonical copy', async () => {
    const legacy = { seg: 4, text: 'Legacy story', image: null, updatedAt: 20 }
    await seed(legacyStore, legacy)

    expect(await getStory(4)).toEqual(legacy)
    expect(await getStorySegs()).toEqual([4])
    expect(await read(canonicalStore, 'pi:segment:4')).toBeUndefined()
    expect(await read(legacyStore, 4)).toEqual(legacy)
  })

  it('still reads a legacy story when its canonical lookup fails', async () => {
    const legacy = { seg: 4, text: 'Legacy story', image: null, updatedAt: 20 }
    await seed(legacyStore, legacy)

    const get = IDBObjectStore.prototype.get
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
      if (this.name === canonicalStore) throw new DOMException('Canonical read failed', 'UnknownError')
      return get.call(this, key)
    })

    expect(await getStory(4)).toEqual(legacy)
  })

  it('saves text under the canonical target ID with the existing field shape', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(123)
    const content = { text: '  A vivid story  ', image: null }
    await putStory(0, content)

    expect(await getStory(0)).toEqual({ seg: 0, ...content, updatedAt: 123 })
    expect(await read(canonicalStore, 'pi:segment:0')).toEqual({
      targetId: 'pi:segment:0', ...content, updatedAt: 123,
    })
  })

  it('saves and retrieves an image-only story', async () => {
    await putStory(5, { text: '', image: new Blob(['hello'], { type: 'image/webp' }) })

    const story = await getStory(5)
    expect(story).toMatchObject({ seg: 5, text: '' })
    expect(story?.image?.type).toBe('image/webp')
    expect(await story?.image?.text()).toBe('hello')
    expect(await getStorySegs()).toEqual([5])
  })

  it('creates the canonical record on explicit save and prefers it to a newer legacy record', async () => {
    const legacy = { seg: 4, text: 'Legacy story', image: null, updatedAt: 20 }
    await seed(legacyStore, legacy)
    vi.spyOn(Date, 'now').mockReturnValue(10)
    await putStory(4, { text: 'Edited story', image: null })

    expect(await read(canonicalStore, 'pi:segment:4')).toEqual({
      targetId: 'pi:segment:4', text: 'Edited story', image: null, updatedAt: 10,
    })
    expect(await read(legacyStore, 4)).toEqual(legacy)
    expect(await getStory(4)).toEqual({ seg: 4, text: 'Edited story', image: null, updatedAt: 10 })
  })

  it.each([
    ['explicit deletion', () => deleteStory(2)],
    ['empty save', () => putStory(2, { text: '   ', image: null })],
  ] as const)('removes both records on %s', async (_action, remove) => {
    await putStory(2, { text: 'Canonical', image: null })
    await seed(legacyStore, { seg: 2, text: 'Legacy', image: null, updatedAt: 1 })

    await remove()

    expect(await read(canonicalStore, 'pi:segment:2')).toBeUndefined()
    expect(await read(legacyStore, 2)).toBeUndefined()
    expect(await getStory(2)).toBeNull()
    expect(await getStorySegs()).toEqual([])
  })

  it('rolls back both deletions when the transaction aborts during legacy deletion', async () => {
    await putStory(2, { text: 'Canonical', image: null })
    const legacy = { seg: 2, text: 'Legacy', image: null, updatedAt: 1 }
    await seed(legacyStore, legacy)

    const originalDelete = IDBObjectStore.prototype.delete
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, key) {
      const request = originalDelete.call(this, key)
      if (this.name === legacyStore) {
        request.addEventListener('success', () => this.transaction.abort())
      }
      return request
    })

    await expect(deleteStory(2)).rejects.toThrow()
    expect(await read(canonicalStore, 'pi:segment:2')).toMatchObject({ text: 'Canonical' })
    expect(await read(legacyStore, 2)).toEqual(legacy)
  })
})

describe('Pi story backups', () => {
  it('lists and exports the merged Pi collection in segment order while preserving unrelated namespace records', async () => {
    const unrelatedRecord = {
      targetId: 'external:opaque-record:alpha',
      text: 'Unrelated stored record',
      image: new Blob(['opaque'], { type: 'image/webp' }),
      updatedAt: 100,
      source: { retired: true },
    }
    await seed(canonicalStore, unrelatedRecord)
    await seed(canonicalStore, { targetId: 'pi:segment:0x10', text: 'Invalid ID', image: null, updatedAt: 1 })
    await seed(legacyStore, { seg: 2, text: 'Legacy only', image: null, updatedAt: 1 })
    await seed(legacyStore, { seg: 10, text: 'Legacy duplicate', image: null, updatedAt: 1 })
    await putStory(10, { text: 'Canonical story', image: null })
    await putStory(0, { text: 'To be deleted', image: null })
    await deleteStory(0)

    expect(await getStorySegs()).toEqual([2, 10])
    const backup = await exportStories()
    expect(backup.type).toBe('application/json')
    expect(JSON.parse(await backup.text())).toEqual({
      version: 1,
      mnemonics: [
        { targetId: 'pi:segment:2', text: 'Legacy only', imageDataUrl: null },
        { targetId: 'pi:segment:10', text: 'Canonical story', imageDataUrl: null },
      ],
    })
    expect(await read(canonicalStore, 'pi:segment:2')).toBeUndefined()

    expect(await importStories(await backup.text())).toBe(2)
    expect(await read(canonicalStore, 'pi:segment:2')).toMatchObject({ text: 'Legacy only' })
    const retained = await read(canonicalStore, unrelatedRecord.targetId) as typeof unrelatedRecord
    expect(retained).toEqual(unrelatedRecord)
    expect(retained.image.type).toBe('image/webp')
    expect(await retained.image.text()).toBe('opaque')
  })

  it('round-trips text and base64 image bytes and keeps imported metadata out of PiStory', async () => {
    const row = { targetId: 'pi:segment:0', text: 'A vivid story', imageDataUrl: 'data:image/webp;base64,aGVsbG8=' }
    const source = { earlierBackup: true }
    const json = '\uFEFF' + JSON.stringify({
      version: 1,
      mnemonics: [{ ...row, source }, { targetId: 'pi:segment:1', text: '  ', imageDataUrl: null }],
    })

    expect(await importStories(json)).toBe(1)
    const story = await getStory(0)
    expect(story?.text).toBe('A vivid story')
    expect(story?.image?.type).toBe('image/webp')
    expect(story?.image?.size).toBe(5)
    expect(await story?.image?.text()).toBe('hello')
    expect(story).not.toHaveProperty('source')
    expect(await read(canonicalStore, row.targetId)).toMatchObject({ source })
    expect(await read(canonicalStore, 'pi:segment:1')).toBeUndefined()
    expect(JSON.parse(await (await exportStories()).text())).toEqual({ version: 1, mnemonics: [row] })
  })

  it('resolves padded imports to effective identities and applies equivalent rows in order', async () => {
    await seed(canonicalStore, { targetId: 'pi:segment:4', text: 'Canonical old', image: null, updatedAt: 1 })
    await seed(canonicalStore, { targetId: 'pi:segment:005', text: 'Padded old', image: null, updatedAt: 1 })
    await seed(canonicalStore, { targetId: 'external:opaque-record:beta', text: 'Unrelated', image: null, updatedAt: 2 })

    const rows = [
      { targetId: 'pi:segment:004', text: 'Canonical update', imageDataUrl: null },
      { targetId: 'pi:segment:5', text: 'Canonical wins', imageDataUrl: null },
      { targetId: 'pi:segment:05', text: 'Later alias update', imageDataUrl: null },
      { targetId: 'pi:segment:005', text: 'Last row wins', imageDataUrl: null },
    ]
    expect(await importStories(JSON.stringify({ version: 1, mnemonics: rows }))).toBe(4)

    expect(await read(canonicalStore, 'pi:segment:4')).toMatchObject({ text: 'Canonical update' })
    expect(await read(canonicalStore, 'pi:segment:004')).toBeUndefined()
    expect(await read(canonicalStore, 'pi:segment:005')).toMatchObject({ text: 'Last row wins' })
    expect(await read(canonicalStore, 'pi:segment:05')).toBeUndefined()
    expect(await read(canonicalStore, 'external:opaque-record:beta')).toMatchObject({ text: 'Unrelated' })
    expect(JSON.parse(await (await exportStories()).text()).mnemonics).toEqual([
      { targetId: 'pi:segment:4', text: 'Canonical update', imageDataUrl: null },
      { targetId: 'pi:segment:005', text: 'Last row wins', imageDataUrl: null },
    ])
  })

  it('imports legacy rows with missing image fields and decodes image-only rows without a MIME type', async () => {
    const json = '\uFEFF' + JSON.stringify([
      { seg: 0, text: 'Legacy text' },
      { seg: 1, text: '', imageDataUrl: 'data:;base64,aGVsbG8=' },
      { seg: 2, text: '   ', imageDataUrl: null },
    ])

    expect(await importStories(json)).toBe(2)
    expect(await getStory(0)).toMatchObject({ seg: 0, text: 'Legacy text', image: null })
    const image = (await getStory(1))?.image
    expect(image?.type).toBe('application/octet-stream')
    expect(await image?.text()).toBe('hello')
    expect(await getStory(2)).toBeNull()
  })

  it('preserves a historical padded target ID and resolves it before legacy content', async () => {
    const row = { targetId: 'pi:segment:004', text: 'Padded target', imageDataUrl: null }
    await seed(legacyStore, { seg: 4, text: 'Legacy', image: null, updatedAt: 1 })
    expect(await importStories(JSON.stringify({ version: 1, mnemonics: [row] }))).toBe(1)
    expect(await getStory(4)).toMatchObject({ seg: 4, text: 'Padded target' })
    expect(await getStorySegs()).toEqual([4])
    expect(JSON.parse(await (await exportStories()).text())).toEqual({ version: 1, mnemonics: [row] })
    expect(await read(canonicalStore, 'pi:segment:4')).toBeUndefined()

    await putStory(4, { text: 'Canonical spelling', image: null })
    expect(await getStory(4)).toMatchObject({ seg: 4, text: 'Canonical spelling' })
    expect(await read(canonicalStore, row.targetId)).toMatchObject({ text: 'Padded target' })
    await deleteStory(4)
    expect(await read(canonicalStore, row.targetId)).toBeUndefined()
    expect(await getStorySegs()).toEqual([])
  })

  it.each([
    [{ version: 2, mnemonics: [] }, 'Expected a version 1 mnemonic export'],
    [{ seg: 0 }, 'Expected a version 1 mnemonic export'],
    [{
      version: 1,
      mnemonics: [{ targetId: 'external:opaque-record:beta', text: 'Unrelated record', imageDataUrl: null }],
    }, 'Invalid Pi mnemonic target'],
    [{
      version: 1,
      mnemonics: [{ targetId: 'pi:segment:9007199254740993', text: 'Imprecise ID', imageDataUrl: null }],
    }, 'Invalid Pi mnemonic target'],
    [[{ seg: 1e21, text: 'Imprecise segment', imageDataUrl: null }], 'Invalid story row'],
    [[{ seg: 0, text: '', imageDataUrl: 'data:image/webp;base64,???' }], 'Invalid base64 image data'],
  ])('rejects invalid backup content (%j)', async (payload, message) => {
    await expect(importStories(JSON.stringify(payload))).rejects.toThrow(message)
    expect(await getStorySegs()).toEqual([])
  })

  it('rejects export after a legacy read fails and keeps story indicators best-effort', async () => {
    await putStory(4, { text: 'Canonical story', image: null })
    await seed(legacyStore, { seg: 2, text: 'Legacy story', image: null, updatedAt: 1 })

    const getAll = IDBObjectStore.prototype.getAll
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === legacyStore) throw new DOMException('Legacy read failed', 'UnknownError')
      return getAll.apply(this, args)
    })

    await expect(exportStories()).rejects.toThrow('Legacy read failed')
    expect(await getStorySegs()).toEqual([4])
  })
})
